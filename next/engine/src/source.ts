import fs from "node:fs"
import path from "node:path"
import { prepareDirector } from "./director.ts"
import { courseLanguages, courses, courseTitle } from "./places.ts"
import { languageNamed } from "./languages.ts"
import { courseIndexFile, PROMO } from "./promo.ts"
import { indicPdfNote, isMedia, readMedia } from "./inputs.ts"
import { AssetSink, extractDocument, type Block } from "./reader/extraction.js"
import { readJson, saveText } from "./safe.ts"

export interface ChapterSettings {
  title?: string
  inputs: string[]
  slides?: "dissolve" | "keep"
  slideRange?: [number, number]
  kind?: "promo" | "story"
  narration?: { recording: string }
  language?: string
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
  const order = [...settings.inputs].sort((a, b) => Number(isPicture(a)) - Number(isPicture(b)))
  for (const input of order) {
    const file = path.join(chapter, input)
    if (isMedia(input)) {
      const media = await readMedia(chapter, input, pictures)
      if (lines.length) lines.push("---", "")
      lines.push(...media.lines)
      for (const name of media.stills) {
        const size = pixels(path.join(source, name))
        list.push({ file: name, use: earlier.get(name) ?? true, from: path.basename(input), ...(size ? { size } : {}) })
        if (earlier.get(name) ?? true) lines.push(`[picture: ${name}${size ? ` -- ${size}` : ""}]`, "")
      }
      continue
    }
    const doc = await extractDocument(file, new AssetSink(pictures, source))
    let blocks: Block[] = doc.blocks
    if (path.extname(input).toLowerCase() === ".pdf") {
      const note = indicPdfNote(input, blocks.map((b) => b.text ?? "").join(" "))
      if (note) lines.push(note, "")
    }
    if (settings.slideRange && path.extname(input).toLowerCase() === ".pptx") {
      const [first, last] = settings.slideRange
      blocks = blocks.filter((b) => b.slide_number >= first && b.slide_number <= last)
    }
    let slide = 0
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
  fs.writeFileSync(path.join(source, "original.md"), lines.join("\n"))
  fs.writeFileSync(path.join(source, "content.md"), lines.join("\n"))
  saveText(choicesFile, JSON.stringify(list, null, 2) + "\n")
  return { blocks: lines.filter(Boolean).length, pictures: list.length, used: list.filter((p) => p.use).length }
}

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

export function createCourse(title: string, languages: string[] = []) {
  if (!title.trim()) throw new Error("a course needs a name")
  const id = slug(title) || `course-${fs.existsSync(courses) ? fs.readdirSync(courses).filter((d) => d.startsWith("course-")).length + 1 : 1}`
  const folder = path.join(courses, id)
  if (fs.existsSync(path.join(folder, "course.json"))) throw new Error(`there is a course with that name already`)
  const langs = checkLanguages(languages)
  fs.mkdirSync(folder, { recursive: true })
  saveText(path.join(folder, "course.json"), JSON.stringify({ title: title.trim(), ...(langs.length ? { languages: langs } : {}) }, null, 2) + "\n")
  return id
}

function checkLanguages(codes: string[]): string[] {
  const out: string[] = []
  for (const c of codes) {
    if (!languageNamed(c)) throw new Error(`no such language: ${c}`)
    if (!out.includes(c)) out.push(c)
  }
  return out
}

export function setCourseLanguages(course: string, codes: string[]) {
  const folder = path.join(courses, course)
  const file = path.join(folder, "course.json")
  if (!fs.existsSync(file)) throw new Error(`no such course: ${course}`)
  const langs = checkLanguages(codes)
  if (!langs.length) throw new Error("a course has at least one language")
  const record = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>
  const chapters = fs.readdirSync(folder).map((d) => path.join(folder, d)).filter((d) => fs.existsSync(path.join(d, "chapter.json")))
  const named = Array.isArray(record.languages) && record.languages.length > 0
  const before = courseLanguages(course)[0]!
  const own = (d: string) => readSettings(d).language
  const unmarked = chapters.filter((d) => !own(d))
  const used = new Set([...chapters.map(own).filter((l): l is string => !!l), ...(named && unmarked.length ? [before] : [])])
  const lost = [...used].filter((c) => !langs.includes(c))
  if (lost.length) throw new Error(`chapters are made in ${lost.map((c) => languageNamed(c)?.name ?? c).join(", ")}: that language stays while they do`)
  if (named && langs[0] !== before) for (const d of unmarked) writeSettings(d, { ...readSettings(d), language: before })
  saveText(file, JSON.stringify({ ...record, languages: langs }, null, 2) + "\n")
  return { languages: langs }
}

export function chapterLanguage(chapter: string): string {
  let own: string | undefined
  try {
    own = readSettings(chapter).language
  } catch {
    own = undefined
  }
  return own ?? courseLanguages(path.basename(path.dirname(chapter)))[0]!
}

export async function createChapter(course: string, name: string, files: readonly string[], keep = false, folder?: string, language?: string, courseId?: string) {
  if (!(courseId || slug(course)) || !name.trim()) throw new Error("a chapter needs a course name and a chapter name")
  if (!files.length) throw new Error("a chapter needs at least one file")
  for (const f of files) if (!fs.existsSync(f)) throw new Error(`no such file: ${f}`)
  const courseFolder = path.join(courses, courseId ?? slug(course))
  if (language && fs.existsSync(path.join(courseFolder, "course.json")) && !courseLanguages(path.basename(courseFolder)).includes(language)) throw new Error(`${languageNamed(language)?.name ?? language} is not one of the course's languages`)
  const own = folder ? slug(folder) : slug(name) || `chapter-${fs.existsSync(courseFolder) ? fs.readdirSync(courseFolder).filter((d) => /^chapter-\d+$/.test(d)).length + 1 : 1}`
  const chapter = path.join(courseFolder, own)
  if (fs.existsSync(path.join(chapter, "chapter.json"))) throw new Error(`that chapter exists already: ${chapter}`)
  fs.mkdirSync(chapter, { recursive: true })
  if (!fs.existsSync(path.join(courseFolder, "course.json"))) saveText(path.join(courseFolder, "course.json"), JSON.stringify({ title: course.trim() }, null, 2) + "\n")
  writeSettings(chapter, { title: name.trim(), inputs: takeInputs(chapter, files), slides: keep ? "keep" : "dissolve", ...(language ? { language } : {}) })
  const done = await makeSource(chapter)
  prepareDirector(chapter)
  return { chapter, ...done }
}

export async function createStory(course: string, name: string, files: readonly string[], language?: string) {
  if (!slug(name) && !name.trim()) throw new Error("a story needs a name")
  for (const f of files) if (!fs.existsSync(f)) throw new Error(`no such file: ${f}`)
  const courseFolder = path.join(courses, course)
  if (!fs.existsSync(path.join(courseFolder, "course.json"))) throw new Error(`no such course: ${course}`)
  if (language && !courseLanguages(course).includes(language)) throw new Error(`${languageNamed(language)?.name ?? language} is not one of the course's languages`)
  const base = slug(name) ? `story-${slug(name)}` : `story-${fs.readdirSync(courseFolder).filter((d) => d.startsWith("story-")).length + 1}`
  const chapter = path.join(courseFolder, base)
  if (fs.existsSync(path.join(chapter, "chapter.json"))) throw new Error(`that story exists already: ${chapter}`)
  fs.mkdirSync(chapter, { recursive: true })
  const index = files.length ? undefined : courseIndexFile(course)
  try {
    writeSettings(chapter, { title: name.trim(), inputs: takeInputs(chapter, index ? [index] : files), slides: "dissolve", kind: "story", ...(language ? { language } : {}) })
    await makeSource(chapter)
  } finally {
    if (index) fs.rmSync(path.dirname(index), { recursive: true, force: true })
  }
  prepareDirector(chapter)
  return { chapter }
}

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
