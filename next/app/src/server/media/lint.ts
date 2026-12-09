import { spawn } from "node:child_process"
import path from "node:path"
import { sceneFolder } from "../../../../engine/src/narration.ts"
import { repo } from "../../../../engine/src/places.ts"
import { programs } from "../../../../engine/src/platform.ts"
import { track } from "../../../../engine/src/processes.ts"

const BREAKS = new Set([
  "invalid_inline_script_syntax", "css_parse_error", "unbalanced_style_tags", "unclosed_tag_swallowed_element",
  "gsap_timeline_not_registered", "missing_timeline_registry", "timeline_id_mismatch", "gsap_loaded_after_use", "missing_gsap_script", "missing_gsap_plugin", "missing_three_script", "missing_lottie_script",
  "root_missing_composition_id", "root_missing_dimensions", "duplicate_composition_id", "missing_or_empty_sub_composition",
  "media_missing_src",
  "non_deterministic_code", "gsap_infinite_repeat",
])

interface Finding {
  code: string
  severity: string
  message: string
  fixHint?: string
  line?: number
}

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
