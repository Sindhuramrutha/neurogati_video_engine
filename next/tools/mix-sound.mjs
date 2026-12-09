import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const [chapter, rootFile, out, seconds] = process.argv.slice(2)
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")
const engine = await import(pathToFileURL(path.join(repo, "next", "vendor", "hyperframes", "packages", "engine", "dist", "index.js")).href)

const html = fs.readFileSync(rootFile, "utf8")
const elements = engine.parseAudioElements(html)
const work = path.join(path.dirname(out), `.mix-${process.pid}`)
try {
  const r = await engine.processCompositionAudio(elements, chapter, work, out, Number(seconds), undefined, { masterFxChain: engine.parseMasterFxChain(html) })
  const failures = (r.failures ?? []).map((f) => `${f.stage ?? ""} ${f.reason ?? ""} ${String(f.detail ?? "").slice(0, 300)}`.trim())
  const ok = !!r.success && fs.existsSync(out)
  process.stdout.write(JSON.stringify({ ok, elements: elements.length, failures, error: r.error }) + "\n")
  process.exit(ok ? 0 : 1)
} catch (e) {
  process.stdout.write(JSON.stringify({ ok: false, error: String(e?.message ?? e) }) + "\n")
  process.exit(1)
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
