import { spawnSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { scenes } from "./chapter.ts"
import { readNarration, sceneFolder } from "./narration.ts"
import { programs } from "./platform.ts"
import { readJson, saveText } from "./safe.ts"

const PLACING = 1

export function recordingOf(chapter: string): string | undefined {
  const file = path.join(chapter, "chapter.json")
  if (!fs.existsSync(file)) return undefined
  const rec = readJson<{ narration?: { recording?: string } }>(file).narration?.recording
  return rec ? path.join(chapter, rec) : undefined
}

export function recordingKey(file: string) {
  const s = fs.statSync(file)
  return `recording/${path.basename(file)}/${s.size}/${Math.round(s.mtimeMs)}/placing:${PLACING}`
}

export interface Stretches {
  total: number
  stretches: [number, number][]
}

export function speechStretches(audio: string, quiet = -35, pause = 0.25): Stretches {
  const all = spawnSync(programs.ffmpeg, ["-hide_banner", "-i", audio, "-af", `silencedetect=noise=${quiet}dB:d=${pause}`, "-f", "null", "-"], { encoding: "utf8", windowsHide: true, maxBuffer: 64 << 20 }).stderr ?? ""
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(all)
  if (!d) throw new Error(`${path.basename(audio)} could not be read as sound`)
  const total = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])
  const starts = [...all.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])))
  const ends = [...all.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]))
  const stretches: [number, number][] = []
  let at = 0
  if (starts[0] !== undefined && starts[0] < 0.05) {
    starts.shift()
    at = ends.shift() ?? total
  }
  for (let i = 0; i <= starts.length; i++) {
    const stop = Math.min(starts[i] ?? total, total)
    if (stop - at > 0.12) stretches.push([at, stop])
    at = ends[i] ?? total
  }
  return { total, stretches }
}

export const letters = (w: string) => [...w.normalize("NFC")].filter((c) => /\p{L}|\p{N}/u.test(c) && !/\p{M}/u.test(c)).length || 1

export const breakAfter = (w: string) => (/[.!?…।॥]["'”’)\]]*$/.test(w) ? 3 : /[,;:—–\-"”’)]$/.test(w) ? 2 : 0)

export interface Placed {
  words: { text: string; start_ms: number; duration_ms: number }[]
  cuts: number[]
  stretches: [number, number][]
  doubtful: { from: number; to: number; text: string; ratio: number }[]
  midPhrase: number
}

export function placeWords(words: readonly string[], heard: Stretches, ends: ReadonlySet<number> = new Set()): Placed {
  const n = words.length
  if (!n) throw new Error("there are no words to place")
  let stretches = heard.stretches.map((s) => [...s] as [number, number])
  if (!stretches.length) throw new Error("the recording has no speech in it (or it is too quiet)")
  while (stretches.length > n) {
    let k = 1
    for (let i = 2; i < stretches.length; i++) if (stretches[i]![0] - stretches[i - 1]![1] < stretches[k]![0] - stretches[k - 1]![1]) k = i
    stretches[k - 1]![1] = stretches[k]![1]
    stretches = stretches.filter((_, i) => i !== k)
  }
  const m = stretches.length
  const weight = words.map(letters)
  const strength = words.map((w, i) => (i === n - 1 ? 3 : breakAfter(w)))
  const dur = stretches.map(([a, b]) => b - a)
  const T = dur.reduce((a, b) => a + b, 0)
  const W = weight.reduce((a, b) => a + b, 0)
  const pre = [0]
  for (const x of weight) pre.push(pre.at(-1)! + x)
  const inside = [0]
  for (let i = 0; i < n; i++) inside.push(inside.at(-1)! + (ends.has(i) ? 1 : 0))
  const crossing = (i: number, k: number) => inside[k - 1]! - inside[i]!
  const cost = (i: number, k: number, j: number) => {
    const r = Math.log((pre[k]! - pre[i]!) / W / (dur[j]! / T))
    const end = strength[k - 1]!
    return r * r + (end === 3 ? 0 : end === 2 ? 0.15 : 1.2) + 6 * crossing(i, k)
  }
  const longest = Math.max(40, Math.ceil((4 * n) / m))
  const INF = Number.POSITIVE_INFINITY
  const best = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(INF))
  const from = Array.from({ length: m + 1 }, () => new Int32Array(n + 1).fill(-1))
  best[0]![0] = 0
  for (let j = 1; j <= m; j++)
    for (let k = j; k <= n - (m - j); k++)
      for (let i = Math.max(j - 1, k - longest); i < k; i++) {
        const before = best[j - 1]![i]!
        if (before === INF) continue
        const c = before + cost(i, k, j - 1)
        if (c < best[j]![k]!) {
          best[j]![k] = c
          from[j]![k] = i
        }
      }
  if (best[m]![n] === INF) throw new Error("the words could not be placed on the recording")
  const cuts = [n]
  for (let j = m, k = n; j > 0; j--) {
    k = from[j]![k]!
    cuts.unshift(k)
  }
  const share = (i: number, k: number, j: number) => Math.log((pre[k]! - pre[i]!) / W / (dur[j]! / T))
  const FAR = Math.log(1.8)
  for (let j = 0; j + 1 < m; j++) {
    const i0 = cuts[j]!
    const i2 = cuts[j + 2]!
    const a = share(i0, cuts[j + 1]!, j)
    const b = share(cuts[j + 1]!, i2, j + 1)
    if (!(Math.abs(a) > FAR && Math.abs(b) > FAR && Math.sign(a) !== Math.sign(b))) continue
    let best = cuts[j + 1]!
    let least = a * a + b * b
    for (let k = i0 + 1; k < i2; k++) {
      if (crossing(i0, k) + crossing(k, i2) > crossing(i0, cuts[j + 1]!) + crossing(cuts[j + 1]!, i2)) continue
      const c = share(i0, k, j) ** 2 + share(k, i2, j + 1) ** 2
      if (c < least) {
        least = c
        best = k
      }
    }
    cuts[j + 1] = best
  }
  const placed: Placed["words"] = []
  const doubtful: Placed["doubtful"] = []
  for (let j = 0; j < m; j++) {
    const [a, b] = stretches[j]!
    const i0 = cuts[j]!
    const i1 = cuts[j + 1]!
    const w = pre[i1]! - pre[i0]!
    const ratio = w / W / (dur[j]! / T)
    if (ratio > 1.8 || ratio < 1 / 1.8) doubtful.push({ from: a, to: b, text: words.slice(i0, i1).join(" "), ratio: Math.round(ratio * 100) / 100 })
    let t = a
    for (let i = i0; i < i1; i++) {
      const d = ((b - a) * weight[i]!) / w
      placed.push({ text: words[i]!, start_ms: Math.round(t * 1000), duration_ms: Math.round(d * 1000) })
      t += d
    }
  }
  const midPhrase = cuts.slice(1).filter((k) => strength[k - 1] === 0).length
  return { words: placed, cuts, stretches, doubtful, midPhrase }
}

export interface Alignment {
  key: string
  recording: string
  total: number
  scenes: { scene: number; from: number; to: number; words: Placed["words"] }[]
  doubtful: Placed["doubtful"]
  midPhrase: number
  stretches: number
}

const alignmentFile = (chapter: string) => path.join(chapter, "assets", "voice", "recording.json")

export function alignRecording(chapter: string): Alignment {
  const recording = recordingOf(chapter)
  if (!recording || !fs.existsSync(recording)) throw new Error("this chapter's narration is not a recording (set_narration names one)")
  const list = scenes(chapter)
  const missing = list.filter((n) => !fs.existsSync(path.join(sceneFolder(chapter, n), "script.md")))
  if (!list.length || missing.length)
    throw new Error(`the recording is placed on every scene's script at once: write ${list.length ? `scene${missing.length === 1 ? "" : "s"} ${missing.join(", ")}` : "the scenes' scripts"} first`)
  const scripts = list.map((n) => readNarration(path.join(sceneFolder(chapter, n), "script.md")))
  const key = crypto.createHash("sha256").update(recordingKey(recording)).update(JSON.stringify(scripts.map((s) => s.words))).digest("hex").slice(0, 20)
  const file = alignmentFile(chapter)
  if (fs.existsSync(file)) {
    const kept = readJson<Alignment>(file)
    if (kept.key === key) return kept
  }
  const words = scripts.flatMap((s) => s.words)
  const ends = new Set<number>()
  let count = 0
  for (const s of scripts) ends.add((count += s.words.length) - 1)
  const heard = speechStretches(recording)
  const placed = placeWords(words, heard, ends)
  const edge = (w: number) => {
    if (w <= 0) return 0
    if (w >= words.length) return heard.total
    const j = placed.cuts.indexOf(w)
    if (j > 0) return (placed.stretches[j - 1]![1] + placed.stretches[j]![0]) / 2
    return placed.words[w]!.start_ms / 1000
  }
  const out: Alignment["scenes"] = []
  let first = 0
  list.forEach((scene, i) => {
    const n = scripts[i]!.words.length
    out.push({ scene, from: Math.round(edge(first) * 1000) / 1000, to: Math.round(edge(first + n) * 1000) / 1000, words: placed.words.slice(first, first + n) })
    first += n
  })
  const alignment: Alignment = { key, recording: path.relative(chapter, recording).replaceAll("\\", "/"), total: heard.total, scenes: out, doubtful: placed.doubtful, midPhrase: placed.midPhrase, stretches: placed.stretches.length }
  saveText(file, JSON.stringify(alignment) + "\n")
  return alignment
}

export function recordedScene(chapter: string, scene: number, audio: string, wordsFile: string) {
  const a = alignRecording(chapter)
  const part = a.scenes.find((s) => s.scene === scene)
  if (!part) throw new Error(`scene ${scene} is not in the recording's placing`)
  fs.mkdirSync(path.dirname(audio), { recursive: true })
  const r = spawnSync(programs.ffmpeg, ["-y", "-v", "error", "-ss", part.from.toFixed(3), "-to", part.to.toFixed(3), "-i", path.join(chapter, a.recording), "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "160k", audio], { encoding: "utf8", windowsHide: true })
  if (r.status !== 0) throw new Error(`scene ${scene} could not be cut from the recording: ${(r.stderr ?? "").slice(-300)}`)
  const shift = Math.round(part.from * 1000)
  const timed = {
    duration_ms: Math.round((part.to - part.from) * 1000),
    words: part.words.map((w) => ({ text: w.text, start_ms: w.start_ms - shift, duration_ms: w.duration_ms })),
  }
  saveText(wordsFile, JSON.stringify(timed))
  return timed
}

export function recordedVoiceKey(chapter: string, scene: number): string | undefined {
  const file = recordingOf(chapter)
  if (!file || !fs.existsSync(file)) return undefined
  try {
    const part = alignRecording(chapter).scenes.find((s) => s.scene === scene)
    if (!part) return undefined
    const piece = crypto.createHash("sha256").update(JSON.stringify([part.from, part.to, part.words])).digest("hex").slice(0, 12)
    return `${recordingKey(file)}/piece:${piece}`
  } catch {
    return undefined
  }
}

export function recordingReport(chapter: string) {
  const a = alignRecording(chapter)
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
  const lines = [
    `The recording (${clock(a.total)}) is placed on ${a.scenes.length} scene${a.scenes.length === 1 ? "" : "s"}: ${a.stretches} stretches of speech; ${a.midPhrase} end mid-phrase.`,
    ...a.scenes.map((s) => `  scene ${s.scene}: ${clock(s.from)}-${clock(s.to)} (${(s.to - s.from).toFixed(1)} s), ${s.words.length} words`),
  ]
  if (a.doubtful.length)
    lines.push(
      `Where the words and the time disagree (the script may not be what is read there: a word missing, added or said differently; mend the script to the recording, or ask the owner):`,
      ...a.doubtful.slice(0, 12).map((d) => `  ${clock(d.from)}-${clock(d.to)}: ${d.ratio > 1 ? "too many words" : "too few words"} for its time: "${d.text.slice(0, 120)}"`),
    )
  return lines.join("\n")
}
