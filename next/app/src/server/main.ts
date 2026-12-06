// The app's local server: the pages (next/build/app/ui/) and a small API over the chapters on disk. Listens on this
// machine only. The desktop window (next/app/main.cjs) opens it; any browser can too: http://127.0.0.1:20130
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { repo } from "../../../engine/src/places.ts"
import { ensureDemo } from "../../../engine/src/demo.ts"
import { prepareDirector } from "../../../engine/src/director.ts"
import { settleThumbnail } from "../../../engine/src/thumbnail.ts"
import { liveRoot } from "../../../engine/src/root.ts"
import { action } from "./actions.ts"
import { chapterDetail, chapterPath, coursePath, listChapters, listCourses } from "./chapters.ts"
import { listProblems } from "./problems.ts"
import { versionInfo } from "./release.ts"
import { renderStatus } from "./video.ts"
import { openTerminal, reopenDirectors, resizeTerminal, typeKeys, watchTerminal } from "./director/terminal.ts"
import { WebSocketServer } from "ws"
import { agentsView } from "./director/agents.ts"
import { connection, identityFile, identityView } from "./identity.ts"
import { keysView } from "./keys.ts"
import { listSkills } from "../../../engine/src/skills.ts"
import { sampleFile } from "./samples.ts"
import { voiceCatalog } from "../../../engine/src/voices.ts"
import { mcp } from "./mcp.ts"
import { resumePreviews, tidyChapter } from "./video.ts"
import { liveScenes } from "./live.ts"
import { nights } from "./night.ts"
import { resumeVoicing } from "./voicing.ts"

/** What renders, voices and browsers leave in the project's own temporary folder (25 Nov: 1,258 folders), a day old. */
async function clearTemp() {
  const tmp = path.join(repo, ".rt", "tmp")
  if (!fs.existsSync(tmp)) return
  for (const f of fs.readdirSync(tmp)) {
    if (!/^(speak|spoken|hf-render|puppeteer_dev_chrome_profile|playwright)/.test(f)) continue
    const full = path.join(tmp, f)
    try {
      if (Date.now() - fs.statSync(full).mtimeMs > 24 * 3600_000) await fs.promises.rm(full, { recursive: true, force: true })
    } catch {
      /* still open somewhere: another time */
    }
  }
}

export const port = Number(process.env.APP_PORT ?? 20130)
const ui = path.join(import.meta.dirname, "ui")
const hyperframesPackages = path.join(repo, "next", "vendor", "hyperframes", "packages")

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webp": "image/webp",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".srt": "text/plain; charset=utf-8",
  ".vtt": "text/vtt; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".json": "application/json; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
  res.end(JSON.stringify(body))
}

/** A file, with byte ranges (videos seek by them). */
/** `name`: what the file is called when the owner saves it ("Save image as", a download), instead of "file" (6 Dec). */
function serveFile(req: http.IncomingMessage, res: http.ServerResponse, file: string, name?: string) {
  const size = fs.statSync(file).size
  const type = types[path.extname(file).toLowerCase()] ?? "application/octet-stream"
  if (name) res.setHeader("content-disposition", `inline; filename="${name.replace(/[^ -~]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`)
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "")
  if (range) {
    const start = range[1] ? Number(range[1]) : 0
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    res.writeHead(206, { "content-type": type, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes", "content-length": end - start + 1 })
    fs.createReadStream(file, { start, end }).pipe(res)
    return
  }
  res.writeHead(200, { "content-type": type, "content-length": size, "accept-ranges": "bytes" })
  fs.createReadStream(file).pipe(res)
}

export function startServer(): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    try {
      // this machine's pages only
      const host = (req.headers.host ?? "").split(":")[0]
      if (host !== "127.0.0.1" && host !== "localhost") return send(res, 403, { error: "this machine only" })
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      // the Director's tools: agents reach them through next/tools/mcp-bridge.mjs, which sends no Origin and posts JSON.
      // A web page always sends its Origin, and a page's plain-text post would otherwise reach the tools (21 Nov).
      if (req.method === "POST" && url.pathname === "/mcp") {
        if (req.headers.origin || !/^application\/json/i.test(req.headers["content-type"] ?? "")) return send(res, 403, { error: "the Director's tools are for its bridge only" })
        mcp(req, res, url.searchParams.get("chapter") ?? "").catch((error) => send(res, 400, { error: error instanceof Error ? error.message : String(error) }))
        return
      }
      if (req.method === "POST") {
        // actions: only from the app's own pages (a website in the same browser must not reach them)
        const origin = req.headers.origin
        if (origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) return send(res, 403, { error: "not from the app" })
        action(req, url.pathname, url.searchParams)
          .then((result) => send(res, 200, result ?? {}))
          .catch((error) => send(res, 400, { error: error instanceof Error ? error.message : String(error) }))
        return
      }
      if (url.pathname === "/api/chapters") return send(res, 200, listChapters())
      if (url.pathname === "/api/chapter") return send(res, 200, chapterDetail(url.searchParams.get("id") ?? ""))
      const id = url.searchParams.get("id") ?? ""
      const course = url.searchParams.get("course") ?? ""
      if (url.pathname === "/api/courses") return send(res, 200, listCourses())
      // what the Directors reported wrong with the app itself (Settings > Reported problems)
      if (url.pathname === "/api/problems") return send(res, 200, listProblems())
      // the film's render as it is now: what is drawn, what is left, the machine, the owner's limits (Video page)
      if (url.pathname === "/api/render/status") return void renderStatus(chapterPath(id)).then((s) => send(res, 200, s))
      // which version this is, and whether a newer release is out (Settings)
      if (url.pathname === "/api/version") return void versionInfo(url.searchParams.has("fresh")).then((v) => send(res, 200, v))
      if (url.pathname === "/api/identity") return send(res, 200, identityView(coursePath(course)))
      if (url.pathname === "/api/identity/file") return serveFile(req, res, identityFile(coursePath(course), url.searchParams.get("path") ?? ""))
      if (url.pathname === "/api/connect") return send(res, 200, connection(chapterPath(id)))
      if (url.pathname === "/api/keys") return send(res, 200, keysView())
      if (url.pathname === "/api/skills") return send(res, 200, listSkills())
      if (url.pathname === "/api/agents") {
        agentsView()
          .then((all) => send(res, 200, all))
          .catch((e: Error) => send(res, 400, { error: e.message }))
        return
      }
      if (url.pathname === "/api/voices") {
        voiceCatalog()
          .then((all) => send(res, 200, all))
          .catch((e: Error) => send(res, 400, { error: e.message }))
        return
      }
      if (url.pathname === "/api/voice/sample-file") return serveFile(req, res, sampleFile(url.searchParams.get("name") ?? ""))
      if (url.pathname === "/file") {
        // a file inside a chapter, never outside it
        const chapter = chapterPath(url.searchParams.get("id") ?? "")
        const file = path.resolve(chapter, url.searchParams.get("path") ?? "")
        if (!file.startsWith(chapter + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: "no such file" })
        const name = url.searchParams.get("name")?.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()
        return serveFile(req, res, file, name || undefined)
      }
      // Watch live (25 Nov): a scene played as it is now, with its voice, by HyperFrames' own player; nothing is rendered.
      //   /live/<course>/<chapter>/live-<n>.html     the scene's root, made as it is asked for; its files beside it
      if (url.pathname === "/api/live") return send(res, 200, liveScenes(chapterPath(url.searchParams.get("id") ?? "")))
      if (url.pathname === "/live-player.js") return serveFile(req, res, path.join(hyperframesPackages, "player", "dist", "hyperframes-player.global.js"))
      // an empty page for the app's own eyes (media/stage.ts)
      if (url.pathname === "/live-stage") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
        return res.end(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000;overflow:hidden"><script src="/live-player.js"></script></body>`)
      }
      if (url.pathname === "/live-runtime.js") return serveFile(req, res, path.join(hyperframesPackages, "core", "dist", "hyperframe.runtime.iife.js"))
      const live = /^\/live\/([^/]+)\/([^/]+)\/(.+)$/.exec(url.pathname)
      if (live) {
        const chapter = chapterPath(`courses/${decodeURIComponent(live[1]!)}/${decodeURIComponent(live[2]!)}`)
        // scenes name their files from the chapter's folder or from their own, as the render takes both; the player asks for the
        // first beside the scene, and for the second in the chapter's folder
        const asked = decodeURIComponent(live[3]!).replace(/^compositions\/[^/]+\/(?=(?:compositions|assets|source)\/)/, (own) => (fs.existsSync(path.join(chapter, decodeURIComponent(live[3]!))) ? own : ""))
        const of = /\/live-(\d+)\.html/.exec(req.headers.referer ?? "")?.[1]
        const own = of ? `compositions/scene-${of.padStart(2, "0")}/${asked}` : ""
        const rel = own && !fs.existsSync(path.join(chapter, asked)) && fs.existsSync(path.join(chapter, own)) ? own : asked
        const scene = /^live-(\d+)\.html$/.exec(rel)
        if (scene) {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
          return res.end(liveRoot(chapter, [Number(scene[1])]).replace("</head>", `<script src="/live-runtime.js"></script></head>`))
        }
        const file = path.resolve(chapter, rel)
        // the film's own files only: never the chapter's settings, its agents' files or its keys
        if (!/^(compositions|assets|source[\\/]pictures)[\\/]/.test(path.relative(chapter, file)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: "no such file" })
        res.setHeader("cache-control", "no-store")
        return serveFile(req, res, file)
      }
      // the pages: any other path is the app itself
      const asset = path.join(ui, path.normalize(url.pathname).replace(/^([/\\])+/, ""))
      const file = asset.startsWith(ui) && fs.existsSync(asset) && fs.statSync(asset).isFile() ? asset : path.join(ui, "index.html")
      return serveFile(req, res, file)
    } catch (error) {
      return send(res, 400, { error: error instanceof Error ? error.message : String(error) })
    }
  })
  // the chapter's terminal: its screen to the page and the owner's keys back, over a WebSocket (this machine's pages
  // only, as for every action)
  const sockets = new WebSocketServer({ noServer: true })
  server.on("upgrade", (req, socket, head) => {
    try {
      const host = (req.headers.host ?? "").split(":")[0]
      const origin = req.headers.origin
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      if ((host !== "127.0.0.1" && host !== "localhost") || (origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) || url.pathname !== "/api/terminal") {
        socket.destroy()
        return
      }
      const chapter = chapterPath(url.searchParams.get("id") ?? "")
      sockets.handleUpgrade(req, socket, head, (ws) => {
        // the page opening is the terminal opening: a PowerShell in the chapter's folder, kept while the app runs
        openTerminal(chapter)
        const stop = watchTerminal(chapter, (data) => ws.readyState === ws.OPEN && ws.send(data))
        ws.on("message", (raw) => {
          try {
            const m = JSON.parse(String(raw)) as { type: "keys"; data: string } | { type: "size"; cols: number; rows: number }
            if (m.type === "keys") typeKeys(chapter, m.data)
            else if (m.type === "size") resizeTerminal(chapter, m.cols, m.rows)
          } catch {
            /* not a message of ours */
          }
        })
        ws.on("close", stop)
      })
    } catch {
      socket.destroy()
    }
  })
  // the test-demo course (shipped with the app) made where it is missing; then every chapter's folder made ready for
  // its Director (the briefs follow the app)
  // a chapter that cannot be made ready is reported, never stops the app (one bad folder stopped it from starting)
  for (const c of listChapters()) {
    try {
      const chapter = chapterPath(c.id)
      prepareDirector(chapter)
      settleThumbnail(chapter) // its thumbnail under the chapter's own name (6 Dec: thumbnail.png said nothing)
      tidyChapter(chapter) // what the app left when it last closed mid-job
      resumeVoicing(chapter)
    } catch (e) {
      console.error(`chapter ${c.id}: ${(e as Error).message}`)
    }
  }
  resumePreviews(listChapters().map((c) => chapterPath(c.id)))
  void reopenDirectors(listChapters().map((c) => chapterPath(c.id)))
  nights()
  void clearTemp()
  void ensureDemo().catch((e: Error) => console.error(`the test-demo course: ${e.message}`))
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => resolve(server))
  })
}

// run directly (the browser version): node next/build/app/server.js
if (process.argv[1] && /server\.js$/.test(process.argv[1])) {
  await startServer()
  console.log(`the app: http://127.0.0.1:${port}`)
}
