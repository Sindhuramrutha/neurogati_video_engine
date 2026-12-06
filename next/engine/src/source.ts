// A chapter's source (code, no model; plan item 25): its input files -> source/content.md and source/pictures/.
// The files are read by the engine's reader (src/reader/: PPTX, DOCX, PDF, Markdown, text; headings, paragraphs, lists,
// tables, pictures).
//
// The chapter's settings, <chapter>/chapter.json:
//   inputs            the files, relative to the chapter (kept in source/inputs/)
//   slides            "dissolve" (default: the content flows as one text) or "keep" ("## Slide 3" between slides)
//   title             the chapter's title, as the owner named it
//   slideRange        [first, last]: only those slides of a deck
// The pictures, source/pictures.json: every picture with "use": true; set false to leave one out, then run `source`
// again -- the choices are kept.
import fs from "node:fs"
import path from "node:path"
import { prepareDirector } from "./director.ts"
import { courses, courseTitle } from "./places.ts"
import { courseIndexFile, PROMO } from "./promo.ts"
import { AssetSink, extractDocument, type Block } from "./reader/extraction.js"
import { readJson, saveText } from "./safe.ts"

export interface ChapterSettings {
  /** The chapter's title, as the owner named it. */
  title?: string
  inputs: string[]
  slides?: "dissolve" | "keep"
  slideRange?: [number, number]
  /** "promo": the course's promo, made by a course Director (4 Dec), not a chapter. */
  kind?: "promo"
}

interface Picture {
  file: string
  use: boolean
  from: string
  size?: string
}

export function readSettings(chapter: string): ChapterSettings {
  const file = path.join(chapter, "chapter.json")
  if (!fs.existsSync(file)) throw new Error(`${chapter} has no chapter.json`)
  return readJson<ChapterSettings>(file)
}

export function writeSettings(chapter: string, settings: ChapterSettings) {
  saveText(path.join(chapter, "chapter.json"), JSON.stringify(settings, null, 2) + "\n")
}

const isPicture = (file: string) => /\.(png|jpe?g|gif|webp|svg)$/i.test(file)

/** A picture's size in pixels, from its header (PNG, JPEG, GIF). */
function pixels(file: string): string | undefined {
  const b = fs.readFileSync(file)
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return `${b.readUInt32BE(16)} x ${b.readUInt32BE(20)} px`
  if (b.toString("ascii", 0, 3) === "GIF") return `${b.readUInt16LE(6)} x ${b.readUInt16LE(8)} px`
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return undefined
      const marker = b[i + 1]!
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return `${b.readUInt16BE(i + 7)} x ${b.readUInt16BE(i + 5)} px`
      i += 2 + b.readUInt16BE(i + 2)
    }
  }
  return undefined
}

export async function makeSource(chapter: string) {
  const settings = readSettings(chapter)
  const source = path.join(chapter, "source")
  const pictures = path.join(source, "pictures")
  const choicesFile = path.join(source, "pictures.json")
  const earlier = new Map<string, boolean>(
    fs.existsSync(choicesFile) ? readJson<Picture[]>(choicesFile).map((p) => [p.file, p.use]) : [],
  )
  fs.rmSync(pictures, { recursive: true, force: true })
  fs.mkdirSync(pictures, { recursive: true })

  const lines: string[] = []
  const list: Picture[] = []
  // pictures given beside a Markdown file are read with it; one that no file shows comes at the end
  const order = [...settings.inputs].sort((a, b) => Number(isPicture(a)) - Number(isPicture(b)))
  for (const input of order) {
    const file = path.join(chapter, input)
    const doc = await extractDocument(file, new AssetSink(pictures, source))
    let blocks: Block[] = doc.blocks
    // a range of slides is a deck's: a document has no slides, and the range emptied its whole text (27 Nov)
    if (settings.slideRange && path.extname(input).toLowerCase() === ".pptx") {
      const [first, last] = settings.slideRange
      blocks = blocks.filter((b) => b.slide_number >= first && b.slide_number <= last)
    }
    let slide = 0
    // the owner's dividers (27 Nov), so the text shows where a slide or a part ends: two rules between the slides of a
    // deck; in a Word document four before a top heading, three before the next level, one before every lower one,
    // counted from the highest level the document uses (a document whose top headings are H2 gives H2 the four)
    const kind = path.extname(input).toLowerCase()
    const top = Math.min(...blocks.filter((b) => b.kind === "heading").map((b) => b.level || 1))
    const rules = (n: number) => { if (lines.length) for (let i = 0; i < n; i++) lines.push("---", "") }
    for (const b of blocks) {
      if (kind === ".pptx" && b.slide_number && b.slide_number !== slide) {
        if (slide) rules(2)
      }
      if (kind === ".docx" && b.kind === "heading") {
        const rank = (b.level || 1) - top
        rules(rank <= 0 ? 4 : rank === 1 ? 3 : 1)
      }
      if (settings.slides === "keep" && b.slide_number && b.slide_number !== slide) {
        slide = b.slide_number
        lines.push(`## Slide ${slide}`, "")
      }
      if (kind === ".pptx" && b.slide_number) slide = b.slide_number
      if (b.kind === "heading") lines.push(`${"#".repeat(Math.min(6, Math.max(1, b.level) + (settings.slides === "keep" ? 1 : 0)))} ${b.text}`, "")
      else if (b.kind === "list_item") lines.push(`- ${b.text}`, "")
      else if (b.kind === "figure" && b.asset_path) {
        const name = b.asset_path.replaceAll("\\", "/")
        if (isPicture(input) && list.some((p) => p.file === name)) continue
        if (!list.some((p) => p.file === name)) {
          const size = pixels(path.join(source, name))
          list.push({ file: name, use: earlier.get(name) ?? true, from: path.basename(input), ...(size ? { size } : {}) })
        }
        if (earlier.get(name) ?? true) lines.push(`[picture: ${name}${pixels(path.join(source, name)) ? ` -- ${pixels(path.join(source, name))}` : ""}]`, "")
      } else if (b.text) lines.push(b.text, "")
    }
  }
  // the text as read is kept apart (original.md); content.md is what the Director teaches, and the owner may edit it
  fs.writeFileSync(path.join(source, "original.md"), lines.join("\n"))
  fs.writeFileSync(path.join(source, "content.md"), lines.join("\n"))
  saveText(choicesFile, JSON.stringify(list, null, 2) + "\n")
  return { blocks: lines.filter(Boolean).length, pictures: list.length, used: list.filter((p) => p.use).length }
}

/** Copies input files into a chapter's source/inputs/ and returns their paths relative to the chapter. */
export function takeInputs(chapter: string, files: readonly string[]): string[] {
  const inputs = path.join(chapter, "source", "inputs")
  fs.mkdirSync(inputs, { recursive: true })
  return files.map((f) => {
    const target = path.join(inputs, path.basename(f))
    if (path.resolve(f) !== path.resolve(target)) fs.copyFileSync(f, target)
    return path.relative(chapter, target).replaceAll("\\", "/")
  })
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)

/** A new course, with no chapters yet: its folder and course.json (its title). Returns its id (folder name). */
export function createCourse(title: string) {
  if (!slug(title)) throw new Error("a course needs a name")
  const folder = path.join(courses, slug(title))
  if (fs.existsSync(path.join(folder, "course.json"))) throw new Error(`there is a course with that name already`)
  fs.mkdirSync(folder, { recursive: true })
  saveText(path.join(folder, "course.json"), JSON.stringify({ title: title.trim() }, null, 2) + "\n")
  return slug(title)
}

/**
 * A new chapter in a course (…\pipeline\courses\<course>\<chapter>\), from its files: its
 * settings (chapter.json, with its title), its source read. The course gets course.json (its title) when it is new.
 * `keep`: keep a deck's slide boundaries (by default they are dissolved). `folder`: the chapter's folder name, when
 * the title's own would not sort well (e.g. "01-demystifying-the-brain").
 */
export async function createChapter(course: string, name: string, files: readonly string[], keep = false, folder?: string) {
  if (!slug(course) || !slug(name)) throw new Error("a chapter needs a course name and a chapter name")
  if (!files.length) throw new Error("a chapter needs at least one file")
  for (const f of files) if (!fs.existsSync(f)) throw new Error(`no such file: ${f}`)
  const courseFolder = path.join(courses, slug(course))
  const chapter = path.join(courseFolder, folder ? slug(folder) : slug(name))
  if (fs.existsSync(path.join(chapter, "chapter.json"))) throw new Error(`that chapter exists already: ${chapter}`)
  fs.mkdirSync(chapter, { recursive: true })
  if (!fs.existsSync(path.join(courseFolder, "course.json"))) saveText(path.join(courseFolder, "course.json"), JSON.stringify({ title: course.trim() }, null, 2) + "\n")
  // no git repository (21 Nov): it was for the old harness's undo snapshots; nothing ever committed to it, and Claude
  // Code split its screen to show "files changed" for it
  writeSettings(chapter, { title: name.trim(), inputs: takeInputs(chapter, files), slides: keep ? "keep" : "dissolve" })
  const done = await makeSource(chapter)
  prepareDirector(chapter) // its Director's brief and tools, ready for any agent
  return { chapter, ...done }
}

/** The course's promo folder (4 Dec), made once: its source is the course's chapters as they stand (COURSE.md is written
 *  again each time its Director is prepared). The same as a chapter in everything else. */
export async function createPromo(course: string) {
  const chapter = path.join(courses, course, PROMO)
  if (fs.existsSync(path.join(chapter, "chapter.json"))) return { chapter, existed: true }
  const index = courseIndexFile(course)
  try {
    fs.mkdirSync(chapter, { recursive: true })
    const title = `${courseTitle(course)}: promo`
    writeSettings(chapter, { title, inputs: takeInputs(chapter, [index]), slides: "dissolve", kind: "promo" })
    await makeSource(chapter)
  } finally {
    fs.rmSync(path.dirname(index), { recursive: true, force: true })
  }
  prepareDirector(chapter)
  return { chapter, existed: false }
}
