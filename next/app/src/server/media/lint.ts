// What stops a scene playing, read from its code (27 Nov): HyperFrames' own static lint (no browser, about three seconds),
// through the gate, which lets it straight through. Only the kinds that break a scene are told: the lint knows 150 kinds
// of finding, most of them advice (chapters 1 and 9, 70 scenes that render well, have none; a finding like "root styled
// by its class" renders correctly). Advice told as faults is a checklist, and a checklist is what made Directors loop.
import { spawn } from "node:child_process"
import path from "node:path"
import { sceneFolder } from "../../../../engine/src/narration.ts"
import { repo } from "../../../../engine/src/places.ts"
import { programs } from "../../../../engine/src/platform.ts"
import { track } from "../../../../engine/src/processes.ts"

/** The findings that mean the scene will not play, or not as it is written. */
const BREAKS = new Set([
  // its code cannot be read
  "invalid_inline_script_syntax", "css_parse_error", "unbalanced_style_tags", "unclosed_tag_swallowed_element",
  // it has no timeline the player can drive
  "gsap_timeline_not_registered", "missing_timeline_registry", "timeline_id_mismatch", "gsap_loaded_after_use", "missing_gsap_script", "missing_gsap_plugin", "missing_three_script", "missing_lottie_script",
  // the player cannot place it
  "root_missing_composition_id", "root_missing_dimensions", "duplicate_composition_id", "missing_or_empty_sub_composition",
  // (files that are not there are not asked of the lint: it looks for them from the project's root file, which a
  // chapter does not have until its first check, and called real pictures missing. The scene as it plays says which
  // file truly fails to load: stage.ts)
  "media_missing_src",
  // a frame drawn twice would differ: the film cannot be rendered true
  "non_deterministic_code", "gsap_infinite_repeat",
])

interface Finding {
  code: string
  severity: string
  message: string
  fixHint?: string
  line?: number
}

/** What stops this scene playing, in words (empty: nothing does, or the lint could not be run: it never blocks work). */
export function breaksOf(chapter: string, scene: number): Promise<string[]> {
  const file = path.join(sceneFolder(chapter, scene), "scene.html")
  return new Promise((resolve) => {
    let out = ""
    const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" }
    delete env.ELECTRON_RUN_AS_NODE
    const child = track(spawn(programs.node, [path.join(repo, "next", "tools", "hyperframes-gate.mjs"), "lint", file, "--json"], { cwd: chapter, windowsHide: true, env }))
    const late = setTimeout(() => child.kill(), 30_000)
    child.stdout!.on("data", (d: Buffer) => (out += d.toString()))
    child.on("error", () => resolve([]))
    child.on("exit", () => {
      clearTimeout(late)
      try {
        const found = (JSON.parse(out.slice(out.indexOf("{"))) as { findings: Finding[] }).findings
        resolve(found.filter((f) => f.severity === "error" && BREAKS.has(f.code)).map((f) => `${f.message.split(". ")[0]}${f.line ? ` (scene.html, line ${f.line})` : ""}${f.fixHint ? `. ${f.fixHint.split(". ")[0]}` : ""}`))
      } catch {
        resolve([])
      }
    })
  })
}
