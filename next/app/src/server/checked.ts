// One check a section (25 Nov: with four ways to check, a Director checked, mended, checked again, and began to build tools of its
// own). Open again when the owner says something about the section. <chapter>/.director/checks/checked.json
import fs from "node:fs"
import path from "node:path"
import { readStops } from "../../../engine/src/stops.ts"
import { workFolder } from "./media/common.ts"
import { saveText } from "../../../engine/src/safe.ts"

const fileOf = (chapter: string) => path.join(workFolder(chapter, "checks"), "checked.json")

function read(chapter: string): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(fileOf(chapter), "utf8")) as Record<string, string>
  } catch {
    return {} // none yet
  }
}

/** Whether the section was checked since the owner last said something about it. */
export function wasChecked(chapter: string, section: number): boolean {
  return (read(chapter)[section] ?? "") > (readStops(chapter)[`section-${section}`]?.decided ?? "")
}

export function setChecked(chapter: string, section: number) {
  saveText(fileOf(chapter), JSON.stringify({ ...read(chapter), [section]: new Date().toISOString() }, null, 2) + "\n")
}
