import fs from "node:fs"
import path from "node:path"
import { makeSource, readSettings, takeInputs, writeSettings } from "../../../engine/src/source.ts"
import { prepareDirector } from "../../../engine/src/director.ts"
import { settleThumbnail } from "../../../engine/src/thumbnail.ts"
import { agentState, closeAgent, dropTerminal } from "./director/terminal.ts"
import { previews, renderState } from "./video.ts"
import { voicingState } from "./voicing.ts"
import { saveText } from "../../../engine/src/safe.ts"

async function still(chapter: string) {
  if (voicingState(chapter)?.running) throw new Error("the voice is being made for this chapter: wait until it is done")
  if (renderState(chapter)?.running) throw new Error("this chapter's video is being rendered: wait until it is done")
  if (Object.values(previews(chapter)).some((p) => p.state === "making")) throw new Error("a section's video is being made for this chapter: wait until it is done")
}

export async function addFiles(chapter: string, files: string[]) {
  if (!files.length) throw new Error("choose a file")
  const s = readSettings(chapter)
  const here = new Set(s.inputs.map((f) => path.basename(f).toLowerCase()))
  for (const f of files) if (here.has(path.basename(f).toLowerCase())) throw new Error(`there is a file named ${path.basename(f)} already: remove it first to replace it`)
  writeSettings(chapter, { ...s, inputs: [...s.inputs, ...takeInputs(chapter, files)] })
  return makeSource(chapter)
}

export async function removeFile(chapter: string, input: string) {
  const s = readSettings(chapter)
  if (!s.inputs.includes(input)) throw new Error(`no such file in this chapter: ${input}`)
  if (s.inputs.length === 1) throw new Error("a chapter keeps at least one file: add the new one first")
  const full = path.resolve(chapter, input)
  if (full.startsWith(path.resolve(chapter) + path.sep)) fs.rmSync(full, { force: true })
  writeSettings(chapter, { ...s, inputs: s.inputs.filter((f) => f !== input) })
  return makeSource(chapter)
}

export function renameChapter(chapter: string, title: string) {
  if (!title.trim()) throw new Error("a chapter needs a name")
  writeSettings(chapter, { ...readSettings(chapter), title: title.trim() })
  prepareDirector(chapter)
  settleThumbnail(chapter)
  return { title: title.trim() }
}

export async function deleteChapter(chapter: string) {
  await still(chapter)
  if (agentState(chapter).name) await closeAgent(chapter)
  dropTerminal(chapter)
  await new Promise((r) => setTimeout(r, 1200))
  fs.rmSync(chapter, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
  return { deleted: path.basename(chapter) }
}

export function renameCourse(course: string, title: string) {
  if (!title.trim()) throw new Error("a course needs a name")
  const file = path.join(course, "course.json")
  saveText(file, JSON.stringify({ ...(JSON.parse(fs.readFileSync(file, "utf8")) as object), title: title.trim() }, null, 2) + "\n")
  return { title: title.trim() }
}

export async function deleteCourse(course: string, all = false) {
  const left = fs.readdirSync(course).filter((d) => fs.existsSync(path.join(course, d, "chapter.json")))
  if (left.length && !all) throw new Error(`delete its ${left.length} chapter${left.length === 1 ? "" : "s"} first`)
  for (const d of left) await still(path.join(course, d))
  for (const d of left) await deleteChapter(path.join(course, d))
  fs.rmSync(course, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
  return { deleted: path.basename(course) }
}
