import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands"
import { css } from "@codemirror/lang-css"
import { html } from "@codemirror/lang-html"
import { javascript } from "@codemirror/lang-javascript"
import { json } from "@codemirror/lang-json"
import { markdown } from "@codemirror/lang-markdown"
import { bracketMatching, defaultHighlightStyle, foldGutter, indentOnInput, syntaxHighlighting } from "@codemirror/language"
import { EditorState, RangeSetBuilder } from "@codemirror/state"
import { oneDark } from "@codemirror/theme-one-dark"
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  hoverTooltip,
  keymap,
  lineNumbers,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view"
import { useEffect, useRef } from "preact/hooks"

const PICTURE = /\[picture: ([^\]\s]+)(?: -- [^\]]*)?\]/g
const CUE = /\{[a-z0-9-]+\}/gi

class Thumb extends WidgetType {
  constructor(readonly url: string) {
    super()
  }
  eq(other: Thumb) {
    return other.url === this.url
  }
  toDOM() {
    const img = document.createElement("img")
    img.src = this.url
    img.className = "cm-thumb"
    img.alt = ""
    return img
  }
}

function marks(picture?: (file: string) => string) {
  const build = (view: EditorView) => {
    const b = new RangeSetBuilder<Decoration>()
    for (const { from, to } of view.visibleRanges) {
      const text = view.state.doc.sliceString(from, to)
      const found: { at: number; end: number; deco: Decoration }[] = []
      for (const m of text.matchAll(PICTURE)) {
        const at = from + m.index!
        const end = at + m[0].length
        found.push({ at, end, deco: Decoration.mark({ class: "cm-picture" }) })
        if (picture) found.push({ at: end, end, deco: Decoration.widget({ widget: new Thumb(picture(m[1]!)), side: 1 }) })
      }
      for (const m of text.matchAll(CUE)) {
        const at = from + m.index!
        found.push({ at, end: at + m[0].length, deco: Decoration.mark({ class: "cm-cue" }) })
      }
      found.sort((a, b) => a.at - b.at || a.end - b.end)
      for (const f of found) b.add(f.at, f.end, f.deco)
    }
    return b.finish()
  }
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = build(view)
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged) this.decorations = build(u.view)
      }
    },
    { decorations: (v) => v.decorations },
  )
}

const preview = (picture: (file: string) => string) =>
  hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos)
    for (const m of line.text.matchAll(PICTURE)) {
      const from = line.from + m.index!
      const to = from + m[0].length
      if (pos < from || pos > to) continue
      return {
        pos: from,
        end: to,
        above: true,
        create() {
          const dom = document.createElement("div")
          dom.className = "cm-picture-tip"
          const img = document.createElement("img")
          img.src = picture(m[1]!)
          const name = document.createElement("small")
          name.textContent = m[1]!
          dom.append(img, name)
          return { dom }
        },
      }
    }
    return null
  })

export function MdEditor({ value, onChange, picture, rows = 24 }: { value: string; onChange: (text: string) => void; picture?: (file: string) => string; rows?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const changed = useRef(onChange)
  changed.current = onChange
  useEffect(() => {
    const view = new EditorView({
      parent: box.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown(),
          syntaxHighlighting(defaultHighlightStyle),
          EditorView.lineWrapping,
          marks(picture),
          ...(picture ? [preview(picture)] : []),
          EditorView.updateListener.of((u) => u.docChanged && changed.current(u.state.doc.toString())),
        ],
      }),
    })
    view.focus()
    return () => view.destroy()
  }, [])
  return <div class="md-editor" ref={box} style={{ "--rows": rows }} />
}

const languageOf = (file: string) =>
  /\.html?$/i.test(file) ? html() : /\.css$/i.test(file) ? css() : /\.(m?js|ts)$/i.test(file) ? javascript() : /\.json$/i.test(file) ? json() : markdown()

export function CodeEditor({ file, value, onChange, readOnly = false }: { file: string; value: string; onChange: (text: string) => void; readOnly?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const changed = useRef(onChange)
  changed.current = onChange
  useEffect(() => {
    const view = new EditorView({
      parent: box.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          foldGutter(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          highlightActiveLine(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          languageOf(file),
          oneDark,
          EditorState.readOnly.of(readOnly),
          EditorView.updateListener.of((u) => u.docChanged && changed.current(u.state.doc.toString())),
        ],
      }),
    })
    return () => view.destroy()
  }, [file, readOnly])
  return <div class="code-editor" ref={box} />
}
