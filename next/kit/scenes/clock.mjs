// The voice's clock: finds a phrase in a scene's spoken words and gives its time. Every beat of a scene is timed by it.
import fs from "node:fs"
import path from "node:path"

/** x written with `digits` decimals as Python writes it: rounded from the number's exact value, a true tie to even
 *  (toFixed rounds a tie up), so numbers come out the same as the scenes made before the kit. */
export function pyFixed(x, digits = 0) {
  const exact = Math.abs(x).toFixed(60)
  const cut = exact.indexOf(".") + 1 + digits
  const tie = exact[cut] === "5" && /^0*$/.test(exact.slice(cut + 1))
  if (!tie) return (Object.is(x, -0) ? 0 : x).toFixed(digits)
  const down = (x < 0 ? "-" : "") + exact.slice(0, digits ? cut : cut - 1)
  const last = Number(exact[digits ? cut - 1 : cut - 2])
  if (last % 2 === 0) return down
  const step = 10 ** -digits
  return (Number(down) + (x < 0 ? -step : step)).toFixed(digits)
}
/** Python's round(x, digits). */
export const pyRound = (x, digits = 0) => Number(pyFixed(x, digits))
export const f2 = (x) => pyFixed(x, 2)
export const f0 = (x) => pyFixed(x, 0)
/** A list of strings written as a script array: ["#a", "#b"]. */
export const pyList = (items) => "[" + items.map((i) => JSON.stringify(i)).join(", ") + "]"

const norm = (s) => s.toLowerCase().replaceAll("’", "'").replace(/[^a-z0-9']/g, "")

function words(chapter, n) {
  const file = path.join(chapter, "assets", "voice", `scene-${String(n).padStart(2, "0")}.words.json`)
  if (!fs.existsSync(file)) throw new Error(`scene ${n} has no voice yet (assets/voice/scene-${String(n).padStart(2, "0")}.words.json): voice it first`)
  const w = JSON.parse(fs.readFileSync(file, "utf8"))
  return [w.words, w.duration_ms / 1000]
}

/** Finds phrases in the voice, in order; a phrase may begin with '>' to search from the start again. */
export class Clock {
  constructor(chapter, n) {
    ;[this.w, this.dur] = words(chapter, n)
    this.n = n
    this.ws = this.w.map((x) => norm(x.text))
    this.i = 0
  }
  find(phrase) {
    const start = phrase.startsWith(">") ? 0 : this.i
    const p = phrase.replace(/^>+/, "").split(/\s+/).map(norm).filter(Boolean)
    for (let j = start; j <= this.ws.length - p.length; j++) {
      if (p.every((x, k) => this.ws[j + k] === x)) {
        this.i = j
        const a = this.w[j].start_ms / 1000
        const last = this.w[j + p.length - 1]
        return [a, (last.start_ms + (last.duration_ms ?? 300)) / 1000]
      }
    }
    throw new Error(`scene ${this.n}: phrase not found in the voice: ${JSON.stringify(phrase)}`)
  }
}

/** A cue: a phrase, [phrase, offset in seconds], or a number of seconds. Returns [start, end]. */
export function T(clock, at) {
  if (typeof at === "number") return [at, at + 1]
  if (Array.isArray(at)) {
    const [a, e] = clock.find(at[0])
    return [a + at[1], e + at[1]]
  }
  return clock.find(at)
}

/** What a scene's designed graphics are given: phrase times, always searched from the start (order never matters). */
export class Kit {
  constructor(chapter, n, sid) {
    this.chapter = chapter
    this.n = n
    this.sid = sid
    this.ck = new Clock(chapter, n)
    this.dur = this.ck.dur + 1.5
  }
  /** When the phrase starts (plus an offset). */
  t(phrase, off = 0) {
    this.ck.i = 0
    return pyRound(this.ck.find(phrase)[0] + off, 2)
  }
  /** When the phrase ends (plus an offset). */
  e(phrase, off = 0) {
    this.ck.i = 0
    return pyRound(this.ck.find(phrase)[1] + off, 2)
  }
  /** A cue (phrase, [phrase, offset] or seconds) as its start time. */
  at(cue) {
    if (typeof cue === "number") return cue
    if (Array.isArray(cue)) return this.t(cue[0], cue[1])
    return this.t(cue)
  }
}
