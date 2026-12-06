// Proves an install works, end to end, with the app open: the pages answer, every sample was read, a scene renders, the
// voice speaks. Run by the install check on each system (.github/workflows/install.yml), and by anyone:
//   node next/tools/check-app.mjs
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const next = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const rt = path.join(next, "..", ".rt")
const windows = process.platform === "win32"
const electron = process.platform === "darwin" ? path.join(rt, "electron", "Electron.app", "Contents", "MacOS", "Electron") : path.join(rt, "electron", windows ? "electron.exe" : "electron")
const work = fs.mkdtempSync(path.join(os.tmpdir(), "explainer-check-"))
let bad = 0
const check = async (what, run) => {
  const t = Date.now()
  try {
    const said = await run()
    console.log(`ok    ${what}${said ? `: ${said}` : ""} (${((Date.now() - t) / 1000).toFixed(0)} s)`)
  } catch (e) {
    bad++
    console.log(`FAIL  ${what}: ${e.message}`)
  }
}
const run = (program, args, options = {}) => {
  const r = spawnSync(program, args, { encoding: "utf8", timeout: 15 * 60_000, ...options })
  if (r.status !== 0) throw new Error(`exit ${r.status ?? r.signal ?? r.error?.message}: ${`${r.stdout ?? ""}${r.stderr ?? ""}`.trim().slice(-900)}`)
  return r.stdout
}

await check("the app answers", async () => {
  const r = await fetch(`http://127.0.0.1:${process.env.APP_PORT ?? 20130}/`)
  if (!r.ok) throw new Error(`status ${r.status}`)
})
await check("the samples were read", async () => {
  const list = await (await fetch(`http://127.0.0.1:${process.env.APP_PORT ?? 20130}/api/chapters`)).json()
  const names = list.map((c) => c.name)
  if (!list.length) throw new Error("no chapter")
  return names.join(", ")
})
await check("a scene renders", () => {
  fs.writeFileSync(path.join(work, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script><style>body{margin:0;background:#dceaf7}#a{position:absolute;left:100px;top:400px;width:200px;height:200px;background:#3676c4}</style></head><body><div id="root" data-composition-id="main" data-start="0" data-duration="2" data-width="1920" data-height="1080"><div id="a" class="clip" data-start="0" data-duration="2" data-track-index="1"></div></div><script>window.__timelines=window.__timelines||{};const tl=gsap.timeline({paused:true});tl.to("#a",{x:1400,duration:2},0);window.__timelines["main"]=tl;</script></body></html>`)
  const out = path.join(work, "out.mp4")
  run(process.execPath, [path.join(next, "tools", "hyperframes-gate.mjs"), "render", work, "-o", out, "--quality", "draft", "--fps", "10", "--workers", "1", "--quiet"], { cwd: work })
  return `${Math.round(fs.statSync(out).size / 1024)} KB`
})
await check("the voice speaks (its model is fetched the first time)", () => {
  const job = { engine: "kokoro", voice: "af_heart", speed: 1, pauses: { sentence: 0.4, turn: 0.7, paragraph: 0.9 }, model: "", language: "en", text: path.join(work, "t.txt"), audio: path.join(work, "v.mp3"), words: path.join(work, "v.json") }
  fs.writeFileSync(job.text, "The sky is blue.\n\nThe evening is red.")
  fs.writeFileSync(path.join(work, "job.json"), JSON.stringify(job))
  const env = { ...process.env, ...(process.env.CI ? { VOICE_CPU: "1" } : {}) }
  delete env.ELECTRON_RUN_AS_NODE
  run(electron, [...(process.env.CI && process.platform === "linux" ? ["--no-sandbox"] : []), path.join(next, "tools", "speak.cjs"), path.join(work, "job.json")], { env })
  const { words, duration_ms } = JSON.parse(fs.readFileSync(job.words, "utf8"))
  if (words.length !== 8) throw new Error(`${words.length} words timed, 8 expected`)
  return `${(duration_ms / 1000).toFixed(1)} s, ${words.length} words`
})
fs.rmSync(work, { recursive: true, force: true })
console.log(bad ? `\n${bad} check(s) failed` : "\nThe install works.")
process.exit(bad ? 1 : 0)
