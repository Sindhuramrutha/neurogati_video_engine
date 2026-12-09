import fs from "node:fs"
import path from "node:path"

export function repoRoot(from = import.meta.dirname): string {
  for (let dir = from; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "next", "app", "main.cjs"))) return dir
    if (path.dirname(dir) === dir) throw new Error(`no repository above ${from}`)
  }
}

export const repo = repoRoot()
const beside = path.dirname(repo)
export const pipeline = process.env.EXPLAINER_HOME ? path.resolve(process.env.EXPLAINER_HOME) : fs.existsSync(path.join(beside, "runtime-data", "app")) ? beside : path.join(repo, "data")
export const courses = path.join(pipeline, "courses")

export function chapterArg(position = 2): string {
  const arg = process.argv[position]
  const chapter = !arg ? undefined : fs.existsSync(path.join(courses, arg)) ? path.join(courses, arg) : path.resolve(arg)
  if (!chapter || !fs.existsSync(chapter)) {
    console.error(`usage: ${path.basename(process.argv[1] ?? "command", ".js")} <chapter folder, or <course>/<chapter>>`)
    process.exit(2)
  }
  return chapter
}

const read = (file: string): { title?: string; languages?: unknown } => {
  try {
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as { title?: string; languages?: unknown }) : {}
  } catch {
    return {}
  }
}
const words = (s: string) => s.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())

export const courseTitle = (course: string) => read(path.join(courses, course, "course.json")).title ?? words(course)

export function courseLanguages(course: string): string[] {
  const l = read(path.join(courses, course, "course.json")).languages
  return Array.isArray(l) && l.length && l.every((x) => typeof x === "string") ? (l as string[]) : ["en"]
}

export function chapterNames(chapter: string): { chapter: string; course: string } {
  const [course = "", name = path.basename(chapter)] = path.relative(courses, chapter).split(path.sep)
  return { chapter: read(path.join(chapter, "chapter.json")).title ?? words(name), course: courseTitle(course) }
}
