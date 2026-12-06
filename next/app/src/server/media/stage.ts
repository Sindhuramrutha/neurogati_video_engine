// A scene opened as the owner watches it live (main.ts /live), in the renderer's own browser, on the processor only, to be looked
// at by code (25 Nov): a still picture of any moment in a second or two, and the facts no eye sees: every piece of writing, how
// long it can be read, in which typeface, whether it is cut off (facts.ts). A few scenes at a time; the browser closes when
// nobody has used it for a while.
import { createRequire } from "node:module"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { chapterId } from "../../../../engine/src/director.ts"
import { repo } from "../../../../engine/src/places.ts"
import { windows } from "../../../../engine/src/platform.ts"
import { chrome } from "./common.ts"

/* as much of puppeteer as is used here (HyperFrames' own copy: the app has none) */
interface Page {
  goto(url: string): Promise<unknown>
  evaluate<A extends unknown[], R>(f: (...a: A) => R | Promise<R>, ...a: A): Promise<R>
  evaluateOnNewDocument(f: string): Promise<unknown>
  setViewport(v: { width: number; height: number }): Promise<void>
  waitForFunction(f: string, o: { timeout: number }): Promise<unknown>
  waitForNetworkIdle(o: { idleTime: number; timeout: number }): Promise<void>
  screenshot(o: { path: string; type: "jpeg"; quality: number }): Promise<unknown>
  close(): Promise<void>
  on(event: "pageerror", f: (e: unknown) => void): void
  on(event: "response", f: (r: { status(): number; url(): string }) => void): void
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
  connected: boolean
}
const hf = path.join(repo, "next", "vendor", "hyperframes")
function puppeteer() {
  for (const p of ["packages/engine", "packages/cli", "."])
    for (const name of ["puppeteer-core", "puppeteer"])
      try {
        const found = createRequire(path.join(hf, p, "package.json"))(name) as { default?: unknown }
        return (found.default ?? found) as { launch(o: unknown): Promise<Browser> }
      } catch {
        /* the next place */
      }
  throw new Error("the renderer's browser driver is not here: run the installer again")
}

let browser: Promise<Browser> | undefined
let live: Browser | undefined
let users = 0
let timer: ReturnType<typeof setTimeout> | undefined
const MOST = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 3)))
const waiting: (() => void)[] = []

async function enter() {
  if (users >= MOST || (users > 0 && os.freemem() < 1.6 * 2 ** 30)) await new Promise<void>((go) => waiting.push(go))
  users++
  clearTimeout(timer)
  // one browser for all, opened by the first who comes: no await between asking and opening (25 Nov: three came at once, each
  // opened its own, and two were never closed)
  if (!browser || live?.connected === false) {
    live = undefined
    const opening = puppeteer().launch({
      executablePath: chrome(),
      headless: true,
      // the processor only: no graphics card is opened (tools/hyperframes-gate.mjs)
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing", "--disable-gpu-process-for-dx12-info-collection", "--mute-audio", ...(process.env.CI ? ["--no-sandbox"] : [])],
      env: { ...process.env, ...(windows ? { VK_LOADER_DRIVERS_SELECT: "*swiftshader*", VK_LOADER_LAYERS_DISABLE: "~implicit~", DISABLE_LAYER_NV_OPTIMUS_1: "1" } : {}) },
    })
    browser = opening
    opening.then(
      (b) => (live = b),
      () => browser === opening && (browser = undefined),
    )
  }
  return browser
}
function leave() {
  users--
  waiting.shift()?.()
  if (!users)
    timer = setTimeout(() => {
      void browser?.then((b) => b.close()).catch(() => undefined)
      browser = live = undefined
    }, 60_000)
}
process.once("exit", () => void browser?.then((b) => b.close()).catch(() => undefined))

export interface Stage {
  /** Goes to a second of the scene and lets it draw. */
  go(t: number): Promise<void>
  /** A picture of it now, 960 wide. */
  shot(file: string): Promise<void>
  page: Page
}

const port = () => Number(process.env.APP_PORT ?? 20130)

/** What went wrong while each scene last played here ("<chapter>|<scene>"): errors its code threw, files it could not load,
 *  a timeline it never registered. Empty when it played clean. */
export const playing = new Map<string, string[]>()

/** Opens a scene, gives it to `work`, closes it. `before`: a script run in its page first (the recorder of facts.ts). */
export async function onStage<T>(chapter: string, scene: number, work: (s: Stage) => Promise<T>, before?: string): Promise<T> {
  const b = await enter().catch((e: unknown) => (leave(), Promise.reject(e)))
  let page: Page | undefined
  try {
    const p = (page = await b.newPage())
    await p.setViewport({ width: 960, height: 540 })
    // what goes wrong while the scene really plays is the truth about it (28 Nov: the static lint reads scene.html only,
    // not the scene.js a Director writes): an error thrown by its code, a file of its own that is not there
    const wrong: string[] = []
    const mine = `/live/${chapterId(chapter).split("/").slice(1).map(encodeURIComponent).join("/")}/`
    const note = (s: string) => void (wrong.length < 12 && !wrong.includes(s) && wrong.push(s))
    p.on("pageerror", (e) => note(`its code stops with an error: ${String((e as Error)?.message ?? e).split("\n")[0]!.slice(0, 220)}`))
    p.on("response", (r) => {
      if (r.status() >= 400 && r.url().includes(mine)) note(`a file it loads is not there (${r.status()}): ${decodeURIComponent(r.url().split(mine)[1] ?? r.url()).split("?")[0]}`)
    })
    playing.set(`${chapter}|${scene}`, wrong)
    if (before) await p.evaluateOnNewDocument(before)
    await p.goto(`http://127.0.0.1:${port()}/live-stage`)
    await p.evaluate(
      (src: string) => {
        const e = document.createElement("hyperframes-player")
        // neither of the player's own loading cards is ever in a picture (27 Nov: its "loading assets" card, a cyan-green
        // mark at the centre, was in the Director's first frames; four Directors reported it as something in their scene)
        for (const [k, v] of Object.entries({ src, "no-load-timeout": "", muted: "", "shader-loading": "none", "assets-loading-ui": "none" })) e.setAttribute(k, v)
        e.style.cssText = "display:block;width:960px;height:540px"
        document.body.append(e)
      },
      `/live/${chapterId(chapter).split("/").slice(1).map(encodeURIComponent).join("/")}/live-${scene}.html`,
    )
    await p.waitForFunction("document.querySelector('hyperframes-player')?.ready", { timeout: 90_000 })
    await p.waitForNetworkIdle({ idleTime: 500, timeout: 20_000 }).catch(() => undefined)
    const go = (t: number) =>
      p.evaluate(async (to: number) => {
        const e = document.querySelector("hyperframes-player") as HTMLElement & { seek(t: number): void; currentTime: number; iframeElement: HTMLIFrameElement }
        const w = e.iframeElement.contentWindow!
        const frame = () => new Promise<void>((r) => w.requestAnimationFrame(() => r()))
        // a moment beside it first: what draws only when time moves draws again
        e.seek(to + 0.03)
        await frame()
        e.seek(to)
        for (let i = 0; i < 40 && Math.abs(e.currentTime - to) > 0.05; i++) await frame()
        // what it is still loading is in before the look (two seconds at most: a picture that never comes is not waited for)
        for (let i = 0; i < 120 && e.hasAttribute("assets-loading"); i++) await frame()
        await frame()
        await frame()
      }, t)
    // its pictures and typefaces in, before anything is looked at
    await go(0.1)
    await p.evaluate(async () => {
      const w = (document.querySelector("hyperframes-player") as HTMLElement & { iframeElement: HTMLIFrameElement }).iframeElement.contentWindow!
      await Promise.race([(w.document as Document).fonts.ready, new Promise((r) => setTimeout(r, 4000))])
    })
    return await work({ go, shot: async (file) => void (await p.screenshot({ path: file, type: "jpeg", quality: 88 })), page: p })
  } finally {
    await page?.close().catch(() => undefined)
    leave()
  }
}

/** In the page, before anything else: every WebGL surface a scene opens is counted (a browser keeps about sixteen on a
 *  page and silently empties the oldest: 25 Nov, a section of fifteen lost its grounds with only a console warning). */
const COUNT_SURFACES = `(() => {
  const get = HTMLCanvasElement.prototype.getContext, seen = new WeakSet()
  window.__surfaces = 0
  HTMLCanvasElement.prototype.getContext = function (kind) {
    const c = get.apply(this, arguments)
    if (c && /^(webgl|webgl2|experimental-webgl)$/.test(String(kind)) && !seen.has(this)) { seen.add(this); window.__surfaces++ }
    return c
  }
})()`
/** How many WebGL surfaces each scene opened, when it was last looked at ("<chapter>|<scene>"). */
export const surfaces = new Map<string, number>()

/** Pictures of a scene at these seconds (in time order): their files. */
export async function stills(chapter: string, scene: number, times: number[], out: string) {
  fs.rmSync(out, { recursive: true, force: true })
  fs.mkdirSync(out, { recursive: true })
  return onStage(
    chapter,
    scene,
    async (s) => {
      const files: { at: number; file: string }[] = []
      for (const at of [...times].sort((a, b) => a - b)) {
        await s.go(at)
        const file = path.join(out, `at-${at.toFixed(2)}.jpg`)
        await s.shot(file)
        files.push({ at, file })
      }
      const n = await s.page
        .evaluate(() => ((document.querySelector("hyperframes-player") as HTMLElement & { iframeElement: HTMLIFrameElement }).iframeElement.contentWindow as Window & { __surfaces?: number }).__surfaces ?? 0)
        .catch(() => 0)
      surfaces.set(`${chapter}|${scene}`, n)
      // the timeline the player drives: without it nothing in the scene moves, and the film would show its first frame
      const id = `scene-${String(scene).padStart(2, "0")}`
      const has = await s.page
        .evaluate((id: string) => {
          const w = (document.querySelector("hyperframes-player") as HTMLElement & { iframeElement: HTMLIFrameElement }).iframeElement.contentWindow as Window & { __timelines?: Record<string, unknown> }
          return Boolean(w.__timelines && w.__timelines[id])
        }, id)
        .catch(() => true)
      if (!has) playing.get(`${chapter}|${scene}`)?.push(`it registers no timeline as window.__timelines["${id}"]: the player has nothing to drive, and nothing in it will move`)
      return files
    },
    COUNT_SURFACES,
  )
}
