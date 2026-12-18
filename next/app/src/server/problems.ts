import fs from "node:fs"
import path from "node:path"
import { chapterNames, pipeline } from "../../../engine/src/places.ts"
import { saveText } from "../../../engine/src/safe.ts"

export interface Problem {
  id: string
  at: string
  chapter: string
  text: string
}
const file = path.join(pipeline, "runtime-data", "app", "problems.json")

export function listProblems(): Problem[] {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Problem[]
  } catch {
    return []
  }
}
const keep = (list: Problem[]) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  saveText(file, JSON.stringify(list, null, 2) + "\n")
}
export function clearProblem(id?: string) {
  keep(id ? listProblems().filter((p) => p.id !== id) : [])
}
export function reportProblem(chapter: string, text: unknown) {
  if (typeof text !== "string" || !text.trim() || text.trim() === "undefined") throw new Error("say what is wrong, in the problem field")
  const n = chapterNames(chapter)
  keep([{ id: Date.now().toString(36), at: new Date().toISOString(), chapter: `${n.course}: ${n.chapter}`, text: text.trim().slice(0, 1500) }, ...listProblems()].slice(0, 200))
}
