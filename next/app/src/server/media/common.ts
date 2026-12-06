// What the media tools share: requests under the app's generic name, files, the project's ffmpeg for resizing and
// contact sheets, a chapter's credits and its spending.
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { sceneFolder } from "../../../../engine/src/narration.ts"
import { track } from "../../../../engine/src/processes.ts"
import { repo } from "../../../../engine/src/places.ts"
import { headlessChrome, programs } from "../../../../engine/src/platform.ts"
import { saveText } from "../../../../engine/src/safe.ts"

/** The generic name the app gives archives (no contact is sent: the owner's choice, 20 Nov). */
export const agent = "ExplainerApp/1.0 (open-source educational video tool)"

export async function get(url: string, params: Record<string, string | number> = {}, init: RequestInit = {}, timeout = 30000) {
  const u = new URL(url)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v))
  // the Art Institute of Chicago's firewall turns away its API and its images without its own header (21 Nov: 403)
  const headers: Record<string, string> = { "user-agent": agent, ...(/(^|\.)artic\.edu$/.test(u.hostname) ? { "AIC-User-Agent": agent } : {}), ...((init.headers as Record<string, string> | undefined) ?? {}) }
  const reply = await fetch(u, { ...init, headers, signal: AbortSignal.timeout(timeout), redirect: "follow" })
  if (!reply.ok) throw new Error(`${reply.status} from ${u.host}: ${(await reply.text()).slice(0, 300)}`)
  return reply
}
export const getJson = async <T,>(url: string, params: Record<string, string | number> = {}, init: RequestInit = {}) => (await (await get(url, params, init)).json()) as T

export const ffmpeg = programs.ffmpeg

/** Runs the project's ffmpeg; rejects with its last words on failure. `onSeconds`: how far into the output it is, as it
 *  goes (a long encode, shown to the owner). */
export function runFfmpeg(args: string[], onSeconds?: (s: number) => void) {
  return new Promise<void>((resolve, reject) => {
    let err = ""
    const child = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...(onSeconds ? ["-progress", "pipe:1", "-stats_period", "2"] : []), ...args], { windowsHide: true })
    if (onSeconds)
      child.stdout.on("data", (d: Buffer) => {
        const last = [...d.toString().matchAll(/out_time_us=(\d+)/g)].pop()
        if (last) onSeconds(Number(last[1]) / 1e6)
      })
    else child.stdout.resume()
    child.stderr.on("data", (d: Buffer) => (err += d.toString()))
    child.on("error", reject)
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg: ${err.trim().slice(-400) || `exit ${code}`}`))))
  })
}

/** The renderer's Chrome, on the processor only (the NVIDIA card crashes the laptop: every waker is closed). */
export function chrome() {
  const found = headlessChrome()
  if (found) return found
  throw new Error("the renderer's Chrome is not here yet: make a preview once")
}

/** A page's picture, at the size given. */
export async function shoot(page: string, out: string, width: number, height: number, wait = 4000) {
  fs.rmSync(out, { force: true })
  const env = { ...process.env, VK_LOADER_DRIVERS_SELECT: "*swiftshader*", VK_LOADER_LAYERS_DISABLE: "~implicit~", DISABLE_LAYER_NV_OPTIMUS_1: "1" }
  await new Promise<void>((resolve, reject) => {
    const p = track(spawn(chrome(), ["--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", `--window-size=${width},${height}`, `--virtual-time-budget=${wait}`, `--screenshot=${out}`, pathToFileURL(page).href], { windowsHide: true, env, stdio: "ignore" }), 90_000)
    p.on("error", reject)
    p.on("exit", () => (fs.existsSync(out) ? resolve() : reject(new Error("no picture came back"))))
  })
  return out
}

/** A vector drawing, drawn on light grey, as PNG. */
export async function drawSvg(svg: string, out: string) {
  const page = `${out}.html`
  fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#e9e9e9;display:flex;align-items:center;justify-content:center;width:640px;height:480px;overflow:hidden"><style>svg{width:600px;height:440px}</style>${svg.replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/gi, "")}</body>`)
  try {
    await shoot(page, `${out}.png`, 640, 480, 1500)
    fs.renameSync(`${out}.png`, out)
  } finally {
    fs.rmSync(page, { force: true })
  }
}

/** A picture made no wider or taller than `side`, as JPEG (for the agents' eyes: small, quick to send). */
export async function small(file: string, out: string, side = 640) {
  await runFfmpeg(["-i", file, "-vf", `scale='min(${side},iw)':'min(${side},ih)':force_original_aspect_ratio=decrease`, "-q:v", "4", "-frames:v", "1", out])
  return out
}

/** Several pictures as one contact sheet, `columns` across, each scaled to `width`. */
export async function sheet(files: string[], out: string, columns = 3, width = 640) {
  if (files.length === 1) return small(files[0]!, out, width)
  const height = Math.round((width * 9) / 16 / 2) * 2 // each tile 16:9; pictures fitted inside it
  const inputs = files.flatMap((f) => ["-i", f])
  const scaled = files
    .map((_, i) => `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x202020,setsar=1[s${i}]`)
    .join(";")
  const layout = files.map((_, i) => `${(i % columns) * width}_${Math.floor(i / columns) * height}`).join("|")
  const graph = `${scaled};${files.map((_, i) => `[s${i}]`).join("")}xstack=inputs=${files.length}:layout=${layout}:fill=0x202020[out]`
  await runFfmpeg([...inputs, "-filter_complex", graph, "-map", "[out]", "-q:v", "4", "-frames:v", "1", out])
  return out
}

export const imageContent = (file: string) => ({ type: "image" as const, data: fs.readFileSync(file).toString("base64"), mimeType: file.endsWith(".png") ? "image/png" : "image/jpeg" })

/** The chapter's working folder for the tools (kept out of the chapter's history). */
export function workFolder(chapter: string, ...parts: string[]) {
  const dir = path.join(chapter, ".director", ...parts)
  fs.mkdirSync(dir, { recursive: true })
  const ignore = path.join(chapter, ".director", ".gitignore")
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, "*\n")
  return dir
}

/** A scene's assets folder, made if missing. */
export function sceneAssets(chapter: string, scene: number) {
  const dir = path.join(sceneFolder(chapter, scene), "assets")
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** A file name the agent gave, made safe: letters, digits, dashes. */
export const safeName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "picture"

export interface Credit {
  file: string
  scene: number
  title: string
  author: string
  source: string
  licence: string
  url: string
  /** The pictures it was made from (a crop, a cut-out, a plate): their credits are its credits. */
  from?: string[]
}
const creditsFile = (chapter: string) => path.join(chapter, "credits.json")
export const readCredits = (chapter: string): Credit[] => (fs.existsSync(creditsFile(chapter)) ? JSON.parse(fs.readFileSync(creditsFile(chapter), "utf8")) : [])
export function addCredit(chapter: string, credit: Credit) {
  const list = readCredits(chapter).filter((c) => c.file !== credit.file)
  list.push(credit)
  saveText(creditsFile(chapter), JSON.stringify(list, null, 2) + "\n")
}

export interface Spend {
  time: string
  generator: string
  model: string
  images: number
  dollars: number
  scene?: number
}
const spendFile = (chapter: string) => path.join(workFolder(chapter), "spend.jsonl")
export function addSpend(chapter: string, s: Omit<Spend, "time">) {
  fs.appendFileSync(spendFile(chapter), JSON.stringify({ time: new Date().toISOString(), ...s }) + "\n")
}
export function readSpend(chapter: string): Spend[] {
  const file = path.join(chapter, ".director", "spend.jsonl")
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Spend) : []
}
