// Where things live. Everything of the app's own is inside the repository's folder:
//   .rt/                          its programs, caches and logs
//   data/                         the owner's work: courses/<course>/<chapter>/ and runtime-data/ (keys), never in git
// A machine where the work already lies beside the repository (the first one) keeps it there; EXPLAINER_HOME puts it
// anywhere.
import fs from "node:fs"
import path from "node:path"

/** The repository's root: the folder above that holds the app's own entry, next/app/main.cjs (works from the sources
 *  and the build). It was found by the old harness's OmniRoute settings, which the app no longer needs. */
export function repoRoot(from = import.meta.dirname): string {
  for (let dir = from; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "next", "app", "main.cjs"))) return dir
    if (path.dirname(dir) === dir) throw new Error(`no repository above ${from}`)
  }
}

export const repo = repoRoot()
const beside = path.dirname(repo)
/** The folder that holds the owner's work. */
export const pipeline = process.env.EXPLAINER_HOME ? path.resolve(process.env.EXPLAINER_HOME) : fs.existsSync(path.join(beside, "runtime-data", "app")) ? beside : path.join(repo, "data")
export const courses = path.join(pipeline, "courses")

/** A chapter folder from the command line: a path, or "<course>/<chapter>" under courses\. Checked to exist. */
export function chapterArg(position = 2): string {
  const arg = process.argv[position]
  const chapter = !arg ? undefined : fs.existsSync(path.join(courses, arg)) ? path.join(courses, arg) : path.resolve(arg)
  if (!chapter || !fs.existsSync(chapter)) {
    console.error(`usage: ${path.basename(process.argv[1] ?? "command", ".js")} <chapter folder, or <course>/<chapter>>`)
    process.exit(2)
  }
  return chapter
}

/** A course's or chapter's record; one that cannot be read gives its folder's name (one broken file hid every chapter). */
const read = (file: string): { title?: string } => {
  try {
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as { title?: string }) : {}
  } catch {
    return {}
  }
}
const words = (s: string) => s.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())

/** A course's title (course.json), as the owner named it. */
export const courseTitle = (course: string) => read(path.join(courses, course, "course.json")).title ?? words(course)

/** A chapter's own title and its course's, as the owner named them (chapter.json, course.json). */
export function chapterNames(chapter: string): { chapter: string; course: string } {
  const [course = "", name = path.basename(chapter)] = path.relative(courses, chapter).split(path.sep)
  return { chapter: read(path.join(chapter, "chapter.json")).title ?? words(name), course: courseTitle(course) }
}
