// Where a rest may be put into a voice. The words' times come from an aligner and are often 50 to 250 ms late: a cut
// placed by them alone fell inside the next word (its first sound, a long silence, then the rest of it). The place is
// found in the sound itself: the quiet between the two words.
import path from "node:path"
import { spawnSync } from "node:child_process"
import { programs } from "./platform.ts"

const RATE = 48000
const FRAME = RATE / 200 // 5 ms
const QUIET = -45 // dB: under every sound of a voice, over its breath of room

/** A voice's level in dB, one figure for each 5 ms. */
export function levelsOf(audio: string): Float32Array {
  const r = spawnSync(programs.ffmpeg, ["-v", "error", "-i", audio, "-f", "s16le", "-ac", "1", "-ar", String(RATE), "-"], { maxBuffer: 2 ** 30, windowsHide: true })
  if (r.status !== 0) throw new Error(`the voice could not be read: ${path.basename(audio)}`)
  const b = r.stdout as Buffer
  const s = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)))
  const out = new Float32Array(Math.floor(s.length / FRAME))
  for (let k = 0; k < out.length; k++) {
    let a = 0
    for (let j = k * FRAME; j < (k + 1) * FRAME; j++) a += s[j]! * s[j]!
    out[k] = 20 * Math.log10(Math.sqrt(a / FRAME) / 32768 + 1e-7)
  }
  return out
}

/** The quiets of 30 ms or more between two frames, in order. */
function quiets(level: Float32Array, from: number, to: number) {
  const out: { from: number; to: number }[] = []
  let start = -1
  const end = Math.min(level.length, to)
  for (let k = Math.max(0, from); k <= end; k++) {
    if (k < end && level[k]! < QUIET) {
      if (start < 0) start = k
    } else if (start >= 0) {
      if (k - start >= 6) out.push({ from: start, to: k })
      start = -1
    }
  }
  return out
}

/** Where a rest is cut before a word, in seconds: close before the word's first sound, in the last quiet of 80 ms or more
 *  that begins before the time the aligner gave (the longest quiet, when there is none). Undefined: the voice runs on
 *  there, and is not cut. */
export function restPlace(level: Float32Array, before: { start_ms: number; duration_ms?: number }, next: { start_ms: number; duration_ms?: number }): number | undefined {
  const from = Math.min(before.start_ms + (before.duration_ms ?? 0) / 2, next.start_ms - 60)
  const to = next.start_ms + Math.min(150, (next.duration_ms ?? 0) / 2)
  const all = quiets(level, Math.round(from / 5), Math.round(to / 5))
  const q = all.filter((x) => x.to - x.from >= 16 && x.from < Math.round(next.start_ms / 5)).at(-1) ?? all.sort((a, b) => b.to - b.from - (a.to - a.from))[0]
  return q && (Math.max((q.from + q.to) / 2, q.to - 8) * 5) / 1000
}
