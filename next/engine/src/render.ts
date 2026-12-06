// The render (code, no model): every scene with a voice, back to back, voices mixed in -> <chapter>/renders/.
// Through the HyperFrames gate (next/tools/hyperframes-gate.mjs), with as many browsers as the machine holds.
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pipeline, repo } from "./places.ts"
import { writeRoot } from "./root.ts"

/** How many browsers this machine may draw with at once: one for every core (half its threads). Each is a Chrome drawing on
 *  the processor; no graphics card is asked (23 Nov: the NVIDIA driver froze the laptop). Measured 25 Nov on 6 cores and
 *  16 GB, frames a second in all: 1 browser 5.8, 2 9.0, 3 11.4, 4 11.7, 6 14.2; each took about 0.45 GB. */
export const browsers = () => Math.max(1, Number(process.env.EXPLAINER_BROWSERS) || Math.floor(os.cpus().length / 2))

/** Whether one more may open beside `open` others: the first always; the others while this much memory would stay for the
 *  owner's own work (21 Nov: full memory froze the laptop). */
export const mayOpenBrowser = (open: number, film = false) =>
  open === 0 || (open < (film ? filmLimits().browsers : browsers()) && os.freemem() > (film ? filmLimits().freeGb : 2.3) * 2 ** 30)

/** The owner's limits for the film, set live on the Video page (30 Nov): how many browsers draw at once (1-4), and how much
 *  memory must stay free for an extra one to open. Kept in <pipeline>/runtime-data/app/render-limits.json. */
export interface FilmLimits {
  browsers: number
  freeGb: number
}
const limitsFile = () => path.join(pipeline, "runtime-data", "app", "render-limits.json")
let limitsRead: { at: number; limits: FilmLimits } | undefined
export function filmLimits(): FilmLimits {
  if (limitsRead && Date.now() - limitsRead.at < 3000) return limitsRead.limits
  let saved: Partial<FilmLimits> = {}
  try {
    saved = JSON.parse(fs.readFileSync(limitsFile(), "utf8")) as Partial<FilmLimits>
  } catch {
    /* the defaults */
  }
  const limits = { browsers: clamp(Number(saved.browsers) || FILM_BROWSERS, 1, 4), freeGb: clamp(Number(saved.freeGb) || 4, 1, 12) }
  limitsRead = { at: Date.now(), limits }
  return limits
}
export function setFilmLimits(change: Partial<FilmLimits>) {
  const next = { ...filmLimits(), ...Object.fromEntries(Object.entries(change).filter(([, v]) => typeof v === "number" && Number.isFinite(v))) }
  const limits = { browsers: clamp(Math.round(next.browsers), 1, 4), freeGb: clamp(Math.round(next.freeGb * 2) / 2, 1, 12) }
  fs.mkdirSync(path.dirname(limitsFile()), { recursive: true })
  fs.writeFileSync(limitsFile(), JSON.stringify(limits, null, 2) + "\n")
  limitsRead = { at: Date.now(), limits }
  return limits
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** The film (26 Nov): full size at 30 frames, a browser grows to about 2.5 GB as it draws (a check's: 0.45). Six beside two
 *  agents and the app crashed Windows (bug check 0x10E, video memory: the Intel graphics shares the laptop's memory); four
 *  left 0.2 GB free within five minutes. Two, the second only while 6 GB are free.
 *  30 Nov, the owner chose three, each extra one only while 4 GB are free: a heavy scene grows a browser to about 2.5 GB,
 *  so the last one opened still leaves some room; with less free, the film draws with fewer. */
export const FILM_BROWSERS = 3

/** Workers of one render that draws everything itself (the engine's command). */
export const renderWorkers = () => Math.max(1, Math.min(browsers(), Math.floor((os.freemem() / 2 ** 30 - 1.8) / 0.5)))

export function renderChapter(chapter: string, quality: "draft" | "delivery" = "delivery") {
  const root = writeRoot(chapter)
  if (!root.scenes) throw new Error("no scene has a voice yet")
  fs.mkdirSync(path.join(chapter, "renders"), { recursive: true })
  fs.writeFileSync(path.join(chapter, "renders", ".gitignore"), "*\n") // videos stay out of the chapter's git history
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")
  const out = path.join(chapter, "renders", `${path.basename(chapter)}-${stamp}.mp4`)
  console.log(`rendering ${root.scenes} scene(s), ${root.seconds.toFixed(0)} s, quality ${quality}`)
  // through the gate (next/tools/hyperframes-gate.mjs), with as many workers as the machine holds
  const gate = path.join(repo, "next", "tools", "hyperframes-gate.mjs")
  const args = [gate, "render", chapter, "-o", out, "--quality", quality, "--workers", String(renderWorkers())]
  const run = spawnSync(process.execPath, args, { stdio: "inherit", cwd: chapter })
  if (run.status !== 0) throw new Error(`the render failed (exit ${run.status})`)
  console.log(`-> ${out}`)
  return out
}
