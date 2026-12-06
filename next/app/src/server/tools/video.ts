// The tools for the whole video: the render, and the owner's notes.
import { readStops } from "../../../../engine/src/stops.ts"
import { readPlan } from "../../../../engine/src/plan.ts"
import { readNotes, renderState, resolveNote, startPreview, startRender } from "../video.ts"
import { wasChecked } from "../checked.ts"
import { schema, type Tool } from "./kit.ts"

export const videoTools: Tool[] = [
  {
    name: "check_section",
    description:
      "A section looked through for what is broken, when its scenes are all built: drawn a frame a second in the background, then the app writes here what it found, if anything: a scene that will not play as written, a line that cannot be read, a frame with nothing on it. Faults only, not a judgement and not a list to satisfy: how good the section is, you judge by looking, against the chapter's standard (look_at_standard). Once a section (again after the owner has spoken about it). Then ask its stop (ask_stop \"section-N\"). The owner watches the section live, as it is: no video is made for that.",
    input: schema({ section: { type: "integer" } }),
    run(chapter, a) {
      const n = Number(a.section)
      if (wasChecked(chapter, n)) return `Section ${n} has been looked through already. Mend what you know is broken, look at each mended moment (look_at_scene), then ask its stop.`
      const r = startPreview(chapter, n, "director")
      return `Looking through section ${n}${"seconds" in r ? ` (${r.seconds} s of film)` : ""}. The app writes here what is broken, if anything; ask the section's stop after that.`
    },
  },
  {
    name: "render",
    description: 'Renders the whole video in the background (the course intro, every spoken scene, the outro, the music), then makes the hand-over: subtitles, chapter marks, transcript, credits. "delivery" for the real video, once every section is approved; "draft" for a quick look. render_status follows it.',
    input: schema({ quality: { type: "string", enum: ["draft", "delivery"] } }, ["quality"]),
    run(chapter, a) {
      const quality = (a.quality as "draft" | "delivery") ?? "delivery"
      if (quality === "delivery") {
        const stops = readStops(chapter)
        const open = (readPlan(chapter)?.sections ?? []).filter((s) => stops[`section-${s.n}`]?.state !== "approved").map((s) => s.n)
        if (open.length) throw new Error(`the owner has not approved section(s) ${open.join(", ")} yet: render a draft, or ask_stop first`)
      }
      const r = startRender(chapter, quality)
      return `The render started (${quality}): ${r.file}. The owner watches it in the app when it is done.`
    },
  },
  {
    name: "render_status",
    description: "The last render: running, done (its file and the hand-over), or failed (why).",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run(chapter) {
      const r = renderState(chapter)
      if (!r) return "Nothing rendered yet."
      if (r.running) return `Rendering (${r.quality}) since ${r.started}: ${r.file}.`
      return r.error ? `The ${r.quality} render failed: ${r.error}` : `Rendered (${r.quality}): ${r.file}, with the hand-over in handover/.`
    },
  },
  {
    name: "list_notes",
    description: "The owner's notes, on a section or the whole video, each at a moment (its scene and the time in it). Carry each open one out in its scene, then resolve_note.",
    input: schema({ open_only: { type: "boolean" } }, ["open_only"]),
    annotations: { readOnlyHint: true },
    run(chapter, a) {
      const notes = readNotes(chapter).filter((n) => a.open_only === false || n.state === "open")
      if (!notes.length) return "No open notes."
      return notes
        .map((n) => `- ${n.id} [${n.state}] ${[n.section ? `section ${n.section}` : "", n.scene ? `scene ${n.scene} at ${n.sceneAt} s` : n.at !== undefined ? `at ${n.at.toFixed(1)} s` : ""].filter(Boolean).join(", ") || "the chapter"}: "${n.text}"${n.reply ? `  (done: ${n.reply})` : ""}`)
        .join("\n")
    },
  },
  {
    name: "resolve_note",
    description: "Marks one of the owner's notes done, with what was changed (the owner reads it in the app). Then render again when the notes are done.",
    input: schema({ note: { type: "string" }, what_changed: { type: "string" } }),
    run(chapter, a) {
      const n = resolveNote(chapter, String(a.note), String(a.what_changed))
      return `Done: note ${n.id}.`
    },
  },
]
