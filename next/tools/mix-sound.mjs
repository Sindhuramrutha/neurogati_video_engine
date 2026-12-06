// The film's sound track, mixed straight from its sound root by HyperFrames' own mixer (6 Dec, the owner: "why after all
// the scenes are processed it takes a lot of time"): the same voices, music, sounds, volumes and automation, without a
// browser playing the whole film at one frame a second (20 to 30 minutes for a long chapter; this takes a minute or two).
//   node mix-sound.mjs <chapter folder> <sound root .html> <out .m4a> <seconds>
// Prints a JSON line { ok, failures } and exits 0 when the mix is whole.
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
