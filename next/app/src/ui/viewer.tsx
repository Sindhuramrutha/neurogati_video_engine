// An input file as it really looks, as the old app showed it: a deck or a PDF one slide or page at a time, large,
// with a strip of thumbnails down the side to move through it (and ← → keys); a Word document, Markdown or text as
// a page to scroll. Drawn in the page from the file's own bytes; the viewers load only when a file is opened.
import { useEffect, useRef, useState } from "preact/hooks"
import { fileUrl, md, Notice } from "./kit.tsx"

type Kind = "pptx" | "docx" | "pdf" | "md" | "txt"
export const kindOf = (file: string): Kind | undefined => {
  const ext = file.split(".").pop()?.toLowerCase()
  return ext === "pptx" || ext === "docx" || ext === "pdf" || ext === "md" ? ext : ext === "txt" ? "txt" : undefined
}

const THUMB = 150

/** A paged file: how many pages, how to show one large, and how to draw one small into a frame. */
interface Paged {
  total: number
  show(index: number): Promise<void> | void
  thumb(index: number, frame: HTMLElement): Promise<void> | void
  release(): void
}

// ---- a deck, through pptx-preview (its own "slide" mode, as the old app used it) ----------------------------
async function openDeck(stage: HTMLElement, scratch: HTMLElement, bytes: ArrayBuffer): Promise<Paged> {
  const { init } = await import("pptx-preview")
  const width = Math.max(320, stage.clientWidth - 8)
  // a generous height first: the deck's shape is not known until it is open
  const previewer = init(stage, { width, height: Math.round(width * 0.8), mode: "slide" }) as unknown as {
    preview(b: ArrayBuffer): Promise<void>
    slideCount?: number
    currentIndex?: number
    removeCurrentSlide(): void
    htmlRender: { renderSlide(i: number): void; constructor: new (el: HTMLElement, deck: unknown, o: unknown) => { renderSlide(i: number): void } }
    pptx?: { width: number; height: number }
    destroy?(): void
  }
  await previewer.preview(bytes)
  const fit = () => {
    // the stage takes the slide's own height (no empty band under a 16:9 slide)
    const slide = stage.querySelector<HTMLElement>(".pptx-preview-slide-wrapper")
    const wrapper = stage.querySelector<HTMLElement>(".pptx-preview-wrapper")
    if (!slide || !wrapper) return
    slide.style.top = "0" // the previewer centres the slide in its first, generous box
    wrapper.style.height = `${slide.getBoundingClientRect().height}px`
    wrapper.style.background = "transparent"
  }
  fit()
  const deck = previewer.pptx
  const thumbs = new previewer.htmlRender.constructor(scratch, deck, { viewPort: { width: THUMB, height: Math.round(THUMB * ((deck?.height ?? 9) / (deck?.width ?? 16))) }, mode: "list" })
  return {
    total: previewer.slideCount ?? 0,
    show(index) {
      previewer.removeCurrentSlide()
      previewer.currentIndex = index
      previewer.htmlRender.renderSlide(index)
      fit()
    },
    thumb(index, frame) {
      // drawn small out of sight, then moved into its frame in the strip
      thumbs.renderSlide(index)
      const slide = scratch.querySelector<HTMLElement>(`.pptx-preview-slide-wrapper-${index}`)
      if (!slide) return
      Object.assign(slide.style, { position: "relative", top: "0", left: "0", margin: "0" })
      frame.append(slide)
    },
    release: () => previewer.destroy?.(),
  }
}

// ---- a PDF, through pdf.js ------------------------------------------------------------------------------------
async function openPdf(stage: HTMLElement, bytes: ArrayBuffer): Promise<Paged> {
  const pdfjs = await import("pdfjs-dist")
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise
  const draw = async (index: number, width: number) => {
    const page = await pdf.getPage(index + 1)
    const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * window.devicePixelRatio })
    const canvas = document.createElement("canvas")
    canvas.width = viewport.width
    canvas.height = viewport.height
    canvas.style.width = `${width}px`
    await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise
    return canvas
  }
  return {
    total: pdf.numPages,
    async show(index) {
      const canvas = await draw(index, Math.max(320, stage.clientWidth - 8))
      canvas.className = "pdf-page"
      stage.replaceChildren(canvas)
    },
    async thumb(index, frame) {
      frame.append(await draw(index, THUMB))
    },
    release: () => void pdf.cleanup(),
  }
}

/** A deck or a PDF: the large slide or page, the strip of thumbnails beside it, and ← → to move. */
function PagedView({ id, input, kind }: { id: string; input: string; kind: "pptx" | "pdf" }) {
  const stage = useRef<HTMLDivElement>(null)
  const scratch = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const paged = useRef<Paged>()
  const [state, setState] = useState<"loading" | "ready" | string>("loading")
  const [total, setTotal] = useState(0)
  const [at, setAt] = useState(0)
  const go = (i: number) => {
    if (!paged.current || i < 0 || i >= paged.current.total) return
    setAt(i)
    void paged.current.show(i)
    strip.current?.children[i]?.scrollIntoView({ block: "nearest" })
  }
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const reply = await fetch(fileUrl(id, input))
        if (!reply.ok) throw new Error(`the file could not be read (${reply.status})`)
        const bytes = await reply.arrayBuffer()
        if (!alive || !stage.current) return
        const p = kind === "pptx" ? await openDeck(stage.current, scratch.current!, bytes) : await openPdf(stage.current, bytes)
        if (!alive) return p.release()
        paged.current = p
        setTotal(p.total)
        if (kind === "pdf") await p.show(0)
        setState("ready")
        // the thumbnails, one after another, without holding up the page (once the strip's frames are on the page)
        for (let tries = 0; alive && (strip.current?.children.length ?? 0) < p.total && tries < 50; tries++) await new Promise((r) => setTimeout(r, 20))
        for (let i = 0; i < p.total && alive; i++) {
          const frame = strip.current?.children[i] as HTMLElement | undefined
          if (frame) await p.thumb(i, frame.querySelector(".thumb-frame") as HTMLElement)
          await new Promise((r) => setTimeout(r, 0))
        }
      } catch (e) {
        if (alive) setState(String((e as Error).message ?? e))
      }
    })()
    return () => {
      alive = false
      paged.current?.release()
    }
  }, [id, input])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return
      if (e.key === "ArrowRight") go(at + 1)
      if (e.key === "ArrowLeft") go(at - 1)
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [at])
  return (
    <div class="paged">
      <div class="strip" ref={strip}>
        {Array.from({ length: total }, (_, i) => (
          <button class={`thumb ${i === at ? "on" : ""}`} onClick={() => go(i)}>
            <span class="thumb-frame" />
            <small>{i + 1}</small>
          </button>
        ))}
      </div>
      <div class="paged-main">
        {state === "loading" && (
          <p class="busy">
            <span class="spinner" /> Opening the file…
          </p>
        )}
        {state !== "loading" && state !== "ready" && <Notice tone="bad">{state}</Notice>}
        <div class="stage" ref={stage} />
        {total > 0 && (
          <div class="paged-bar">
            <button class="btn btn-small" disabled={at === 0} onClick={() => go(at - 1)}>
              ←
            </button>
            <span class="mono">
              {kind === "pptx" ? "Slide" : "Page"} {at + 1} of {total}
            </span>
            <button class="btn btn-small" disabled={at >= total - 1} onClick={() => go(at + 1)}>
              →
            </button>
          </div>
        )}
        <div class="deck-scratch" ref={scratch} />
      </div>
    </div>
  )
}

/** A Word document, Markdown or text: one page to scroll. */
function FlowView({ id, input, kind }: { id: string; input: string; kind: "docx" | "md" | "txt" }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<"loading" | "ready" | string>("loading")
  const [text, setText] = useState<string>()
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const reply = await fetch(fileUrl(id, input))
        if (!reply.ok) throw new Error(`the file could not be read (${reply.status})`)
        if (kind === "docx") {
          const { renderAsync } = await import("docx-preview")
          if (box.current) await renderAsync(new Blob([await reply.arrayBuffer()]), box.current, undefined, { inWrapper: true, breakPages: true })
        } else setText(await reply.text())
        if (alive) setState("ready")
      } catch (e) {
        if (alive) setState(String((e as Error).message ?? e))
      }
    })()
    return () => {
      alive = false
    }
  }, [id, input])
  return (
    <div class={`flow flow-${kind}`}>
      {state === "loading" && (
        <p class="busy">
          <span class="spinner" /> Opening the file…
        </p>
      )}
      {state !== "loading" && state !== "ready" && <Notice tone="bad">{state}</Notice>}
      {kind === "md" && text !== undefined && <div class="prose" dangerouslySetInnerHTML={md(text)} />}
      {kind === "txt" && text !== undefined && <pre class="plain">{text}</pre>}
      <div ref={box} />
    </div>
  )
}

export function InputViewer({ id, input }: { id: string; input: string }) {
  const kind = kindOf(input)
  if (!kind) return <p class="muted">This kind of file cannot be shown here.</p>
  return kind === "pptx" || kind === "pdf" ? <PagedView id={id} input={input} kind={kind} /> : <FlowView id={id} input={input} kind={kind} />
}
