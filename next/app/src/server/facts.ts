// The facts of a scene's writing (25 Nov), measured by code so the Director need not guess, and the owner need not find them:
// every line written on screen, when it is whole and how long it can be read, its size, its typeface (and whether it loaded),
// and whether it is cut off. The scene is played through, four looks a second, without its grounds and pictures (stage.ts).
// Kept per scene until the scene changes: <chapter>/.director/checks/facts/scene-NN.json
import fs from "node:fs"
import path from "node:path"
import { timeline } from "../../../engine/src/root.ts"
import { liveScenes } from "./live.ts"
import { workFolder } from "./media/common.ts"
import { onStage } from "./media/stage.ts"
import { saveText } from "../../../engine/src/safe.ts"

const STEP = 0.25
/** Read at three words a second, after a moment to find it. */
const needs = (words: number) => Math.min(8, 0.7 + words / 3)
const SMALL = 28

interface Line {
  text: string
  /** When it is whole, and how long it can then be read (seconds). */
  from: number
  readable: number
  size: number
  font: string
}
export interface Facts {
  mark: number
  lines: Line[]
  wrong: { at: number; says: string }[]
}

/* In the page, before anything else: what is written, on canvases and in the document. Grounds and pictures are not drawn. */
const RECORDER = `(() => {
  const P = CanvasRenderingContext2D.prototype, now = (window.__written = [])
  const gl = () => undefined
  for (const G of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) if (G) { G.prototype.drawArrays = gl; G.prototype.drawElements = gl }
  const solid = (s) => { const m = /rgba?\\([^)]*?,\\s*([\\d.]+)\\s*\\)$/.exec(String(s)); return m && String(s).startsWith("rgba") ? Number(m[1]) : 1 }
  const box = (c, x, y, w, h) => { const m = c.getTransform(), pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([a, b]) => [m.a * a + m.c * b + m.e, m.b * a + m.d * b + m.f]); const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]); return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)] }
  const scale = (c) => { const m = c.getTransform(); return Math.hypot(m.a, m.b) }
  const fill = P.fillText
  P.fillText = function (t, x, y, w) {
    const s = String(t)
    if (s.trim()) {
      const size = parseFloat((/([\\d.]+)px/.exec(this.font) || [])[1] || 0), width = this.measureText(s).width
      const left = this.textAlign === "center" ? x - width / 2 : this.textAlign === "right" || this.textAlign === "end" ? x - width : x
      const top = this.textBaseline === "middle" ? y - size / 2 : this.textBaseline === "top" ? y : y - size * 0.75
      const it = { t: s, a: this.globalAlpha * solid(this.fillStyle), size: size * scale(this), font: this.font, b: box(this, left, top, width, size), whole: 1 }
      if (this.canvas.isConnected) now.push(it)
      else (this.canvas.__said = this.canvas.__said || []).push(it)
    }
    return fill.apply(this, arguments)
  }
  const draw = P.drawImage
  P.drawImage = function (src, ...r) {
    const said = src && src.__said
    if (!said || !said.length) return src instanceof HTMLCanvasElement ? draw.apply(this, arguments) : undefined
    // its words, once each, in reading order
    const words = []
    for (const s of said) if (!words.some((w) => w.t === s.t && Math.abs(w.b[0] - s.b[0]) < 16 && Math.abs(w.b[1] - s.b[1]) < 16)) words.push(s)
    words.sort((a, b) => (Math.abs(a.b[1] - b.b[1]) > 14 ? a.b[1] - b.b[1] : a.b[0] - b.b[0]))
    let sx = 0, sy = 0, sw = src.width, sh = src.height, dx, dy, dw, dh
    if (r.length >= 8) [sx, sy, sw, sh, dx, dy, dw, dh] = r; else { [dx, dy] = r; dw = r.length >= 4 ? r[2] : sw; dh = r.length >= 4 ? r[3] : sh }
    const w0 = Math.min(...words.map((w) => w.b[0])), w1 = Math.max(...words.map((w) => w.b[2]))
    const shown = Math.max(0, Math.min(sx + sw, w1) - Math.max(sx, w0)) / Math.max(1, w1 - w0)
    const k = dw / Math.max(1, sw)
    const it = { t: words.map((w) => w.t).join(" "), a: this.globalAlpha, size: words[0].size * k * scale(this), font: words[0].font, whole: shown,
      b: box(this, dx + (w0 - sx) * k, dy + (words[0].b[1] - sy) * k, (w1 - w0) * k, (words[0].b[3] - words[0].b[1]) * k) }
    if (this.canvas.isConnected) now.push(it)
    else (this.canvas.__said = this.canvas.__said || []).push(it)
    return draw.apply(this, arguments)
  }
  const clear = P.clearRect
  P.clearRect = function (x, y, w, h) { if (w >= this.canvas.width * 0.9 && this.canvas.__said) this.canvas.__said = []; return clear.apply(this, arguments) }
  const W = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "width")
  Object.defineProperty(HTMLCanvasElement.prototype, "width", { get: W.get, set(v) { this.__said = []; W.set.call(this, v) }, configurable: true })
})()`

interface Seen {
  t: string
  a: number
  size: number
  font: string
  whole: number
  b: [number, number, number, number]
}

/** What is written at this moment: on its canvases (drawn since the last look) and in the document. */
const look = () => {
  const w = (document.querySelector("hyperframes-player") as HTMLElement & { iframeElement: HTMLIFrameElement }).iframeElement.contentWindow! as Window & { __written: Seen[] }
  const out: Seen[] = w.__written.splice(0)
  const d = w.document
  const see = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT)
  const around = new Map<Element, string[]>()
  for (let n = see.nextNode(); n; n = see.nextNode()) {
    const e = n.parentElement
    const t = n.textContent?.trim()
    if (!e || !t || /^(SCRIPT|STYLE|TEMPLATE|TITLE)$/.test(e.tagName)) continue
    // words and letters in spans are one line: taken together at their block
    let block: Element = e
    while (block.parentElement && /^inline/.test(w.getComputedStyle(block).display) && block.parentElement !== d.body) block = block.parentElement
    around.set(block, [...(around.get(block) ?? []), t])
  }
  for (const [e, words] of around) {
    let a = 1
    let seen = true
    for (let x: Element | null = e; x && x !== d.body; x = x.parentElement) {
      const c = w.getComputedStyle(x)
      a *= Number(c.opacity)
      if (c.visibility === "hidden" || c.display === "none") seen = false
    }
    const r = e.getBoundingClientRect()
    if (!seen || a < 0.05 || r.width < 2 || r.bottom < 0 || r.top > 1080 || r.right < 0 || r.left > 1920) continue
    const c = w.getComputedStyle(e)
    const kids = [...e.querySelectorAll("*")].filter((k) => k.textContent?.trim())
    const whole = kids.length ? kids.filter((k) => Number(w.getComputedStyle(k).opacity) > 0.75).length / kids.length : 1
    const size = parseFloat(c.fontSize) * ((e as HTMLElement).offsetWidth ? r.width / (e as HTMLElement).offsetWidth : 1)
    out.push({ t: words.join(" ").replace(/\s+/g, " "), a, size, font: `${c.fontSize} ${c.fontFamily}`, whole, b: [r.left, r.top, r.right, r.bottom] })
  }
  return out.map((s) => ({ ...s, a: Math.round(s.a * 100) / 100 }))
}

const family = (font: string) => font.replace(/^.*?px(\/\S+)?\s+/, "").split(",")[0]!.replace(/["']/g, "").trim()
const r1 = (n: number) => Math.round(n * 10) / 10

async function measure(chapter: string, scene: number, length: number, mark: number): Promise<Facts> {
  const seen = new Map<string, { whole: number[]; size: number; font: string; cut: number }>()
  const fonts = new Set<string>()
  const lacking = await onStage(
    chapter,
    scene,
    async (s) => {
      for (let t = 0.1; t < length; t += STEP) {
        await s.go(t)
        const best = new Map<string, Seen>()
        for (const x of (await s.page.evaluate(look)) as Seen[]) {
          const had = best.get(x.t)
          if (!had || x.a * x.whole > had.a * had.whole) best.set(x.t, x)
        }
        for (const x of best.values()) {
          if (x.t.length < 2) continue
          fonts.add(family(x.font))
          const e = seen.get(x.t) ?? { whole: [], size: 0, font: x.font, cut: 0 }
          seen.set(x.t, e)
          e.size = Math.max(e.size, x.size)
          if (x.a >= 0.75 && x.whole >= 0.97) {
            const [l, u, r, d] = x.b
            if (l < -8 || u < -8 || r > 1928 || d > 1088) e.cut += STEP
            else e.whole.push(t)
          }
        }
      }
      return s.page.evaluate((names: string[]) => {
        const d = (document.querySelector("hyperframes-player") as HTMLElement & { iframeElement: HTMLIFrameElement }).iframeElement.contentWindow!.document
        const have = new Set([...d.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/["']/g, "")))
        return names.filter((n) => !/^(serif|sans-serif|monospace|cursive|system-ui|ui-.*|)$/.test(n) && !have.has(n))
      }, [...fonts])
    },
    RECORDER,
  )
  // a line as it is written word by word ("How can", "How can a") is its longest form
  const all = [...seen.entries()].sort((a, b) => b[0].length - a[0].length)
  const lines: Line[] = []
  for (const [text, e] of all) {
    if (lines.some((l) => l.text.startsWith(text) && l.text !== text)) continue
    lines.push({ text, from: r1(e.whole[0] ?? 0), readable: r1(e.whole.length * STEP), size: Math.round(e.size), font: family(e.font) })
  }
  lines.sort((a, b) => a.from - b.from)
  const wrong: Facts["wrong"] = []
  const short = (t: string) => (t.length > 60 ? `${t.slice(0, 57)}...` : t)
  for (const l of lines) {
    const words = l.text.split(/\s+/).length
    const e = seen.get(l.text)!
    if (!e.whole.length) {
      if (e.cut > 0.5) wrong.push({ at: l.from, says: `"${short(l.text)}" runs off the frame` })
      else if (words > 1) wrong.push({ at: l.from, says: `"${short(l.text)}" is never whole and clear on screen` })
      continue
    }
    if (words > 1 && l.readable + STEP < needs(words)) wrong.push({ at: l.from, says: `"${short(l.text)}" can be read for ${l.readable} s; it needs about ${r1(needs(words))} s` })
    if (e.cut > 1 && l.readable < needs(words)) wrong.push({ at: l.from, says: `"${short(l.text)}" runs off the frame for ${r1(e.cut)} s` })
    if (l.size && l.size < SMALL) wrong.push({ at: l.from, says: `"${short(l.text)}" is small (${l.size} px; 32 or more)` })
  }
  for (const f of lacking) wrong.push({ at: 0, says: `the typeface "${f}" did not load: another is shown in its place` })
  return { mark, lines, wrong: wrong.sort((a, b) => a.at - b.at) }
}

/** The facts of a section's scenes; only a scene that changed is measured again. */
export async function factsOf(chapter: string, scenes: number[]): Promise<Map<number, Facts>> {
  const dir = workFolder(chapter, "checks", "facts")
  const live = liveScenes(chapter)
  const out = new Map<number, Facts>()
  await Promise.all(
    scenes.map(async (n) => {
      const s = live.find((x) => x.scene === n)
      if (!s) return
      const file = path.join(dir, `scene-${String(n).padStart(2, "0")}.json`)
      try {
        const kept = JSON.parse(fs.readFileSync(file, "utf8")) as Facts
        if (kept.mark === s.mark) return void out.set(n, kept)
      } catch {
        /* not measured yet */
      }
      const length = timeline(chapter).find((t) => t.scene === n)?.length ?? s.length
      const facts = await measure(chapter, n, length, s.mark)
      saveText(file, JSON.stringify(facts, null, 1))
      out.set(n, facts)
    }),
  )
  return out
}

/** In words, for the Director: what to put right, scene by scene; empty when nothing is. */
export function factsInWords(facts: Map<number, Facts>) {
  return [...facts].sort((a, b) => a[0] - b[0]).flatMap(([n, x]) => x.wrong.map((w) => `- scene ${n}, ${w.at} s in: ${w.says}`)).join("\n")
}
