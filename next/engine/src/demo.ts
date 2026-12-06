// The sample course, shipped with the app (next/demo/): the same small, neutral lesson as a deck, a Word document and
// Markdown with its picture, so a new member of the team sees every kind of input work. Made once, on a machine that has no
// course yet; its chapters then live with the others (and may be deleted: they do not come back).
import fs from "node:fs"
import path from "node:path"
import { courses, repo } from "./places.ts"
import { createChapter, readSettings, writeSettings } from "./source.ts"
import { saveText } from "./safe.ts"

const folder = path.join(repo, "next", "demo")

interface Demo {
  course: string
  title: string
  chapters: { name: string; title: string; files: string[] }[]
}

export const readDemo = (): Demo => JSON.parse(fs.readFileSync(path.join(folder, "demo.json"), "utf8")) as Demo

const anyCourse = () => fs.existsSync(courses) && fs.readdirSync(courses, { withFileTypes: true }).some((d) => d.isDirectory())

/** Makes the sample course where there is no course; returns the chapters made. */
export async function ensureDemo() {
  if (anyCourse()) return []
  const demo = readDemo()
  const made: string[] = []
  for (const c of demo.chapters) {
    const { chapter } = await createChapter(demo.course, c.name, c.files.map((f) => path.join(folder, f)))
    writeSettings(chapter, { ...readSettings(chapter), title: c.title })
    made.push(c.name)
  }
  saveText(path.join(courses, demo.course, "course.json"), JSON.stringify({ title: demo.title }, null, 2) + "\n")
  return made
}
