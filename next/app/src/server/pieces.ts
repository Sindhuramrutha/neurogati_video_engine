import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { sceneFolder } from "../../../engine/src/narration.ts"
import { closing, killTree } from "../../../engine/src/processes.ts"
import { browsers, filmLimits, mayOpenBrowser, renderWorkers } from "../../../engine/src/render.ts"
import { pictureRoot, soundRoot, timeline, titleRoot, titlesOf } from "../../../engine/src/root.ts"
import { takeRecord } from "./made.ts"
import { runFfmpeg } from "./media/common.ts"
import { hyperframes } from "./media/hyperframes.ts"
import { spawn } from "node:child_process"
import { programs } from "../../../engine/src/platform.ts"
import { repo } from "../../../engine/src/places.ts"

let open = 0
const line: { film: boolean; go: () => void }[] = []
function serve() {
  while (line.length && mayOpenBrowser(open, line[0]!.film)) {
    open++
    line.shift()!.go()
    break
  }
}
setInterval(serve, 5000).unref()
const share = () => Math.max(1, Math.min(Math.floor(browsers() / Math.max(1, open + line.length)), renderWorkers()))

async function inLine<T>(film: boolean, job: () => Promise<T>): Promise<T> {
  await new Promise<void>((go) => {
    const first = film ? -1 : line.findIndex((x) => x.film)
    line.splice(first < 0 ? line.length : first, 0, { film, go })
    serve()
  })
  try {
    return await job()
  } finally {
    open--
    serve()
  }
}

const seen = new Map<string, { at: number; size: number; hash: string }>()
function mark(file: string) {
  const s = fs.statSync(file)
  if (s.size > 8e6) return `${s.size}:${s.mtimeMs}`
  const was = seen.get(file)
  if (was && was.at === s.mtimeMs && was.size === s.size) return was.hash
  const hash = crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex")
  seen.set(file, { at: s.mtimeMs, size: s.size, hash })
  return hash
}
const written = /\.(html|css|js)$/
function codeMark(file: string) {
  const text = fs.readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l && !/^\s*\/\//.test(l))
  return crypto.createHash("sha1").update(text.join("\n")).digest("hex")
}
function marks(dir: string, skip: RegExp, out: string[]) {
  if (!fs.existsSync(dir)) return
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(dir, e.name)
    if (skip.test(e.name)) continue
    if (e.isDirectory()) marks(file, skip, out)
    else out.push(`${e.name} ${written.test(e.name) ? codeMark(file) : mark(file)}`)
  }
}

function keyOf(chapter: string, html: string, scene?: number) {
  const out: string[] = [html]
  const notPicture = /\.md$|^(sounds|retime|notes)\.json$/
  const assets = path.join(chapter, "assets")
  if (scene === undefined) marks(assets, /^(voice|sounds)$/, out)
  else {
    const rigs = path.join(chapter, "compositions", "_rig")
    const read = (dir: string) => fs.readdirSync(dir).filter((f) => written.test(f)).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n")
    const folders = [sceneFolder(chapter, scene)]
    let text = html + read(folders[0]!)
    for (const m of text.matchAll(/scene-\d\d(?=\/)/g)) {
      const dir = path.join(chapter, "compositions", m[0])
      if (!folders.includes(dir) && fs.existsSync(dir)) {
        folders.push(dir)
        text += read(dir)
      }
    }
    const loaded = new Set<string>()
    for (let more = true; more; ) {
      more = false
      for (const m of text.matchAll(/_rig\/([\w.-]+)/g)) {
        if (loaded.has(m[1]!) || !fs.existsSync(path.join(rigs, m[1]!))) continue
        loaded.add(m[1]!)
        if (written.test(m[1]!)) text += fs.readFileSync(path.join(rigs, m[1]!), "utf8")
        more = true
      }
    }
    for (const f of folders) marks(f, notPicture, out)
    for (const f of [...loaded].sort()) out.push(`rig ${f} ${written.test(f) ? codeMark(path.join(rigs, f)) : mark(path.join(rigs, f))}`)
    const named = (dir: string) => {
      for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)) : []) {
        if (dir === assets && /^(voice|sounds)$/.test(e.name)) continue
        const file = path.join(dir, e.name)
        if (e.isDirectory()) {
          if (text.includes(`${e.name}/`)) marks(file, /\.md$/, out)
          else named(file)
        } else if (text.includes(e.name)) out.push(`asset ${e.name} ${mark(file)}`)
      }
    }
    named(assets)
  }
  return crypto.createHash("sha1").update(out.join("\n")).digest("hex").slice(0, 12)
}

function keyBefore(chapter: string, html: string, scene?: number) {
  const out: string[] = [html]
  const skip = /\.md$|^(sounds|retime|notes)\.json$/
  const all = (dir: string, no: RegExp) => {
    for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)) : []) {
      if (no.test(e.name)) continue
      if (e.isDirectory()) all(path.join(dir, e.name), no)
      else out.push(`${e.name} ${mark(path.join(dir, e.name))}`)
    }
  }
  if (scene !== undefined) {
    const folder = sceneFolder(chapter, scene)
    all(folder, skip)
    const borrowed = new Set<string>()
    for (const f of fs.readdirSync(folder))
      if (written.test(f)) for (const m of fs.readFileSync(path.join(folder, f), "utf8").matchAll(/scene-\d\d(?=\/)/g)) if (m[0] !== path.basename(folder)) borrowed.add(m[0])
    for (const b of [...borrowed].sort()) all(path.join(chapter, "compositions", b), skip)
  }
  all(path.join(chapter, "compositions", "_rig"), /\.md$/)
  all(path.join(chapter, "assets"), /^(voice|sounds)$/)
  return crypto.createHash("sha1").update(out.join("\n")).digest("hex").slice(0, 12)
}

interface Piece {
  name: string
  seconds: number
  key: string
  html: string
  file: string
}

export interface Order {
  out: string
  scenes?: number[]
  film: boolean
  silent?: boolean
  quality: "draft" | "delivery"
  fps: number
  encode?: string[]
  onStart?: () => void
  progress?: (done: number, of: number) => void
  joining?: (done: number, of: number) => void
  step?: (s: "sound" | "joining") => void
  soundProgress?: (pct: number) => void
}

const folderOf = (chapter: string, o: { film: boolean; silent?: boolean }) => (o.silent ? path.join(chapter, ".director", "checks", "pieces") : path.join(chapter, o.film ? "renders" : "previews", "pieces"))

export function tidyPieces(chapter: string) {
  for (const o of [{ film: true }, { film: false }, { film: false, silent: true }]) {
    const dir = folderOf(chapter, o)
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (/\.part\./.test(f)) fs.rmSync(path.join(dir, f), { recursive: true, force: true })
  }
}

function piecesOf(chapter: string, o: Order): Piece[] {
  const dir = folderOf(chapter, o)
  const piece = (name: string, root: { html: string; seconds: number }, scene?: number): Piece => {
    const from = `${o.quality} ${o.fps}\n${root.html}`
    const key = keyOf(chapter, from, scene)
    const file = path.join(dir, `${name}.${key}.mp4`)
    if (!fs.existsSync(file)) {
      const before = path.join(dir, `${name}.${keyBefore(chapter, from, scene)}.mp4`)
      if (fs.existsSync(before)) fs.renameSync(before, file)
    }
    return { name, seconds: root.seconds, key, html: root.html, file }
  }
  const scenes = o.scenes ?? timeline(chapter).map((t) => t.scene)
  const titles = o.film && !o.scenes ? titlesOf(chapter) : []
  return [
    ...(titles.includes("intro") ? [piece("intro", titleRoot(chapter, "intro"))] : []),
    ...scenes.map((n) => piece(path.basename(sceneFolder(chapter, n)), pictureRoot(chapter, n, o.film), n)),
    ...(titles.includes("outro") ? [piece("outro", titleRoot(chapter, "outro"))] : []),
  ]
}

async function draw(chapter: string, p: Piece, o: Order) {
  const root = `preview-piece-${p.name}${o.film ? "-film" : o.silent ? "-check" : ""}.html`
  const part = p.file.replace(/\.mp4$/, ".part.mp4")
  fs.writeFileSync(path.join(chapter, root), p.html)
  const t = Date.now()
  const workers = o.film ? Math.max(1, Math.min(share(), filmLimits().browsers - open + 1)) : share()
  open += workers - 1
  const key = `${chapter}|${p.name}`
  if (o.film) drawing.set(key, { chapter, name: p.name, since: Date.now(), workers })
  try {
    await hyperframes(["render", chapter, "--composition", root, "--quality", o.quality, "--fps", String(o.fps), "--workers", String(workers), "-o", part], chapter, 12 * 3600_000, undefined, (pid) => {
      const d = drawing.get(key)
      if (d) d.pid = pid
    }, (pct) => {
      const d = drawing.get(key)
      if (d) d.pct = pct
    })
    if (o.film) finished.set(chapter, [...(finished.get(chapter) ?? []).slice(-30), (Date.now() - t) / 1000])
    for (const f of fs.readdirSync(path.dirname(p.file))) if (f.startsWith(`${p.name}.`) && f !== path.basename(part)) fs.rmSync(path.join(path.dirname(p.file), f), { force: true })
    fs.renameSync(part, p.file)
    return ((Date.now() - t) / 1000) * workers
  } finally {
    drawing.delete(key)
    open -= workers - 1
    fs.rmSync(path.join(chapter, root), { force: true })
    fs.rmSync(part, { force: true })
  }
}

export async function makeVideo(chapter: string, o: Order): Promise<{ drawn: number; kept: number }> {
  const dir = folderOf(chapter, o)
  fs.mkdirSync(dir, { recursive: true })
  let pieces: Piece[] = []
  let drawn = 0
  const sizing = new Map<string, Promise<void>>()
  const sizeLater = (p: Piece) => {
    if (!o.encode || sizing.has(p.file)) return
    sizing.set(p.file, (sizeLine = sizeLine.then(() => sizePiece(p, o.encode!)).catch(() => undefined)))
  }
  for (let round = 0; round < 3; round++) {
    pieces = piecesOf(chapter, o)
    const todo = pieces.filter((p) => !fs.existsSync(p.file)).sort((a, b) => b.seconds - a.seconds)
    if (!todo.length) {
      o.progress?.(pieces.length, pieces.length)
      break
    }
    if (round === 0) drawn = todo.length
    let done = pieces.length - todo.length
    let failed: Error | undefined
    o.progress?.(done, pieces.length)
    await Promise.all(
      todo.map(async (p) => {
        for (let again = true; again; ) {
          again = false
          if (o.film) await whilePaused(chapter)
          if (o.film && cancelled.has(chapter)) return
          await inLine(o.film, async () => {
            if (failed || closing() || (o.film && cancelled.has(chapter))) return
            if (o.film && isPaused(chapter)) return void (again = true)
            o.onStart?.()
            try {
              const now = piecesOf(chapter, o).find((x) => x.name === p.name)
              if (now && !fs.existsSync(now.file)) await draw(chapter, now, o)
              if (now) sizeLater(now)
              o.progress?.(++done, pieces.length)
            } catch (e) {
              if (o.film && cancelled.has(chapter)) return
              if (o.film && isPaused(chapter)) again = true
              else failed ??= new Error(`${p.name}: ${(e as Error).message}`)
            }
          })
        }
      }),
    )
    if (o.film && cancelled.has(chapter)) throw new Error(CANCELLED)
    if (failed) throw failed
    if (closing()) throw new Error("the app closed")
  }
  if (o.film && cancelled.has(chapter)) throw new Error(CANCELLED)
  o.onStart?.()
  takeRecord(chapter, o.out, o.scenes ?? timeline(chapter).map((t) => t.scene))
  const sound = o.silent ? { html: "" } : soundRoot(chapter, o.scenes)
  const root = `preview-sound-${path.basename(o.out).replace(/\W/g, "-")}.html`
  const soundFile = path.join(dir, `${path.basename(o.out, ".mp4")}.sound.part.mp4`)
  const list = path.join(dir, `${path.basename(o.out, ".mp4")}.txt`)
  if (!o.silent) fs.writeFileSync(path.join(chapter, root), sound.html)
  try {
    o.step?.("sound")
    const length = pieces.reduce((t, p) => t + p.seconds, 0)
    const kept = path.join(dir, `sound.${crypto.createHash("sha1").update(`${sound.html}\n${length}`).digest("hex").slice(0, 12)}.mp4`)
    if (!o.silent && fs.existsSync(kept)) {
      fs.copyFileSync(kept, soundFile)
      o.soundProgress?.(100)
    } else if (!o.silent) {
      if (!(await mixSound(chapter, path.join(chapter, root), soundFile, length, o.soundProgress)))
        await inLine(false, () => hyperframes(["render", chapter, "--composition", root, "--quality", "draft", "--fps", "1", "--workers", "1", "-o", soundFile], chapter, 4 * 3600_000, undefined, undefined, o.soundProgress))
      if (o.film && !o.scenes && fs.existsSync(soundFile)) {
        for (const f of fs.readdirSync(dir)) if (/^sound\.[0-9a-f]{12}\.mp4$/.test(f)) fs.rmSync(path.join(dir, f), { force: true })
        fs.copyFileSync(soundFile, kept)
      }
    }
    const total = pieces.reduce((t, p) => t + p.seconds, 0)
    o.step?.("joining")
    o.joining?.(0, total)
    let sized = false
    if (o.encode) {
      try {
        await Promise.all(sizing.values())
        let made = pieces.filter((p) => fs.existsSync(sizedFile(p, o.encode!))).reduce((t, p) => t + p.seconds, 0)
        o.joining?.(made, total)
        const left = pieces.filter((p) => !fs.existsSync(sizedFile(p, o.encode!)))
        await Promise.all(
          [0, 1].map(async () => {
            for (let p = left.shift(); p; p = left.shift()) {
              if (closing() || (o.film && cancelled.has(chapter))) return
              await sizePiece(p, o.encode!)
              made += p.seconds
              o.joining?.(made, total)
            }
          }),
        )
        sized = pieces.every((p) => fs.existsSync(sizedFile(p, o.encode!)))
      } catch (e) {
        console.error(`[film] sizing the pieces failed, the whole film is sized at the end: ${(e as Error).message}`)
      }
    }
    if (o.film && cancelled.has(chapter)) throw new Error(CANCELLED)
    const fileOf = (p: Piece) => (sized ? sizedFile(p, o.encode!) : p.file)
    fs.writeFileSync(list, `ffconcat version 1.0\n${pieces.map((p) => `file '${fileOf(p).replaceAll("\\", "/").replaceAll("'", "'\''")}'\nduration ${p.seconds}\n`).join("")}`)
    await runFfmpeg(
      ["-f", "concat", "-safe", "0", "-i", list, ...(o.silent ? ["-map", "0:v"] : ["-i", soundFile, "-map", "0:v", "-map", "1:a?"]), ...(o.encode && !sized ? ["-c:v", "libx264", ...o.encode, "-pix_fmt", "yuv420p", "-c:a", "copy"] : ["-c", "copy"]), "-movflags", "+faststart", o.out],
      o.joining && !sized ? (s) => o.joining!(Math.min(total, s), total) : undefined,
    )
    o.joining?.(total, total)
  } finally {
    for (const f of [path.join(chapter, root), soundFile, list]) fs.rmSync(f, { force: true })
  }
  return { drawn, kept: pieces.length - drawn }
}

export async function drawAhead(chapter: string, scenes: number[], go: () => boolean) {
  const o: Order = { out: "", scenes, film: true, quality: "delivery", fps: 30 }
  fs.mkdirSync(folderOf(chapter, o), { recursive: true })
  let drawn = 0
  for (const n of scenes) {
    if (!go() || closing()) break
    const p = piecesOf(chapter, { ...o, scenes: [n] })[0]
    if (!p || fs.existsSync(p.file)) continue
    await inLine(true, () => draw(chapter, p, o))
    drawn++
  }
  return drawn
}
export const drawnAhead = (chapter: string, scenes: number[]) => piecesOf(chapter, { out: "", scenes, film: true, quality: "delivery", fps: 30 }).every((p) => fs.existsSync(p.file))
export const idle = () => open === 0 && line.length === 0

const drawing = new Map<string, { chapter: string; name: string; since: number; workers: number; pid?: number; pct?: number }>()
const finished = new Map<string, number[]>()
const paused = new Set<string>()
export const isPaused = (chapter: string) => paused.has(chapter)
async function whilePaused(chapter: string) {
  while (paused.has(chapter) && !closing()) await new Promise((r) => setTimeout(r, 1000))
}
export function pauseFilm(chapter: string) {
  paused.add(chapter)
  const stopped: string[] = []
  for (const d of drawing.values())
    if (d.chapter === chapter && d.pid) {
      killTree(d.pid)
      stopped.push(d.name)
    }
  return { paused: true, stopped }
}
export const CANCELLED = "cancelled by the owner"
const cancelled = new Set<string>()
export function cancelFilm(chapter: string) {
  cancelled.add(chapter)
  pauseFilm(chapter)
  paused.delete(chapter)
}
export function continueFilm(chapter: string) {
  cancelled.delete(chapter)
  paused.delete(chapter)
  serve()
  return { paused: false }
}
export function filmDrawing(chapter: string) {
  const times = finished.get(chapter) ?? []
  return {
    paused: paused.has(chapter),
    drawing: [...drawing.values()].filter((d) => d.chapter === chapter).map((d) => ({ name: d.name, seconds: Math.round((Date.now() - d.since) / 1000), browsers: d.workers, ...(d.pct !== undefined ? { pct: d.pct } : {}) })),
    perScene: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : undefined,
  }
}

export const machine = () => ({ browsers: browsers(), threads: os.cpus().length, free: os.freemem() })

async function mixSound(chapter: string, rootFile: string, out: string, seconds: number, progress?: (pct: number) => void) {
  const mixed = out.replace(/\.sound\.part\.mp4$/, ".mix.m4a")
  progress?.(1)
  const began = Date.now()
  const ticking = setInterval(() => progress?.(Math.min(65, Math.max(1, Math.round((65 * (Date.now() - began)) / 1000 / Math.max(30, seconds * 0.025))))), 3000)
  const ok = await new Promise<boolean>((resolve) => {
    const child = spawn(programs.node, [path.join(repo, "next", "tools", "mix-sound.mjs"), chapter, rootFile, mixed, String(seconds)], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    let said = ""
    child.stdout.on("data", (d: Buffer) => (said += d.toString()))
    child.stderr.on("data", (d: Buffer) => (said += d.toString()))
    const timer = setTimeout(() => killTree(child.pid), 3600_000)
    child.on("error", () => (clearTimeout(timer), resolve(false)))
    child.on("exit", (code) => {
      clearTimeout(timer)
      if (code !== 0) console.error(`[sound] the direct mix failed, the old way follows: ${said.slice(-600)}`)
      resolve(code === 0 && fs.existsSync(mixed))
    })
  })
  clearInterval(ticking)
  if (!ok) return (fs.rmSync(mixed, { force: true }), false)
  progress?.(70)
  try {
    await runFfmpeg(["-i", mixed, "-af", "alimiter=limit=0.89:attack=5:release=50:level=false", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out], (s) => progress?.(Math.min(99, 70 + Math.round((30 * s) / Math.max(1, seconds)))))
    progress?.(100)
    return true
  } catch (e) {
    console.error(`[sound] keeping the peak failed, the old way follows: ${(e as Error).message}`)
    fs.rmSync(out, { force: true })
    return false
  } finally {
    fs.rmSync(mixed, { force: true })
  }
}

let sizeLine: Promise<void> = Promise.resolve()
const sizeTag = (encode: readonly string[]) => crypto.createHash("sha1").update(encode.join(" ")).digest("hex").slice(0, 8)
const sizedFile = (p: Piece, encode: readonly string[]) => p.file.replace(/\.mp4$/, `.s${sizeTag(encode)}.mp4`)
async function sizePiece(p: Piece, encode: readonly string[]) {
  const out = sizedFile(p, encode)
  if (fs.existsSync(out) || !fs.existsSync(p.file)) return
  const part = out.replace(/\.mp4$/, ".part.mp4")
  try {
    await runFfmpeg(["-i", p.file, "-t", String(p.seconds), "-an", "-c:v", "libx264", ...encode, "-pix_fmt", "yuv420p", "-movflags", "+faststart", part])
    fs.renameSync(part, out)
  } finally {
    fs.rmSync(part, { force: true })
  }
}
