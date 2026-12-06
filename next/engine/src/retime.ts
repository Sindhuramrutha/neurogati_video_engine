// A built scene spoken again (another voice, or the same voice speaking better: 24 Nov) keeps its picture and its motion
// on the same words, by code: every time it was built to is moved to where the same word is said now. Before, the
// Director wrote every time of every scene again by hand: 146 scenes, for a voice that says the same words.
//   scene.html / scene.js   the scene's timeline, as it was built, is played through a table of moments [built, now]
//                           (a marked block at the end of its script); its clips and its length are moved too
//   backgrounds.json, sounds.json   their times in seconds are moved (their cue names follow by themselves)
//   retime.json             the words the scene was built to: every later voice is measured from these
// A scene whose words changed is not moved: the Director times it, as before.
import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "./narration.ts"
import { readCues, slot, type Cues } from "./root.ts"
import { saveText } from "./safe.ts"

interface Word {
  text: string
  start_ms: number
}
/** A voice a scene was, or is, timed to: its words, its cues and the scene's whole length in seconds. */
export interface Spoken {
  words: Word[]
  cues: Record<string, number>
  length: number
}
/** Moments of one voice and the same moments of another, in seconds, both rising. */
export type Moments = [number, number][]

const START = "/* retimed by the app */"
const END = "/* end of retimed */"
const block = new RegExp(`\\n?[ \\t]*${START.replace(/[/*]/g, "\\$&")}[\\s\\S]*?${END.replace(/[/*]/g, "\\$&")}`, "g")
const pad = (n: number) => String(n).padStart(2, "0")
const r2 = (n: number) => Math.round(n * 100) / 100
const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

const wordsFile = (chapter: string, scene: number) => path.join(chapter, "assets", "voice", `scene-${pad(scene)}.words.json`)
const keptFile = (chapter: string, scene: number) => path.join(sceneFolder(chapter, scene), "retime.json")

/** The voice a scene has now; undefined when it has none. */
export function spokenNow(chapter: string, scene: number): Spoken | undefined {
  const cues: Cues | undefined = readCues(chapter, scene)
  if (!cues || !fs.existsSync(wordsFile(chapter, scene))) return undefined
  const { words } = JSON.parse(fs.readFileSync(wordsFile(chapter, scene), "utf8")) as { words: Word[] }
  return { words, cues: cues.cues, length: slot(cues) }
}

/**
 * The same moments in two voices: the start, the words, the end. Not every word: a small word's length says nothing about
 * the motion around it, so a word joins when the last one is over 1.5 s before it, and every cue's word always does (a
 * picture appears there). Undefined when the two say different words.
 */
export function moments(from: Spoken, to: Spoken): Moments | undefined {
  // the same letters in the same order; a word one voice splits in two ("well-known") is paired where it starts
  const letters = (words: Word[]) => words.map((w) => bare(w.text)).join("")
  const said = letters(from.words)
  if (!said || said !== letters(to.words)) return undefined
  const starts = new Map<number, number>()
  let k = 0
  for (const w of to.words) {
    if (bare(w.text) && !starts.has(k)) starts.set(k, w.start_ms)
    k += bare(w.text).length
  }
  const pairs: [number, number][] = []
  k = 0
  for (const w of from.words) {
    const there = starts.get(k)
    if (bare(w.text) && there !== undefined) pairs.push([w.start_ms, there])
    k += bare(w.text).length
  }
  const cues = new Set(Object.values(from.cues).map((s) => Math.round(s * 100)))
  const out: Moments = [[0, 0]]
  for (const [p, q] of pairs) {
    const x = r2(p / 1000)
    const y = r2(q / 1000)
    const last = out.at(-1)!
    const cue = cues.has(Math.round(x * 100))
    if (x - last[0] < (cue ? 0.25 : 1.5) || y - last[1] < 0.1) {
      // a cue just after an ordinary word takes its place
      if (cue && out.length > 1 && !cues.has(Math.round(last[0] * 100)) && y > out.at(-2)![1] + 0.1 && x > out.at(-2)![0] + 0.1) out[out.length - 1] = [x, y]
      continue
    }
    out.push([x, y])
  }
  while (out.length > 1 && (out.at(-1)![0] > from.length - 0.1 || out.at(-1)![1] > to.length - 0.1)) out.pop()
  out.push([from.length, to.length])
  return out
}

/** A moment of the first voice, in the second. */
export function moved(table: Moments, t: number) {
  const i = Math.max(1, Math.min(table.length - 1, table.findIndex((m) => m[0] >= t) < 0 ? table.length - 1 : table.findIndex((m) => m[0] >= t)))
  const [a, b] = [table[i - 1]!, table[i]!]
  return r2(a[1] + ((t - a[0]) / (b[0] - a[0])) * (b[1] - a[1]))
}

/** The block at the end of a scene's script: the built timeline, played through the table. */
function played(id: string, table: Moments, from: Spoken, to: Spoken) {
  const [B, N] = table.at(-1)!
  const cues = Object.entries(from.cues).map(([name, s]) => `${name} ${s} -> ${to.cues[name] ?? "?"}`).join(", ")
  return `
    ${START}
    // The voice was made again after this scene was built. Every second written above is a second of the voice it was
    // built to; this plays them where the same words are said now. Keep it, and write new times in the same (built)
    // seconds: a cue, built -> now: ${cues}.
    // Building the scene anew from the voice as it is now? Leave this block out.
    (function () {
      const M = ${JSON.stringify(table)};
      const built = window.__timelines["${id}"], now = gsap.timeline({ paused: true });
      const back = (t) => { let i = 1; while (i < M.length - 1 && M[i][1] < t) i++; const a = M[i - 1], b = M[i]; return a[0] + ((t - a[1]) / (b[1] - a[1])) * (b[0] - a[0]); };
      now.fromTo(built, { time: 0 }, { time: ${B}, duration: ${N}, ease: (p) => back(p * ${N}) / ${B}, immediateRender: false }, 0);
      window.__timelines["${id}"] = now;
    })();
    ${END}`
}

/** The clips of a scene's page (data-start, data-duration): moved from the times they were built with, which are kept. */
function movedClips(html: string, table: Moments, length: number) {
  return html.replace(/<[a-z][^<>]*\bdata-(?:start|duration)="[^<>]*>/gi, (tag) => {
    const get = (name: string) => new RegExp(`\\bdata-${name}="([\\d.]+)"`).exec(tag)?.[1]
    if (/\bdata-composition-id=/.test(tag)) return tag.replace(/\bdata-duration="[\d.]+"/, `data-duration="${length}"`)
    const start = get("built-start") ?? get("start")
    const duration = get("built-duration") ?? get("duration")
    if (start === undefined) return tag
    const s = moved(table, Number(start))
    let out = tag.replace(/ data-built-(?:start|duration)="[\d.]+"/g, "").replace(/\bdata-start="[\d.]+"/, `data-start="${s}" data-built-start="${start}"`)
    if (duration !== undefined) {
      const e = moved(table, Math.min(table.at(-1)![0], Number(start) + Number(duration)))
      out = out.replace(/\bdata-duration="[\d.]+"/, `data-duration="${r2(Math.max(0.1, e - s))}" data-built-duration="${duration}"`)
    }
    return out
  })
}

const registered = (id: string) => new RegExp(`window\\.__timelines\\[["']${id}["']\\]\\s*=\\s*[A-Za-z_$][\\w$]*\\s*;?`, "g")

/**
 * Moves a built scene from the voice it had (`before`) to the one it has now. Returns false when it cannot be done by
 * code (its words changed, or its timeline is not where every scene registers it): the Director times it then.
 */
export function retime(chapter: string, scene: number, before: Spoken): boolean {
  const folder = sceneFolder(chapter, scene)
  const html = path.join(folder, "scene.html")
  const js = path.join(folder, "scene.js")
  const now = spokenNow(chapter, scene)
  if (!fs.existsSync(html) || !now) return false
  const id = `scene-${pad(scene)}`
  const files = [js, html].filter((f) => fs.existsSync(f))
  const script = files.find((f) => registered(id).test(fs.readFileSync(f, "utf8")))
  const step = moments(before, now)
  if (!script || !step) return false
  // the voice it was built to: kept the first time; with its block gone, the scene has been built anew since
  const whole = fs.readFileSync(script, "utf8")
  const kept = whole.includes(START) && fs.existsSync(keptFile(chapter, scene)) ? (JSON.parse(fs.readFileSync(keptFile(chapter, scene), "utf8")) as Spoken) : before
  const table = moments(kept, now)
  if (!table) return false
  saveText(keptFile(chapter, scene), JSON.stringify(kept) + "\n")
  const clean = whole.replace(block, "")
  // after the last line that registers it, before whatever closes the script
  const last = [...clean.matchAll(registered(id))].at(-1)!
  const at = last.index! + last[0].length
  fs.writeFileSync(script, clean.slice(0, at) + played(id, table, kept, now) + clean.slice(at))
  const page = fs.readFileSync(html, "utf8")
  const shifted = movedClips(page, table, now.length)
  if (shifted !== page) fs.writeFileSync(html, shifted)
  for (const name of ["backgrounds.json", "sounds.json"]) {
    const file = path.join(folder, name)
    if (!fs.existsSync(file)) continue
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as { at?: unknown }[] | { backgrounds?: { at?: unknown }[] }
    const list = Array.isArray(data) ? data : (data.backgrounds ?? [])
    for (const x of list) {
      const t = typeof x.at === "number" ? x.at : /^\d+(\.\d+)?$/.test(String(x.at ?? "")) ? Number(x.at) : undefined
      if (t) x.at = moved(step, t)
    }
    saveText(file, JSON.stringify(data, null, 2) + "\n")
  }
  return true
}
