import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pipeline, repo } from "./places.ts"
import { writeRoot } from "./root.ts"

export const browsers = () => Math.max(1, Number(process.env.EXPLAINER_BROWSERS) || Math.floor(os.cpus().length / 2))

export const mayOpenBrowser = (open: number, film = false) =>
  open === 0 || (open < (film ? filmLimits().browsers : browsers()) && os.freemem() > (film ? filmLimits().freeGb : 2.3) * 2 ** 30)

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
export const FILM_BROWSERS = 3

export const renderWorkers = () => Math.max(1, Math.min(browsers(), Math.floor((os.freemem() / 2 ** 30 - 1.8) / 0.5)))

export function renderChapter(chapter: string, quality: "draft" | "delivery" = "delivery") {
  const root = writeRoot(chapter)
  if (!root.scenes) throw new Error("no scene has a voice yet")
  fs.mkdirSync(path.join(chapter, "renders"), { recursive: true })
  fs.writeFileSync(path.join(chapter, "renders", ".gitignore"), "*\n")
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")
  const out = path.join(chapter, "renders", `${path.basename(chapter)}-${stamp}.mp4`)
  console.log(`rendering ${root.scenes} scene(s), ${root.seconds.toFixed(0)} s, quality ${quality}`)
  const gate = path.join(repo, "next", "tools", "hyperframes-gate.mjs")
  const args = [gate, "render", chapter, "-o", out, "--quality", quality, "--workers", String(renderWorkers())]
  const run = spawnSync(process.execPath, args, { stdio: "inherit", cwd: chapter })
  if (run.status !== 0) throw new Error(`the render failed (exit ${run.status})`)
  console.log(`-> ${out}`)
  return out
}
