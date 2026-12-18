import fs from "node:fs"
import path from "node:path"
import { readJson, saveText } from "./safe.ts"

export type StopName = "plan" | "scripts" | "look" | `section-${number}` | "thumbnail"
export interface Stop {
  state: "waiting" | "approved" | "changes"
  asked: string
  decided?: string
  words?: string
  note?: string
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

export function askStop(chapter: string, name: StopName, note: string) {
  const stops = readStops(chapter)
  const was = stops[name]
  const before = was?.state === "approved" ? { ...(was.decided ? { decided: was.decided } : {}), ...(was.words ? { words: was.words } : {}) } : was?.before
  stops[name] = { state: "waiting", asked: new Date().toISOString(), note, ...(before ? { before } : {}) }
  write(chapter, stops)
  return stops[name]
}

export function sectionPut(stops: Stops, n: number) {
  const s = stops[`section-${n}`]
  if (!s || !["waiting", "approved"].includes(s.state)) return false
  const plan = stops.plan?.decided ?? ""
  return (s.decided ?? s.asked) > plan || s.asked > plan
}

export function askAgain(chapter: string, name: StopName) {
  const was = readStops(chapter)[name]
  if (!was) throw new Error(`"${name}" was never asked`)
  return askStop(chapter, name, was.note ?? "")
}

export function decideStop(chapter: string, name: StopName, approved: boolean, words = "") {
  const stops = readStops(chapter)
  const stop = stops[name] ?? { state: "waiting", asked: new Date().toISOString() }
  stops[name] = { ...stop, state: approved ? "approved" : "changes", decided: new Date().toISOString(), ...(words ? { words } : {}) }
  write(chapter, stops)
  return stops[name]
}

export const approved = (chapter: string, name: StopName) => readStops(chapter)[name]?.state === "approved"
