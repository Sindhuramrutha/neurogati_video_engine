// The owner's stops (plan item 27): after the plan, after the scripts, after the look (24 Nov: the look book, its style
// frames and one pilot scene, before a chapter is built), after each section's visuals; and (4 Dec) the chapter's
// thumbnail, made when every section is with the owner. The Director
// asks for one when its work is ready; the owner approves it in the app, or tells the Director in its chat (which
// records the owner's words). <chapter>/plan/stops.json:
//   { "plan": {...}, "scripts": {...}, "sections": { "1": {...}, ... } }   each { state, asked, decided?, words? }
import fs from "node:fs"
import path from "node:path"
import { readJson, saveText } from "./safe.ts"

export type StopName = "plan" | "scripts" | "look" | `section-${number}` | "thumbnail"
export interface Stop {
  state: "waiting" | "approved" | "changes"
  asked: string
  decided?: string
  /** The owner's words with the decision (what to change, or "fine"). */
  words?: string
  /** What the Director said it is asking the owner to look at. */
  note?: string
  /** Approved before it was asked again: when, and the owner's words. */
  before?: { decided?: string; words?: string }
}
type Stops = Record<string, Stop>

const file = (chapter: string) => path.join(chapter, "plan", "stops.json")

export function readStops(chapter: string): Stops {
  return fs.existsSync(file(chapter)) ? readJson<Stops>(file(chapter)) : {}
}

function write(chapter: string, stops: Stops) {
  fs.mkdirSync(path.dirname(file(chapter)), { recursive: true })
  saveText(file(chapter), JSON.stringify(stops, null, 2) + "\n")
}

export const validStop = (name: string): name is StopName => /^(plan|scripts|look|section-\d+|thumbnail)$/.test(name)

/** The Director asks the owner to look: the stop waits until the owner decides. */
export function askStop(chapter: string, name: StopName, note: string) {
  const stops = readStops(chapter)
  const was = stops[name]
  const before = was?.state === "approved" ? { ...(was.decided ? { decided: was.decided } : {}), ...(was.words ? { words: was.words } : {}) } : was?.before
  stops[name] = { state: "waiting", asked: new Date().toISOString(), note, ...(before ? { before } : {}) }
  write(chapter, stops)
  return stops[name]
}

/** Whether a section is with the owner now (waiting or approved), as the plan stands: a stop asked before the plan was approved
 *  belongs to an older film (26 Nov: chapter 1's remake took its old sections 3 to 6 for asked, and stood still). */
export function sectionPut(stops: Stops, n: number) {
  const s = stops[`section-${n}`]
  if (!s || !["waiting", "approved"].includes(s.state)) return false
  const plan = stops.plan?.decided ?? ""
  return (s.decided ?? s.asked) > plan || s.asked > plan
}

/** An approval the owner takes back: the stop waits again, as it was asked. */
export function askAgain(chapter: string, name: StopName) {
  const was = readStops(chapter)[name]
  if (!was) throw new Error(`"${name}" was never asked`)
  return askStop(chapter, name, was.note ?? "")
}

/** The owner's decision: approved, or changes wanted (with what to change). */
export function decideStop(chapter: string, name: StopName, approved: boolean, words = "") {
  const stops = readStops(chapter)
  const stop = stops[name] ?? { state: "waiting", asked: new Date().toISOString() }
  stops[name] = { ...stop, state: approved ? "approved" : "changes", decided: new Date().toISOString(), ...(words ? { words } : {}) }
  write(chapter, stops)
  return stops[name]
}

export const approved = (chapter: string, name: StopName) => readStops(chapter)[name]?.state === "approved"
