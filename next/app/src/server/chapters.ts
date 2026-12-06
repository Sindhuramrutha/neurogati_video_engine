// What the app shows of the chapters on disk: read straight from their folders (the folder is the truth).
// A chapter's id is its path under …\pipeline\: "courses/<course>/<chapter>".
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { scenes } from "../../../engine/src/chapter.ts"
import { sceneFolder } from "../../../engine/src/narration.ts"
import { chapterNames, courses, courseTitle, pipeline } from "../../../engine/src/places.ts"
import { readPlan } from "../../../engine/src/plan.ts"
import { readStops } from "../../../engine/src/stops.ts"
import { isPromo } from "../../../engine/src/promo.ts"
import { settleThumbnail } from "../../../engine/src/thumbnail.ts"
import { agentState, reopened } from "./director/terminal.ts"
import { makeOf } from "./inspect.ts"
import { readSpend } from "./media/common.ts"
import { previews, renderHistory, renderState, readNotes, wholeVideo } from "./video.ts"
import { voicingState } from "./voicing.ts"
import { voiced } from "../../../engine/src/voice.ts"

export type Stage = "content" | "concept" | "script" | "voice" | "built" | "reviewed"
const stages: [Stage, string][] = [
  ["content", "content.md"],
  ["concept", "concept.md"],
  ["script", "script.md"],
  ["voice", "cues.json"],
  ["built", "scene.html"],
  ["reviewed", "review.md"],
]

/** The chapter folder for an id, refused if it points anywhere but a chapter. */
export function chapterPath(id: string): string {
  const full = path.resolve(pipeline, id)
  const ok = full.startsWith(courses + path.sep) && path.relative(courses, full).split(path.sep).length === 2
  if (!ok || !fs.existsSync(full)) throw new Error(`no such chapter: ${id}`)
  return full
}

const idOf = (folder: string) => path.relative(pipeline, folder).replaceAll("\\", "/")
const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined)
/** A JSON file, or undefined when it is missing or half-written (an agent may be writing it this moment). */
const json = <T>(file: string): T | undefined => {
  const text = read(file)
  try {
    return text ? (JSON.parse(text) as T) : undefined
  } catch {
    return undefined
  }
}

/** The words of a scene, shown on their own tabs (the rest of its folder is its build: the Code tab). */
const words = new Set(["content.md", "concept.md", "script.md", "handoff.md", "review.md"])

/** A scene's build: its files (paths inside its folder) and each one's size, its composition first. A built scene's
 *  pictures that nothing in it names are tries (`unused`): 25 Nov, the owner saw failed cut-outs among the film's pictures. */
function sceneFiles(folder: string) {
  const out: { path: string; bytes: number; unused?: boolean }[] = []
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name)
      const rel = path.relative(folder, full).replaceAll("\\", "/")
      if (e.isDirectory()) walk(full)
      else if (!words.has(rel)) out.push({ path: rel, bytes: fs.statSync(full).size })
    }
  }
  walk(folder)
  if (out.some((f) => f.path === "scene.html")) {
    const rigs = path.join(folder, "..", "_rig")
    const texts = [...out.filter((f) => /\.(html|css|js|json)$/i.test(f.path)).map((f) => path.join(folder, f.path)), ...(fs.existsSync(rigs) ? fs.readdirSync(rigs).filter((f) => /\.js$/i.test(f)).map((f) => path.join(rigs, f)) : [])]
    const said = texts.map((f) => fs.readFileSync(f, "utf8")).join("\n")
    for (const f of out) if (/\.(png|jpe?g|webp|gif|svg)$/i.test(f.path) && !said.includes(path.posix.basename(f.path)) && !said.includes(path.posix.basename(f.path).replace(/\.\w+$/, ""))) f.unused = true
  }
  const first = ["scene.html", "scene.css", "scene.js", "backgrounds.json", "sounds.json", "backdrop.html", "cues.json"]
  const rank = (p: string) => (first.includes(p) ? first.indexOf(p) : first.length)
  return out.sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path, undefined, { numeric: true }))
}

function stageOf(chapter: string, n: number): Stage {
  let reached: Stage = "content"
  for (const [stage, file] of stages) if (fs.existsSync(path.join(sceneFolder(chapter, n), file))) reached = stage
  return reached
}

function videos(chapter: string): string[] {
  const dir = path.join(chapter, "renders")
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".mp4") && !f.endsWith(".part.mp4")).sort().reverse() : []
}

/** Where a chapter has got to, in one word. */
function overall(chapter: string): string {
  const all = scenes(chapter)
  if (videos(chapter).length) return "video"
  if (!fs.existsSync(path.join(chapter, "source", "content.md"))) return "new"
  if (!all.length) return "source"
  const least = all.map((n) => stages.findIndex(([s]) => s === stageOf(chapter, n))).reduce((a, b) => Math.min(a, b), 99)
  return stages[least]?.[0] ?? "source"
}

/** A course's folder for an id (its folder name), refused if it is not a course. */
export function coursePath(id: string): string {
  const full = path.resolve(courses, id)
  if (path.dirname(full) !== courses || !fs.existsSync(path.join(full, "course.json"))) throw new Error(`no such course: ${id}`)
  return full
}

/** Every course (a folder with course.json), the test-demo course first, with its chapters' count. */
export function listCourses() {
  if (!fs.existsSync(courses)) return []
  return fs
    .readdirSync(courses)
    .filter((d) => fs.existsSync(path.join(courses, d, "course.json")))
    .sort((a, b) => (a === "test-demo" ? -1 : b === "test-demo" ? 1 : a.localeCompare(b)))
    .map((id) => ({ id, title: courseTitle(id), chapters: fs.readdirSync(path.join(courses, id)).filter((c) => fs.existsSync(path.join(courses, id, c, "chapter.json")) && !isPromo(path.join(courses, id, c))).length }))
}

/** Every chapter of every course (a chapter is a folder with chapter.json), the test-demo course first. */
export function listChapters() {
  const folders: string[] = []
  const all = fs.existsSync(courses) ? fs.readdirSync(courses).sort((a, b) => (a === "test-demo" ? -1 : b === "test-demo" ? 1 : a.localeCompare(b))) : []
  for (const course of all) {
    if (!fs.statSync(path.join(courses, course)).isDirectory()) continue
    for (const chapter of fs.readdirSync(path.join(courses, course)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))
      if (fs.existsSync(path.join(courses, course, chapter, "chapter.json"))) folders.push(path.join(courses, course, chapter))
  }
  return folders.map((f) => {
    // one chapter with a damaged file (cut short by a crash) is shown as that, and the others as they are: the list
    // never fails as a whole for it (27 Nov)
    try {
      return row(f)
    } catch (e) {
      return { id: idOf(f), courseId: path.basename(path.dirname(f)), course: path.basename(path.dirname(f)), name: path.basename(f), kind: undefined, thumbnail: null, stage: "damaged", scenes: 0, built: 0, reopened: undefined, waiting: [] as string[], agent: {}, making: 0, voicing: false, minutes: 0, problem: (e as Error).message }
    }
  })
  function row(f: string) {
    const names = chapterNames(f)
    return {
      id: idOf(f),
      courseId: path.basename(path.dirname(f)),
      course: names.course,
      name: names.chapter,
      /** "promo": the course's promo (4 Dec), shown apart from its chapters */
      kind: isPromo(f) ? ("promo" as const) : undefined,
      thumbnail: thumbnailOf(f),
      stage: overall(f),
      scenes: scenes(f).length,
      waiting: Object.entries(readStops(f)).filter(([, s]) => s.state === "waiting").map(([k]) => k),
      agent: agentState(f),
      reopened: reopened(f),
      // how far the building is, beside the stage (the stage is the least-made scene's: 30 Nov, a chapter with a whole section
      // built still read "planned")
      built: scenes(f).filter((n) => ["built", "reviewed"].includes(stageOf(f, n))).length,
      making: Object.values(previews(f)).filter((p) => p.state === "making").length,
      voicing: !!voicingState(f)?.running,
      minutes: Math.round(scenes(f).reduce((t, n) => t + (json<{ duration: number }>(path.join(sceneFolder(f, n), "cues.json"))?.duration ?? 0), 0) / 6) / 10,
      problem: undefined as string | undefined,
    }
  }
}

/**
 * A scene's title: the planner's heading for it ("### Scene 03 — Heart or brain?"), else the first short line of its
 * content.
 */
function sceneTitle(plan: string | undefined, folder: string, n: number): string | undefined {
  const heading = plan && new RegExp(`^#+\\s*Scene\\s+0*${n}\\b\\s*[-—–:.]*\\s*(.+)$`, "im").exec(plan)?.[1]
  if (heading) return heading.replace(/[*_`]/g, "").trim()
  const lines = (read(path.join(folder, "content.md")) ?? "").split("\n").map((l) => l.replace(/^#+\s*/, "").trim())
  return lines.find((l) => l && !l.startsWith("[picture") && l.length < 90)
}

/** The owner's mark that the chapter's input is final (Files: "Input is final", 29 Nov), and whether the text is still
 *  the one they marked: an edit or a new extraction after the mark leaves it standing but no longer current. */
export function inputFinal(chapter: string): { at: string; current: boolean } | null {
  const mark = json<{ at: string; hash: string }>(path.join(chapter, "source", "final.json"))
  if (!mark?.at) return null
  return { at: mark.at, current: textHash(read(path.join(chapter, "source", "content.md")) ?? "") === mark.hash }
}
export const textHash = (text: string) => crypto.createHash("sha1").update(text.replace(/\r\n/g, "\n").trim()).digest("hex")

/** The chapter's thumbnail picture, if made: its file in the chapter and when it was made. */
export function thumbnailOf(chapter: string) {
  const f = settleThumbnail(chapter) // under the chapter's own name, wherever it is found (6 Dec)
  return f ? { file: f, at: fs.statSync(path.join(chapter, f)).mtime.toISOString() } : null
}

export function chapterDetail(id: string) {
  const chapter = chapterPath(id)
  const plan = read(path.join(chapter, "plan", "plan.md"))
  const planned = readPlan(chapter) // read once, not once per scene (the page asks every few seconds)
  return {
    id,
    names: chapterNames(chapter),
    courseId: path.basename(path.dirname(chapter)),
    folder: chapter,
    stage: overall(chapter),
    settings: json(path.join(chapter, "chapter.json")),
    source: {
      content: read(path.join(chapter, "source", "content.md")),
      /** the text as read, before the owner's edits (a chapter read before 21 Nov has none: its content is it) */
      original: read(path.join(chapter, "source", "original.md")),
      pictures: json<{ file: string; use: boolean; size?: string }[]>(path.join(chapter, "source", "pictures.json")) ?? [],
      final: inputFinal(chapter),
    },
    plan,
    taught: read(path.join(chapter, "plan", "taught.md")),
    scenes: scenes(chapter).map((n) => {
      const folder = sceneFolder(chapter, n)
      const mine = planned?.sections.flatMap((s) => s.scenes).find((x) => x.n === n)
      const cues = json<{ duration: number; cues: Record<string, number> }>(path.join(folder, "cues.json"))
      return {
        n,
        title: sceneTitle(plan, folder, n),
        stage: stageOf(chapter, n),
        direction: mine?.direction,
        content: read(path.join(folder, "content.md")),
        concept: read(path.join(folder, "concept.md")),
        script: read(path.join(folder, "script.md")),
        handoff: read(path.join(folder, "handoff.md")),
        review: read(path.join(folder, "review.md")),
        seconds: cues?.duration,
        cues: cues ? Object.keys(cues.cues).length : 0,
        files: sceneFiles(folder),
        made: madeOf(chapter, n, folder),
      }
    }),
    videos: videos(chapter),
    whole: wholeVideo(chapter, videos(chapter)[0]),
    sections: planned?.sections.map((s) => ({ n: s.n, title: s.title, purpose: s.purpose, scenes: s.scenes.map((x) => x.n) })) ?? [],
    learners: planned?.learners,
    stops: readStops(chapter),
    voicing: voicingState(chapter),
    /** spoken, and the script changed since */
    rewritten:
      readStops(chapter).scripts?.state === "approved"
        ? scenes(chapter).filter((n) => {
            const cues = path.join(sceneFolder(chapter, n), "cues.json")
            const script = path.join(sceneFolder(chapter, n), "script.md")
            return fs.existsSync(cues) && fs.existsSync(script) && fs.statSync(cues).mtimeMs <= fs.statSync(script).mtimeMs
          })
        : [],
    /** spoken once, but in another voice than the course's now (its scripts approved): to be spoken again */
    respeak:
      readStops(chapter).scripts?.state === "approved"
        ? scenes(chapter).filter((n) => fs.existsSync(path.join(sceneFolder(chapter, n), "cues.json")) && fs.existsSync(path.join(sceneFolder(chapter, n), "script.md")) && !voiced(chapter, n))
        : [],
    render: renderState(chapter),
    /** every full video, newest first (Video page: all renders) */
    renders: renderHistory(chapter),
    /** the voiced length, for the sizes a video would be (Video page) */
    minutes: Math.round(scenes(chapter).reduce((t, n) => t + (json<{ duration: number }>(path.join(sceneFolder(chapter, n), "cues.json"))?.duration ?? 0), 0) / 6) / 10,
    previews: previews(chapter),
    notes: readNotes(chapter),
    handover: fs.existsSync(path.join(chapter, "handover")) ? fs.readdirSync(path.join(chapter, "handover")) : [],
    /** the chapter's thumbnail (4 Dec), when its Director has made one (Video page) */
    thumbnail: thumbnailOf(chapter),
    activity: activity(chapter),
    spent: readSpend(chapter).reduce((t, s) => t + s.dollars, 0),
    deepseek: deepseekSpent(chapter),
    agent: agentState(chapter),
    reopened: reopened(chapter),
  }
}

/** What a built scene is made of (its lines of code, its movements, its pictures), for the owner's page: a section made
 *  thinner than the ones before it shows there at a glance, without anyone being ordered about (28 Nov). Measured again
 *  only when the scene's files change. */
const madeKept = new Map<string, { mark: number; made: { lines: number; movements: number; pictures: number } }>()
function madeOf(chapter: string, n: number, folder: string) {
  const html = path.join(folder, "scene.html")
  if (!fs.existsSync(html)) return undefined
  const mark = ["scene.html", "scene.js", "scene.css", "backgrounds.json"].reduce((t, f) => t + (fs.existsSync(path.join(folder, f)) ? fs.statSync(path.join(folder, f)).mtimeMs : 0), 0)
  const kept = madeKept.get(folder)
  if (kept?.mark === mark) return kept.made
  const m = makeOf(chapter, n)
  const made = { lines: m.lines, movements: m.movements, pictures: m.pictures }
  madeKept.set(folder, { mark, made })
  return made
}

/** What DeepSeek Harness charged for this chapter (its chat writes each charge down). */
function deepseekSpent(chapter: string) {
  const file = path.join(chapter, ".director", "dsh-cost.jsonl")
  if (!fs.existsSync(file)) return 0
  let total = 0
  for (const l of fs.readFileSync(file, "utf8").split("\n")) {
    try {
      const r = JSON.parse(l) as { charged?: number; cost?: number }
      total += r.charged ?? r.cost ?? 0
    } catch {
      /* a partial line */
    }
  }
  return Math.round(total * 100) / 100
}

/** The Director's latest tool calls (the app's MCP log), newest first. */
function activity(chapter: string) {
  const file = path.join(chapter, ".director", "activity.jsonl")
  if (!fs.existsSync(file)) return []
  // only the log's end is read (it grows with every call), and a line cut short by a crash is skipped, never fatal
  const size = fs.statSync(file).size
  const fd = fs.openSync(file, "r")
  const tail = Buffer.alloc(Math.min(size, 64 * 1024))
  fs.readSync(fd, tail, 0, tail.length, size - tail.length)
  fs.closeSync(fd)
  const out: { time: string; tool: string; ok: boolean; args?: Record<string, unknown>; error?: string }[] = []
  for (const l of tail.toString("utf8").trim().split("\n").slice(-25).reverse()) {
    try {
      out.push(JSON.parse(l))
    } catch {
      /* a partial line */
    }
  }
  return out
}
