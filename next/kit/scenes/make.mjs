// The app's scene-maker. Builds a chapter's scenes from a section's spec, timed by the voice's words.
//   node make.mjs <chapter folder> <spec file> [scene numbers ...]
// The Director calls it through its make_scenes tool. A spec is a module in the chapter (plan/scenes/section-N.mjs):
//   export const look = { ... }                      (optional: the course's fonts and inks, over look.mjs's)
//   export default function (kit) { return [ { n, plates, beats, extra(K) { ... } }, ... ] }
// kit holds the pieces (pieces.mjs) and K (in extra) the voice's clock (K.t("phrase")). README.md says it all.
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import { build } from "./build.mjs"
import { lookOf } from "./look.mjs"
import { pieces } from "./pieces.mjs"
import { Kit } from "./clock.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))

/** The paper the leaf and the sheets are made of, and leaf.js: into the chapter's compositions/_rig/ when it has none
 *  (a chapter's own, or its course's, is never replaced). */
export function bringPaper(chapter) {
  const to = path.join(chapter, "compositions", "_rig")
  fs.mkdirSync(to, { recursive: true })
  for (const f of fs.readdirSync(path.join(here, "paper"))) {
    if (!fs.existsSync(path.join(to, f))) fs.copyFileSync(path.join(here, "paper", f), path.join(to, f))
  }
}

export async function make(chapter, specFile, only = []) {
  chapter = path.resolve(chapter)
  const file = path.resolve(chapter, specFile)
  if (!fs.existsSync(file)) throw new Error(`no such spec: ${specFile}`)
  bringPaper(chapter)
  // a fresh copy of the spec every time (an edited spec is read again, not the one imported before)
  const mod = await import(pathToFileURL(file).href + `?t=${Date.now()}`)
  // the course's world for the scene-maker (its kit/look.json, add_to_world), under the spec's own
  const courseLook = path.join(path.dirname(chapter), "kit", "look.json")
  const look = lookOf({ ...(fs.existsSync(courseLook) ? JSON.parse(fs.readFileSync(courseLook, "utf8")) : {}), ...(mod.look ?? {}) })
  const kit = { ...pieces(chapter, look), Kit, look, chapter }
  const scenes = typeof mod.default === "function" ? await mod.default(kit) : mod.scenes
  if (!Array.isArray(scenes)) throw new Error(`${specFile} must export default (kit) => [scenes]`)
  const made = []
  for (const spec of scenes) {
    if (only.length && !only.includes(spec.n)) continue
    made.push([spec.n, build(chapter, spec, look)])
  }
  return made
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [chapter, spec, ...rest] = process.argv.slice(2)
  if (!chapter || !spec) {
    console.error("node make.mjs <chapter folder> <spec file> [scene numbers ...]")
    process.exit(2)
  }
  try {
    for (const [n, dur] of await make(chapter, spec, rest.map(Number))) console.log(`scene ${n}: ${dur.toFixed(1)} s`)
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
