// A course's promo (4 Dec, the owner: "for every course there can be a promo video"): made by a course Director, in a
// folder of the course that the app treats as a chapter of its own kind, so its plan, stops, voice, scenes, live view
// and render are the chapters' own.
//   courses/<course>/promo/chapter.json   { "title": "<course>: promo", "kind": "promo", ... }
//   courses/<course>/promo/COURSE.md      the course's chapters as they stand: written each time its Director is prepared
// Its Director reads the chapters (it may read anywhere) and changes only the promo's folder.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { courses, courseTitle } from "./places.ts"
import { readJson } from "./safe.ts"
import { settleThumbnail } from "./thumbnail.ts"

export const PROMO = "promo"

/** Whether a folder is a course's promo, not a chapter. */
export function isPromo(folder: string) {
  const file = path.join(folder, "chapter.json")
  if (!fs.existsSync(file)) return false
  try {
    return readJson<{ kind?: string }>(file).kind === "promo"
  } catch {
    return false
  }
}

const rel = (p: string) => p.replaceAll("\\", "/")

/** The course's chapters, as they stand: for the promo's Director to read from. */
export function courseIndex(course: string) {
  const folder = path.join(courses, course)
  const chapters = fs
    .readdirSync(folder)
    .filter((c) => fs.existsSync(path.join(folder, c, "chapter.json")) && !isPromo(path.join(folder, c)))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const lines = [`# ${courseTitle(course)}: the course, chapter by chapter`, "", `The course folder: \`${rel(folder)}\``]
  if (fs.existsSync(path.join(folder, "kit"))) lines.push(`Its kit (world, threads, gallery, the chapters' opening): \`${rel(path.join(folder, "kit"))}\``)
  lines.push("", "Each chapter's files are in its folder; read them, never change them.", "")
  for (const c of chapters) {
    const ch = path.join(folder, c)
    const title = readJson<{ title?: string }>(path.join(ch, "chapter.json")).title ?? c
    const has = (f: string) => fs.existsSync(path.join(ch, f))
    const scenes = has("compositions") ? fs.readdirSync(path.join(ch, "compositions")).filter((d) => /^scene-\d+$/.test(d)).length : 0
    const films = has("renders") ? fs.readdirSync(path.join(ch, "renders")).filter((f) => f.endsWith(".mp4") && !f.endsWith(".part.mp4")).sort().reverse() : []
    const thumb = settleThumbnail(ch)
    lines.push(`## ${title}`, `- Folder: \`${rel(ch)}\``)
    const plan = ["plan/plan.md", "plan/story.md", "plan/choices.md", "plan/look.md"].filter(has)
    if (plan.length) lines.push(`- Plan: ${plan.map((p) => `\`${p}\``).join(", ")}`)
    if (scenes) lines.push(`- Scenes: ${scenes} (each \`compositions/scene-NN/\`: script.md, scene.html, its pictures in assets/)`)
    if (has("plan/look")) lines.push("- Style frames: `plan/look/`")
    if (has("credits.json")) lines.push("- Where its pictures come from: `credits.json`")
    if (thumb) lines.push(`- Thumbnail: \`${thumb}\``)
    if (films[0]) lines.push(`- Film: \`renders/${films[0]}\``)
    lines.push("")
  }
  return lines.join("\n")
}

/** Writes COURSE.md in the promo's folder: the course as it stands now. */
export function writeCourseIndex(promo: string) {
  fs.writeFileSync(path.join(promo, "COURSE.md"), courseIndex(path.basename(path.dirname(promo))) + "\n")
}

/** The index as a file to make the promo's source from (createChapter takes files). */
export function courseIndexFile(course: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "promo-"))
  const file = path.join(dir, "course.md")
  fs.writeFileSync(file, courseIndex(course) + "\n")
  return file
}
