// The agents' eyes on a built scene (plan item 27): frames at every cue (just after the word that brings it) and
// across long holds, on one contact sheet, in seconds, from the scene played live (stage.ts; 25 Nov: until then through the whole chapter's root, 30 to 100 s a look). (The draft-video watcher, watch_scene, was removed on 21 Nov:
// it rendered a whole scene inside the Director's turn, 5 to 10 minutes of the agent waiting on a render, and its
// motion judge needed a Gemini key. Renders are the app's work, in the background: a section's preview.)
import fs from "node:fs"
import path from "node:path"
import { readCues, timeline } from "../../../../engine/src/root.ts"
import { sheet, workFolder } from "./common.ts"
import { stills } from "./stage.ts"

const id = (n: number) => `scene-${String(n).padStart(2, "0")}`

/** The scene's length and cues. */
function place(chapter: string, scene: number) {
  const at = timeline(chapter).find((t) => t.scene === scene)
  const cues = readCues(chapter, scene)
  if (!at || !cues) throw new Error(`${id(scene)} has no voice yet: it is spoken when the owner approves the scripts`)
  if (!fs.existsSync(path.join(chapter, "compositions", id(scene), "scene.html"))) throw new Error(`${id(scene)} has no scene.html yet`)
  return { length: at.length, cues }
}

/** A picture's cost to look at grows with its size: 25 Nov, a section's building spent 60% of its reading on pictures looked
 *  at large (about 7,000 tokens each). A sheet is 960 wide (about 1,200 tokens); one frame may be seen larger when asked. */
const TILE = 240

export async function lookAtScene(chapter: string, scene: number, at?: number[]) {
  const { length, cues } = place(chapter, scene)
  if (at?.length) {
    const out = workFolder(chapter, "looks", `${id(scene)}-at`)
    const frames = await stills(chapter, scene, at.map((t) => Math.max(0, Math.min(length - 0.1, t))), path.join(out, "frames"))
    const contact = await sheet(frames.map((f) => f.file), path.join(out, "sheet.jpg"), frames.length > 2 ? 4 : 1, frames.length > 2 ? TILE : 960)
    return { contact, legend: frames.map((f, i) => `${i + 1}. ${f.at.toFixed(1)} s`), frames: frames.map((f) => f.file) }
  }
  const marks: { at: number; label: string }[] = [{ at: 0.4, label: "the scene opens" }]
  for (const [name, t] of Object.entries(cues.cues).sort((a, b) => a[1] - b[1])) marks.push({ at: Math.min(length - 0.2, t + 0.6), label: `cue {${name}}` })
  marks.push({ at: Math.max(0.5, cues.duration - 0.3), label: "the last words" })
  // long holds get a look in their middle too
  const sorted = [...marks].sort((a, b) => a.at - b.at)
  for (let i = 1; i < sorted.length; i++) if (sorted[i]!.at - sorted[i - 1]!.at > 14) marks.push({ at: (sorted[i]!.at + sorted[i - 1]!.at) / 2, label: "a long hold" })
  const chosen = marks.sort((a, b) => a.at - b.at).filter((m, i, all) => i === 0 || m.at - all[i - 1]!.at > 0.8).slice(0, 20)
  const out = workFolder(chapter, "looks", id(scene))
  const frames = await stills(chapter, scene, chosen.map((m) => m.at), path.join(out, "frames"))
  if (!frames.length) throw new Error("no frames came back from the snapshot")
  const contact = await sheet(frames.map((f) => f.file), path.join(out, "sheet.jpg"), 4, TILE)
  const legend = frames.map((f, i) => {
    const local = f.at
    const label = chosen.find((m) => Math.abs(m.at - local) < 0.05)?.label ?? ""
    return `${i + 1}. ${local.toFixed(1)} s into the scene${label ? `: ${label}` : ""}  (${path.relative(chapter, f.file).replaceAll("\\", "/")})`
  })
  return { contact, legend, frames: frames.map((f) => f.file) }
}
