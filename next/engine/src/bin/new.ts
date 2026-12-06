// A new chapter in a course, from its files (PPTX, DOCX, PDF, Markdown, text):
//   .\next\tools\engine.ps1 new "<course>" "<chapter>" <file> [<file> ...] [keep] [--folder <name>]
// Makes …\pipeline\courses\<course>\<chapter>\ with chapter.json (its settings and title) and reads the source; the
// course keeps its title in course.json. "keep": keep a deck's slide boundaries (by default they are dissolved).
// "--folder": the chapter's folder name, when the title's own would not sort well (e.g. 01-demystifying-the-brain).
import { createChapter } from "../source.ts"

const args = process.argv.slice(2)
const at = args.indexOf("--folder")
const folder = at >= 0 ? args[at + 1] : undefined
const rest = at >= 0 ? [...args.slice(0, at), ...args.slice(at + 2)] : args
const keep = rest.at(-1) === "keep"
const [course, name, ...files] = keep ? rest.slice(0, -1) : rest
if (!course || !name || !files.length) {
  console.error('usage: new "<course>" "<chapter>" <file> [<file> ...] [keep] [--folder <name>]')
  process.exit(2)
}
const done = await createChapter(course, name, files, keep, folder)
console.log(`${done.chapter}\n  source: ${done.blocks} blocks, ${done.pictures} pictures`)
