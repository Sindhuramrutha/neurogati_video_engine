// The video (plan item 27): the render, run by the app in the background (through the HyperFrames gate, as many
// workers as the graphics memory holds); the hand-over made from it (subtitles, chapter marks, transcript, credits);
// and the owner's notes at moments of the video, which the Director carries out.
//   renders/<chapter>-<stamp>.mp4        every render, kept
//   handover/                            subtitles.srt, subtitles.vtt, chapters.txt, transcript.md, credits.md
//   notes.json                           the owner's notes: [{ id, at, scene, sceneAt, text, state, reply? }]
import { setChecked } from "./checked.ts"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { readIdentity } from "../../../engine/src/identity.ts"
import { engineOf } from "../../../engine/src/voices.ts"
import { readNarration, sceneFolder } from "../../../engine/src/narration.ts"
import { chapterNames, repo } from "../../../engine/src/places.ts"
import { readPlan } from "../../../engine/src/plan.ts"
import { closing } from "../../../engine/src/processes.ts"
import { timeline, writeRoot } from "../../../engine/src/root.ts"
import { pictureSources } from "./media/sources.ts"
import { readSounds } from "../../../engine/src/sounds.ts"
import { CANCELLED, cancelFilm, continueFilm, filmDrawing, makeVideo, pauseFilm, tidyPieces } from "./pieces.ts"
import { execFile } from "node:child_process"
import os from "node:os"
import { filmLimits, setFilmLimits } from "../../../engine/src/render.ts"
import { mediaSeconds } from "../../../engine/src/voice.ts"
import { tellDirector } from "./director/terminal.ts"
import { changedSince, moveVideo, readRecord, removeVideo, scenesIn } from "./made.ts"
import { saveText } from "../../../engine/src/safe.ts"

/** The film's sizes (30 Nov, the owner: "7 GB for a 1 hr video ... options to choose the quality and estimated sizes").
 *  Measured on Demystifying-the-Brain chapter 1: GB per hour of video, and the side-by-side frames looked the same. The
 *  scenes are drawn whole every time; the size is made when they are joined, so changing it never draws a scene again. */
export const SIZES = {
  master: { label: "Master", about: "as drawn, for editing or archiving", gbPerHour: 7.8, encode: undefined },
  high: { label: "High", about: "1080p, sharp: for YouTube or a course site", gbPerHour: 1.3, encode: ["-preset", "medium", "-crf", "20"] },
  standard: { label: "Standard", about: "1080p, looks the same when watched", gbPerHour: 0.65, encode: ["-preset", "medium", "-crf", "23"] },
  small: { label: "Small", about: "720p, to send or watch on a phone", gbPerHour: 0.33, encode: ["-preset", "medium", "-crf", "23", "-vf", "scale=1280:720:flags=lanczos"] },
} as const
export type Size = keyof typeof SIZES
const sizeOf = (s: unknown): Size => (typeof s === "string" && s in SIZES ? (s as Size) : "standard")

interface Rendering {
  running: boolean
  quality: "draft" | "delivery"
  size?: Size
  /** after the scenes: the sound being made, then the film joined */
  step?: "sound" | "joining"
  /** after the scenes: the film being joined and made its size, seconds done of how many */
  joined?: number
  joinOf?: number
  /** the sound track's own percent, as its renderer says it (6 Dec) */
  soundPct?: number
  /** when the step it is on began */
  stepSince?: string
  started: string
  ended?: string
  file?: string
  error?: string
  /** Scenes drawn, of how many. */
  done?: number
  of?: number
}
const now = new Map<string, Rendering>()
const stateFile = (chapter: string) => path.join(chapter, ".director", "render.json")

export function renderState(chapter: string): Rendering | undefined {
  const live = now.get(chapter)
  if (live) return live
  if (!fs.existsSync(stateFile(chapter))) return undefined
  const saved = JSON.parse(fs.readFileSync(stateFile(chapter), "utf8")) as Rendering
  // still "running" on disk with no render in this app: the app closed during it (21 Nov: it was then reported as a
  // finished video, to the owner and to the Director)
  if (saved.running && !saved.ended) return { ...saved, running: false, error: "the app closed during this render: render again" }
  return { ...saved, running: false }
}

/** What an app closed mid-job left in a chapter: a preview's half-made video and its root. Run when the app starts. */
export function tidyChapter(chapter: string) {
  for (const dir of [path.join(chapter, "previews"), path.join(chapter, "renders"), path.join(chapter, ".director", "checks")])
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (/\.part\.(mp4|made\.json)$|\.before\.(mp4|made\.json)$/.test(f)) fs.rmSync(path.join(dir, f), { force: true })
  tidyPieces(chapter)
  for (const f of fs.readdirSync(chapter)) if (/^preview-.+\.html$/.test(f)) fs.rmSync(path.join(chapter, f), { force: true })
  // the empty git repository every chapter was made with (for the old harness): nothing ever committed to it, and
  // Claude Code split its screen to list its "files changed". Removed only when it holds no commit at all.
  const git = path.join(chapter, ".git")
  const heads = path.join(git, "refs", "heads")
  const committed = fs.existsSync(path.join(git, "packed-refs")) || (fs.existsSync(heads) && fs.readdirSync(heads, { recursive: true }).length > 0)
  if (fs.existsSync(git) && fs.statSync(git).isDirectory() && !committed) fs.rmSync(git, { recursive: true, force: true })
}
const save = (chapter: string, r: Rendering) => {
  fs.mkdirSync(path.dirname(stateFile(chapter)), { recursive: true })
  saveText(stateFile(chapter), JSON.stringify(r, null, 2) + "\n")
}

/** Starts the render in the background; returns at once. */
export function startRender(chapter: string, quality: "draft" | "delivery", asked?: string) {
  const size = sizeOf(asked)
  if (now.get(chapter)?.running) throw new Error("a render of this chapter is already running")
  continueFilm(chapter) // a new render starts unpaused
  const root = writeRoot(chapter)
  if (!root.scenes) throw new Error("no scene has a voice yet")
  fs.mkdirSync(path.join(chapter, "renders"), { recursive: true })
  fs.writeFileSync(path.join(chapter, "renders", ".gitignore"), "*\n") // videos stay out of the chapter's history
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")
  const file = path.join(chapter, "renders", `${path.basename(chapter)}-${stamp}${quality === "draft" ? "-draft" : `-${size}`}.mp4`)
  const r: Rendering = { running: true, quality, ...(quality === "draft" ? {} : { size }), started: new Date().toISOString(), file: path.relative(chapter, file).replaceAll("\\", "/") }
  now.set(chapter, r)
  save(chapter, r)
  // the older video stays, and is shown, until this one is whole; its scenes are drawn several at once and kept, so a render
  // that was cut off, or a scene changed after it, costs only the scenes not drawn yet
  const temp = file.replace(/\.mp4$/, ".part.mp4")
  const progress = (done: number, of: number) => ((r.done = done), (r.of = of))
  const joining = (done: number, of: number) => ((r.joined = Math.round(done)), (r.joinOf = Math.round(of)))
  const encode = quality === "draft" ? undefined : SIZES[size].encode
  // each step's time is kept, so the next film can say how long its sound and joining will take (6 Dec)
  const film = timeline(chapter).reduce((t, x) => t + x.length, 0)
  const took: { sound?: number; joining?: number } = {}
  const step = (s: "sound" | "joining") => {
    if (r.step && r.stepSince) took[r.step] = (Date.now() - Date.parse(r.stepSince)) / 1000
    r.step = s
    r.stepSince = new Date().toISOString()
  }
  const soundProgress = (pct: number) => (r.soundPct = pct)
  void makeVideo(chapter, { out: temp, film: true, quality, fps: 30, progress, joining, step, soundProgress, ...(encode ? { encode: [...encode] } : {}) })
    .then(() => {
      if (r.step && r.stepSince) took[r.step] = (Date.now() - Date.parse(r.stepSince)) / 1000
      if (film > 0) keepSpeeds({ ...(took.sound ? { sound: took.sound / film } : {}), ...(took.joining && encode ? { joining: took.joining / film } : {}) })
    })
    .then(() => moveVideo(temp, file))
    .then(() => handover(chapter))
    .catch((e: Error) => {
      if (e.message !== CANCELLED) r.error = e.message
      removeVideo(temp)
    })
    .finally(() => {
      if (closing()) return
      continueFilm(chapter) // a pause ends with its render
      r.running = false
      r.ended = new Date().toISOString()
      save(chapter, r)
      now.delete(chapter)
    })
  return r
}

/* ---- the render, in the open (30 Nov, the owner: "what is actually rendering, how much it is consuming, what is left and
   how much memory ... control of how much more it can consume ... pause it or continue it"; and every render kept and
   listed: "a proper management system ... where I can see old ones also") ------------------------------------------- */

let cpuWas = os.cpus()
let reading: { at: number; m: Machine } | undefined
interface Machine {
  /** the whole processor, percent */
  cpu: number
  freeGb: number
  totalGb: number
  /** what the drawing browsers and ffmpeg hold now */
  renderGb?: number
}
const gb = (b: number) => Math.round((b / 2 ** 30) * 10) / 10
async function machineNow(): Promise<Machine> {
  if (reading && Date.now() - reading.at < 4000) return reading.m
  const cpus = os.cpus()
  let busy = 0, all = 0
  cpus.forEach((c, i) => {
    const was = cpuWas[i]?.times
    if (!was) return
    const t = c.times
    const total = t.user + t.nice + t.sys + t.idle + t.irq - (was.user + was.nice + was.sys + was.idle + was.irq)
    busy += total - (t.idle - was.idle)
    all += total
  })
  cpuWas = cpus
  const renderGb = await new Promise<number | undefined>((resolve) =>
    execFile(
      "powershell.exe",
      ["-NoProfile", "-Command", "(Get-Process chrome-headless-shell,ffmpeg -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum"],
      { windowsHide: true, timeout: 8000 },
      (e, out) => resolve(e ? undefined : gb(Number(String(out).trim()) || 0)),
    ),
  )
  const m: Machine = { cpu: all ? Math.round((100 * busy) / all) : 0, freeGb: gb(os.freemem()), totalGb: gb(os.totalmem()), ...(renderGb !== undefined ? { renderGb } : {}) }
  reading = { at: Date.now(), m }
  return m
}

/* how long the sound and the joining took per second of film, on this machine (6 Dec, the owner: "after all the scenes
   are processed it takes a lot of time ... and it shows it is completed"): each step is told with its own time left */
const speedsFile = () => path.join(repo, ".rt", "render-speeds.json")
function readSpeeds(): { sound?: number; joining?: number } {
  try {
    return JSON.parse(fs.readFileSync(speedsFile(), "utf8"))
  } catch {
    return {}
  }
}
function keepSpeeds(now: { sound?: number; joining?: number }) {
  const was = readSpeeds()
  // the last film counts most, the ones before still a little
  const mix = (a?: number, b?: number) => (b === undefined ? a : a === undefined ? b : a * 0.3 + b * 0.7)
  try {
    fs.writeFileSync(speedsFile(), JSON.stringify({ sound: mix(was.sound, now.sound), joining: mix(was.joining, now.joining) }))
  } catch {
    /* only an estimate */
  }
}
const minutes = (s: number) => Math.max(1, Math.round(s / 60))

/** The render as it is now: the scenes being drawn, what is left and about how long, the machine, the owner's limits. */
export async function renderStatus(chapter: string) {
  const r = renderState(chapter)
  const f = filmDrawing(chapter)
  const limits = filmLimits()
  const left = r?.running && r.of ? r.of - (r.done ?? 0) : 0
  const lanes = Math.max(1, f.drawing.length || limits.browsers)
  return {
    running: !!r?.running,
    quality: r?.quality,
    size: r?.size,
    step: r?.running ? r.step : undefined,
    joined: r?.running ? r.joined : undefined,
    joinOf: r?.running ? r.joinOf : undefined,
    soundPct: r?.running ? r.soundPct : undefined,
    /** each step after the drawing, with its time left: from its own progress when it runs, else from the last films */
    after: r?.running ? afterSteps(chapter, r) : undefined,
    started: r?.started,
    done: r?.done ?? 0,
    of: r?.of ?? 0,
    left,
    paused: f.paused,
    drawing: f.drawing.map((d) => ({ ...d, scene: Number(/scene-(\d+)/.exec(d.name)?.[1]) || undefined })),
    perScene: f.perScene,
    /** minutes left, from how long the scenes drawn so far took, at the browsers drawing now */
    leftMinutes: f.perScene && left ? Math.round((left * f.perScene) / lanes / 60) : undefined,
    limits,
    machine: await machineNow(),
  }
}
export const setRenderLimits = setFilmLimits
export function pauseRender(chapter: string) {
  if (!renderState(chapter)?.running) throw new Error("no render of this chapter is running")
  return pauseFilm(chapter)
}
export const continueRender = continueFilm
/** Ends the render without a video (the owner, after a pause); the scenes drawn so far are kept. */
export function cancelRender(chapter: string) {
  if (!renderState(chapter)?.running) throw new Error("no render of this chapter is running")
  cancelFilm(chapter)
  return { cancelled: true }
}

/** Every full video of the chapter, newest first: when, what quality, how long, how big, how many scenes. */
const lengths = new Map<string, { mtime: number; seconds?: number }>()
export function renderHistory(chapter: string) {
  const dir = path.join(chapter, "renders")
  if (!fs.existsSync(dir)) return []
  const making = renderState(chapter)?.running ? path.basename(renderState(chapter)?.file ?? "") : ""
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".mp4") && !f.endsWith(".part.mp4"))
    .map((f) => {
      const file = path.join(dir, f)
      const s = fs.statSync(file)
      let known = lengths.get(file)
      if (!known || known.mtime !== s.mtimeMs) lengths.set(file, (known = { mtime: s.mtimeMs, seconds: mediaSeconds(file) }))
      const made = readRecord(file)
      return {
        file: f,
        at: s.mtime.toISOString(),
        started: made?.from,
        quality: f.includes("-draft") ? "draft" : "delivery",
        // the size it was made at: in its name since 30 Nov; before, every full video was the master
        size: f.includes("-draft") ? undefined : (/-(master|high|standard|small)\.mp4$/.exec(f)?.[1] ?? "master"),
        sizeMb: Math.round(s.size / 2 ** 20),
        seconds: known.seconds ? Math.round(known.seconds) : undefined,
        scenes: made?.scenes.length,
      }
    })
    .filter((v) => v.file !== making)
    .sort((a, b) => b.at.localeCompare(a.at))
}
/** Deletes one of the chapter's full videos, for good (the owner's choice, on the Video page). */
export function deleteRender(chapter: string, name: string) {
  if (!/^[\w.-]+\.mp4$/.test(name) || name.endsWith(".part.mp4")) throw new Error("not a video of this chapter")
  const file = path.join(chapter, "renders", name)
  if (!fs.existsSync(file)) throw new Error("that video is not there any more")
  if (renderState(chapter)?.running && path.basename(renderState(chapter)?.file ?? "") === name) throw new Error("that video is being made now")
  removeVideo(file)
  return { deleted: name }
}

/* ---- a section: the Director's check of it, and its file when the owner asks for one ------------------------------- */
// The owner watches a section live (main.ts /live, ui/live.tsx): nothing is made for that (25 Nov, the owner: "we will only
// complete render a video when it's all done"). Two things are still drawn, scene by scene (pieces.ts):
//   .director/checks/section-N.mp4   the Director's check: a frame a second, no sound, for the pictures to be looked at
//   previews/section-N.mp4           a file of the section, only when the owner asks for one (to share it)

interface Making {
  section: number
  kind: "check" | "file"
  by: "director" | "owner"
  asked: string
  /** When its turn came; undefined while it waits behind other renders. */
  started?: string
  /** Scenes drawn, of how many (those that have not changed are already there). */
  done?: number
  of?: number
}
const previewing = new Map<string, Map<string, Making>>()
const queueFile = (chapter: string) => path.join(chapter, ".director", "previews.json")
/** The section videos asked for and not made yet, on disk: the app makes them when it opens again (24 Nov: seven were
 *  lost when the laptop was shut down). */
function keepQueue(chapter: string) {
  const list = [...(previewing.get(chapter)?.values() ?? [])].map(({ section, kind, by, asked }) => ({ section, kind, by, asked }))
  fs.mkdirSync(path.dirname(queueFile(chapter)), { recursive: true })
  if (list.length) saveText(queueFile(chapter), JSON.stringify(list, null, 2) + "\n")
  else fs.rmSync(queueFile(chapter), { force: true })
}

/** The section videos the app closed on, made again in the order they were asked for. */
export function resumePreviews(chapters: string[]) {
  const all = chapters.flatMap((chapter) => {
    try {
      return (JSON.parse(fs.readFileSync(queueFile(chapter), "utf8")) as Making[]).map((m) => ({ chapter, ...m }))
    } catch {
      return []
    }
  })
  for (const m of all.sort((a, b) => a.asked.localeCompare(b.asked))) {
    try {
      startPreview(m.chapter, m.section, m.by, m.asked, m.kind ?? (m.by === "director" ? "check" : "file"))
    } catch (e) {
      console.error(`${m.chapter} section ${m.section}: ${(e as Error).message}`)
    }
  }
}
/** The check's frames a second: enough for the pictures to be looked at, a tenth of a file's cost. */
const CHECK_FPS = 1
/** A section file's frame rate (the whole video renders at 30 and full quality). Its size stays 1080p: measured
 *  21 Nov, a 720p render was slower (16.9 s against 12.7 s for 200 frames), because HyperFrames' fast capture works
 *  only at the composition's own size. */
const PREVIEW_FPS = 10

/** The voiced, built scenes a section's preview holds (and index.html brought up to date). */
function stretch(chapter: string, section: number) {
  writeRoot(chapter)
  const times = timeline(chapter)
  const scenes = readPlan(chapter)?.sections.find((s) => s.n === section)?.scenes.map((x) => x.n) ?? []
  const parts = times.filter((t) => scenes.includes(t.scene))
  if (!parts.length) throw new Error(`section ${section} has no spoken scene yet: previews come after the voice`)
  const missing = parts.filter((t) => !fs.existsSync(path.join(sceneFolder(chapter, t.scene), "scene.html"))).map((t) => t.scene)
  if (missing.length) throw new Error(`scene(s) ${missing.join(", ")} are not built yet`)
  return { scenes: parts.map((t) => t.scene) }
}

/** The Director's check of a section, or the owner's file of it, made in the background. The Director is told when its check
 *  is ready (or failed): its turn may have ended meanwhile, and nothing else would wake it (21 Nov). */
export function startPreview(chapter: string, section: number, askedBy: "director" | "owner" = "owner", asked = new Date().toISOString(), kind: "check" | "file" = askedBy === "director" ? "check" : "file") {
  const name = kind === "check" ? `check-${section}` : `section-${section}`
  const busy = previewing.get(chapter) ?? new Map<string, Making>()
  if (busy.has(name)) return { name, running: true }
  const range = stretch(chapter, section)
  const file = kind === "check" ? checkVideo(chapter, section) : sectionVideo(chapter, section)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (kind === "file") fs.writeFileSync(path.join(path.dirname(file), ".gitignore"), "*\n")
  const temp = file.replace(/\.mp4$/, ".part.mp4")
  const failed = path.join(chapter, "previews", `${name}.error.txt`)
  let again = false
  const making: Making = { section, kind, by: askedBy, asked }
  busy.set(name, making)
  previewing.set(chapter, busy)
  keepQueue(chapter)
  const seconds = timeline(chapter).filter((t) => range.scenes.includes(t.scene)).reduce((n, t) => n + t.length, 0)
  void makeVideo(chapter, {
    out: temp,
    scenes: range.scenes,
    film: false,
    silent: kind === "check",
    quality: "draft",
    fps: kind === "check" ? CHECK_FPS : PREVIEW_FPS,
    onStart: () => (making.started ??= new Date().toISOString()),
    progress: (done, of) => ((making.done = done), (making.of = of)),
  })
    .then(async () => {
      // the old file may still be open in a player (Windows then refuses to replace it: EPERM, 22 Nov): tried again for a while
      for (let attempt = 0; ; attempt++) {
        try {
          moveVideo(temp, file)
          break
        } catch (e) {
          if (attempt >= 20) throw new Error(`it is made (${path.basename(temp)}), but the old one is held open by a player: close it and make it again (${(e as Error).message})`)
          await new Promise((r) => setTimeout(r, 500))
        }
      }
      if (kind === "file") return
      // Faults, and only faults, go to the Director (28 Nov, the owner: no tests and checklists for the output; they made
      // Directors loop and the work worse; standards instead). A fault is something broken, whoever looks: a scene that
      // will not play, a line that cannot be read, a frame with nothing on it. What can only be measured (how much moves,
      // which scenes look alike, how many are fades) is kept for the owner's page (inspect.ts), and is nobody's order.
      const seen = await import("./inspect.ts").then((x) => x.inspect(chapter, section).then((i) => x.inInspection(i))).catch((e: Error) => `(the pictures could not be looked at: ${e.message})`)
      const said = await import("./facts.ts").then((x) => x.factsOf(chapter, range.scenes).then(x.factsInWords)).catch((e: Error) => `(the writing could not be measured: ${e.message})`)
      // what its code says (the static lint), and what went wrong when each scene last really played (stage.ts)
      const breaks = await Promise.all([import("./media/lint.ts"), import("./media/stage.ts")])
        .then(async ([x, stage]) => (await Promise.all(range.scenes.map(async (n) => [...(stage.playing.get(`${chapter}|${n}`) ?? []), ...(await x.breaksOf(chapter, n))].map((b) => `- scene ${n} will not play as written: ${b}`)))).flat().join("\n"))
        .catch(() => "")
      setChecked(chapter, section)
      const todo = [breaks, seen, said].filter(Boolean).join("\n")
      tellDirector(
        chapter,
        todo
          ? `Section ${section} has been looked through. Broken (faults, not matters of taste; one that is meant, as plan/choices.md chose, stays):\n${todo}\nMend them, look at each mended moment, then ask the section's stop. How good the section is, is yours to judge, by looking: it stands at the standard of the look and of the best the owner has approved, or it is not finished.`
          : `Section ${section} has been looked through: nothing is broken. Ask its stop when it stands at the chapter's standard.`,
      )
    })
    .catch((e: Error) => {
      removeVideo(temp)
      if (closing()) return // asked for again when the app opens (24 Nov: shown as "failed", and lost from the queue)
      if (/parent_exited/.test(e.message)) {
        again = true // cut off from outside (a restart): not a failure, made again
        return
      }
      if (kind === "file") fs.writeFileSync(failed, e.message)
      else tellDirector(chapter, `The app could not draw section ${section}'s check: ${e.message.slice(0, 600)}`)
    })
    .finally(() => {
      if (closing()) return
      busy.delete(name)
      if (again) {
        setTimeout(() => !closing() && startPreview(chapter, section, askedBy, asked, kind), 5000)
        return // its place in the queue stays on disk until then
      }
      keepQueue(chapter)
    })
  fs.rmSync(failed, { force: true })
  return { name, running: true, seconds: Math.round(seconds) }
}

interface Preview {
  state: "ready" | "making" | "failed"
  error?: string
  started?: string
  ahead?: number
  done?: number
  of?: number
  /** The file there is (also while a newer one is made, or after that failed): its time, and what changed since. */
  at?: string
  changed?: string[]
}

/** A section's file, made when the owner asked for one. */
export const sectionVideo = (chapter: string, section: number) => path.join(chapter, "previews", `section-${section}.mp4`)
/** The Director's check of a section: a frame a second, no sound. */
export const checkVideo = (chapter: string, section: number) => path.join(chapter, ".director", "checks", `section-${section}.mp4`)

/** What is being drawn for a chapter's sections ("check-N", "section-N"), and the files there are. */
export function previews(chapter: string) {
  const dir = path.join(chapter, "previews")
  const out: Record<string, Preview> = {}
  const queued = [...previewing.values()].flatMap((m) => [...m.values()])
  for (const [name, m] of previewing.get(chapter) ?? [])
    // how many are before it: the one being made now, and those that wait and were asked for earlier
    out[name] = { state: "making", ...(m.started ? { started: m.started, done: m.done, of: m.of } : { ahead: queued.filter((x) => x !== m && (x.started || x.asked < m.asked)).length }) }
  if (!fs.existsSync(dir)) return out
  const plan = readPlan(chapter)
  for (const f of fs.readdirSync(dir)) {
    const m = /^(section-(\d+))(\.error\.txt|\.mp4)$/.exec(f)
    if (!m) continue
    const name = m[1]!
    const file = path.join(dir, f)
    if (m[3] === ".error.txt") {
      if (out[name]?.state !== "making") out[name] = { ...out[name], state: "failed", error: fs.readFileSync(file, "utf8").slice(0, 400) }
    } else {
      const scenes = plan?.sections.find((s) => s.n === Number(m[2]))?.scenes.map((x) => x.n) ?? []
      out[name] = { ...(out[name] ?? { state: "ready" }), at: fs.statSync(file).mtime.toISOString(), changed: changedSince(chapter, file, scenes) }
    }
  }
  return out
}

/** The newest whole video: what changed since it was made. */
export function wholeVideo(chapter: string, newest?: string) {
  if (!newest) return undefined
  const file = path.join(chapter, "renders", newest)
  const at = fs.statSync(file).mtime.toISOString()
  return { at, from: readRecord(file)?.from ?? at, changed: changedSince(chapter, file, timeline(chapter).map((t) => t.scene)) }
}

/* ---- the hand-over ------------------------------------------------------------------------ */

const stamp = (s: number, sep: "," | ".") => {
  const ms = Math.max(0, Math.round(s * 1000))
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const sec = Math.floor((ms % 60000) / 1000)
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}${sep}${String(ms % 1000).padStart(3, "0")}`
}
const clockMark = (s: number) => {
  const t = Math.floor(s)
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(t % 60).padStart(2, "0")}`
}

/** Subtitle lines from the voice's word timings: at most two short lines, a few seconds each, broken at sentences. */
function subtitles(chapter: string) {
  const out: { from: number; to: number; text: string }[] = []
  for (const t of timeline(chapter)) {
    const file = path.join(chapter, "assets", "voice", `scene-${String(t.scene).padStart(2, "0")}.words.json`)
    if (!fs.existsSync(file)) continue
    const words = (JSON.parse(fs.readFileSync(file, "utf8")) as { words: { text: string; start_ms: number; duration_ms?: number }[] }).words
    let line: typeof words = []
    const flush = () => {
      if (!line.length) return
      const last = line.at(-1)!
      out.push({ from: t.start + line[0]!.start_ms / 1000, to: t.start + (last.start_ms + (last.duration_ms ?? 300)) / 1000, text: line.map((w) => w.text).join(" ") })
      line = []
    }
    for (const w of words) {
      line.push(w)
      const text = line.map((x) => x.text).join(" ")
      if (text.length > 70 || /[.!?]$/.test(w.text) || (line.length > 1 && (w.start_ms - line[0]!.start_ms) / 1000 > 5)) flush()
    }
    flush()
  }
  // two lines of about 42 characters
  const wrap = (s: string) => {
    if (s.length <= 42) return s
    const cut = s.lastIndexOf(" ", Math.ceil(s.length / 2) + 6)
    return cut > 0 ? `${s.slice(0, cut)}\n${s.slice(cut + 1)}` : s
  }
  return out.map((c) => ({ ...c, text: wrap(c.text) }))
}

export function handover(chapter: string) {
  const dir = path.join(chapter, "handover")
  fs.mkdirSync(dir, { recursive: true })
  const subs = subtitles(chapter)
  fs.writeFileSync(path.join(dir, "subtitles.srt"), subs.map((c, i) => `${i + 1}\n${stamp(c.from, ",")} --> ${stamp(c.to, ",")}\n${c.text}\n`).join("\n"))
  fs.writeFileSync(path.join(dir, "subtitles.vtt"), "WEBVTT\n\n" + subs.map((c) => `${stamp(c.from, ".")} --> ${stamp(c.to, ".")}\n${c.text}\n`).join("\n"))

  const plan = readPlan(chapter)
  const times = timeline(chapter)
  const identity = readIdentity(chapter)
  const marks = identity.intro.enabled ? ["0:00 Introduction"] : []
  for (const s of plan?.sections ?? []) {
    const first = times.find((t) => s.scenes.some((x) => x.n === t.scene))
    if (first) marks.push(`${clockMark(marks.length ? first.start : 0)} ${s.title}`)
  }
  fs.writeFileSync(path.join(dir, "chapters.txt"), marks.join("\n") + "\n")

  const names = chapterNames(chapter)
  const transcript = [`# ${names.chapter}`, "", `*${names.course}*`, ""]
  for (const s of plan?.sections ?? []) {
    transcript.push(`## ${s.title}`, "")
    for (const x of s.scenes) {
      const file = path.join(sceneFolder(chapter, x.n), "script.md")
      if (fs.existsSync(file)) transcript.push(`### ${x.title}`, "", readNarration(file).spoken, "")
    }
  }
  fs.writeFileSync(path.join(dir, "transcript.md"), transcript.join("\n"))

  const credits = [`# Credits: ${names.chapter}`, "", `Voice: ${engineOf(identity.voice.engine)?.voices.find((v) => v.id === identity.voice.voice)?.name ?? identity.voice.voice} (${engineOf(identity.voice.engine)?.name ?? identity.voice.engine}).`, ""]
  const track = identity.music.enabled ? identity.music.tracks.find((t) => t.file === identity.music.track) : undefined
  if (track) credits.push(`Music: "${track.title}", ${track.credit}.`, "")
  if (identity.finish.sounds && timeline(chapter).some((t) => readSounds(chapter, t.scene).length))
    credits.push("Sound effects: from Pixabay (Pixabay Content License), as bundled with HyperFrames.", "")
  // the pictures the film shows, each source once; and those nobody recorded, said plainly (the film may be published)
  const shown = pictureSources(chapter)
  const lines = new Set(shown.flatMap((p) => p.credits.map((c) => `- ${c.title || path.basename(c.file)}${c.author ? `, ${c.author}` : ""}. ${c.source}, ${c.licence}.${c.url ? ` ${c.url}` : ""}`)))
  if (lines.size) credits.push("## Pictures", "", ...lines)
  const open = shown.filter((p) => !p.credits.length)
  if (open.length) credits.push("", "## Source not recorded (to settle before publishing)", "", ...open.map((p) => `- ${p.file} (scene ${p.scenes.join(", ")})`))
  fs.writeFileSync(path.join(dir, "credits.md"), credits.join("\n") + "\n")
  return fs.readdirSync(dir)
}

/* ---- the owner's notes -------------------------------------------------------------------- */

export interface Note {
  id: string
  /** Seconds into the whole video, or into its section's (`section`, when the note was made on it). */
  at?: number
  section?: number
  scene?: number
  /** Seconds into its scene. */
  sceneAt?: number
  text: string
  state: "open" | "done"
  created: string
  reply?: string
}
const notesFile = (chapter: string) => path.join(chapter, "notes.json")
export const readNotes = (chapter: string): Note[] => (fs.existsSync(notesFile(chapter)) ? (JSON.parse(fs.readFileSync(notesFile(chapter), "utf8")) as Note[]) : [])
const writeNotes = (chapter: string, notes: Note[]) => saveText(notesFile(chapter), JSON.stringify(notes, null, 2) + "\n")

export function addNote(chapter: string, n: { text: string; at?: number; section?: number; scene?: number; sceneAt?: number }) {
  if (!n.text.trim()) throw new Error("the note is empty")
  const { at, section, scene, sceneAt } = n
  const note: Note = {
    id: crypto.randomBytes(4).toString("hex"),
    ...(at !== undefined ? { at } : {}),
    ...(section !== undefined ? { section } : {}),
    ...(scene !== undefined ? { scene, sceneAt: sceneAt ?? 0 } : {}),
    text: n.text.trim(),
    state: "open",
    created: new Date().toISOString(),
  }
  writeNotes(chapter, [...readNotes(chapter), note])
  return note
}

export function resolveNote(chapter: string, id: string, reply: string) {
  const notes = readNotes(chapter)
  const note = notes.find((n) => n.id === id)
  if (!note) throw new Error(`no note ${id}`)
  note.state = "done"
  note.reply = reply
  writeNotes(chapter, notes)
  return note
}

/** The steps after the drawing (the sound track, the joining at the film's size), each with where it stands and its
 *  minutes left: measured from its own progress while it runs, estimated from the last films before it starts. */
function afterSteps(chapter: string, r: Rendering) {
  const speeds = readSpeeds()
  const film = timeline(chapter).reduce((t, x) => t + x.length, 0)
  const since = r.stepSince ? (Date.now() - Date.parse(r.stepSince)) / 1000 : 0
  const encodes = r.quality !== "draft"
  const sound = (() => {
    if (r.step === "joining") return { state: "done" as const }
    if (r.step === "sound") {
      const pct = r.soundPct ?? 0
      const left = pct >= 2 ? (since * (100 - pct)) / pct : speeds.sound ? Math.max(0, speeds.sound * film - since) : undefined
      return { state: "now" as const, pct, ...(left !== undefined ? { leftMinutes: minutes(left) } : {}) }
    }
    return { state: "next" as const, ...(speeds.sound ? { leftMinutes: minutes(speeds.sound * film) } : {}) }
  })()
  const joining = (() => {
    if (r.step === "joining") {
      const done = r.joined ?? 0
      const of = r.joinOf || film
      const left = done > 0 ? (since * (of - done)) / done : speeds.joining ? Math.max(0, speeds.joining * film - since) : undefined
      return { state: "now" as const, pct: of ? Math.round((100 * done) / of) : 0, ...(left !== undefined ? { leftMinutes: minutes(left) } : {}) }
    }
    return { state: "next" as const, ...(speeds.joining && encodes ? { leftMinutes: minutes(speeds.joining * film) } : {}) }
  })()
  return { sound, joining, filmMinutes: Math.round(film / 60) }
}
