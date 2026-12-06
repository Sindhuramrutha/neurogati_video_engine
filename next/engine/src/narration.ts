// A scene's narration.md as written: the spoken words, with fact citations ([F3]) and cue marks ({skull-bumps}).
// What the voice speaks has neither; each cue belongs to the word right after it, and is timed from that word.
import fs from "node:fs"
import path from "node:path"

/** A chapter's scene folder: compositions/scene-01 (HyperFrames' layout, plan items 5 and 6). */
export function sceneFolder(chapter: string, scene: number) {
  return path.join(chapter, "compositions", `scene-${String(scene).padStart(2, "0")}`)
}

export interface Narration {
  /** What the voice speaks: the words only. */
  readonly spoken: string
  /** Each cue and the index of the spoken word it belongs to. */
  readonly cues: readonly { name: string; word: number }[]
  /** Rests ({rest}: 2.5 s; {rest-3}: 3 s): the whole silence before this word, where a topic or a page settles. */
  readonly rests: readonly { word: number; seconds: number }[]
  /** The spoken words, in order (whitespace-separated). */
  readonly words: readonly string[]
}

export function readNarration(file: string): Narration {
  const raw = fs
    .readFileSync(file, "utf8")
    .replace(/^#.*$/gm, "") // headings are the writer's, not the teacher's
    .replace(/\*\*|\*|__|`/g, "") // markdown emphasis is never spoken
    .replace(/\[F\d+(?:\s*,\s*F?\d+)*\]/g, " ") // citations are never spoken
  const words: string[] = []
  const cues: { name: string; word: number }[] = []
  const rests: { word: number; seconds: number }[] = []
  // split into cue marks and text; a cue belongs to the next word
  for (const part of raw.split(/(\{[a-z0-9-]+\})/i)) {
    const cue = /^\{([a-z0-9-]+)\}$/i.exec(part)
    const rest = /^rest(?:-([234]))?$/i.exec(cue?.[1] ?? "")
    if (rest) rests.push({ word: words.length, seconds: Number(rest[1] ?? 2.5) })
    else if (cue) cues.push({ name: cue[1]!.toLowerCase(), word: words.length })
    else words.push(...part.split(/\s+/).filter(Boolean))
  }
  const spoken = raw.replace(/\{[a-z0-9-]+\}/gi, "").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim()
  return { spoken, cues, rests, words }
}

/** Which of the voice's words each written word is. */
export function timedWords(narration: Narration, timed: readonly { text: string }[]) {
  const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "")
  const at: number[] = []
  let j = 0
  for (let i = 0; i < narration.words.length; i++) {
    const want = norm(narration.words[i]!)
    let found = -1
    for (let k = j; k < Math.min(timed.length, j + 6); k++) if (want && norm(timed[k]!.text) === want) { found = k; break }
    if (found >= 0) j = found + 1
    at.push(found >= 0 ? found : Math.min(timed.length - 1, Math.round((i / Math.max(1, narration.words.length)) * timed.length)))
  }
  return at
}

/**
 * Cue times from the voice's word timings. The voice may split or join words differently from the text (numbers,
 * hyphens), so words are matched in order by their letters; a word not found is placed in proportion.
 */
export function cueTimes(narration: Narration, timed: readonly { text: string; start_ms: number }[]) {
  const at = timedWords(narration, timed)
  const cues: Record<string, number> = {}
  for (const cue of narration.cues) {
    const word = timed[at[Math.min(cue.word, at.length - 1)] ?? 0]
    cues[cue.name] = Math.round((word?.start_ms ?? 0) / 10) / 100 // seconds, two decimals
  }
  return cues
}
