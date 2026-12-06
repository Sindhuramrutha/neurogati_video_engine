// The owner's words to the Director, from the app's pages (24 Nov, the owner: "type a message note and send it to the
// agent in the Director, which will automatically have the time stamp and section detail; show the actual details which
// will be sent"; and "where even is the approve button"). A note is kept (notes.json), the Director is told at once, or
// when an agent is next open; a decision at a stop the same.
import { shareOwnerWords } from "./studio.ts"
import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "../../../engine/src/narration.ts"
import { readPlan } from "../../../engine/src/plan.ts"
import { readCues, timeline } from "../../../engine/src/root.ts"
import { askAgain, decideStop, readStops, validStop } from "../../../engine/src/stops.ts"
import { decide } from "./decide.ts"
import { agentState, tellDirector } from "./director/terminal.ts"
import { addNote } from "./video.ts"

export interface Where {
  section?: number
  title?: string
  /** Seconds into the section's video, or the whole one. */
  at?: number
  scene?: number
  sceneTitle?: string
  sceneAt?: number
  /** The last cue before that moment, and what the voice is saying there. */
  cue?: string
  words?: string
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
const pad = (n: number) => String(n).padStart(2, "0")

/** What the voice says around a moment of a scene. */
function saying(chapter: string, scene: number, at: number) {
  const file = path.join(chapter, "assets", "voice", `scene-${pad(scene)}.words.json`)
  if (!fs.existsSync(file)) return undefined
  try {
    const { words } = JSON.parse(fs.readFileSync(file, "utf8")) as { words: { text: string; start_ms: number }[] }
    const near = words.filter((w) => w.start_ms >= (at - 2.5) * 1000 && w.start_ms <= (at + 2.5) * 1000).map((w) => w.text)
    return near.length ? near.join(" ") : undefined
  } catch {
    return undefined
  }
}

/** Where a moment is: in a section as it is now (the owner watches it live), or in the whole video. */
export function where(chapter: string, section?: number, at?: number): Where {
  const plan = readPlan(chapter)
  const sec = plan?.sections.find((s) => s.n === section)
  const out: Where = { ...(sec ? { section: sec.n, title: sec.title } : {}) }
  if (at === undefined) return out
  out.at = Math.round(at * 10) / 10
  let from = 0
  for (const t of timeline(chapter)) {
    if (sec && !sec.scenes.some((x) => x.n === t.scene)) continue
    const start = sec ? from : t.start
    from += t.length
    if (at < start || at >= start + t.length) continue
    out.scene = t.scene
    out.sceneAt = Math.round((at - start) * 10) / 10
    const title = plan?.sections.flatMap((s) => s.scenes).find((x) => x.n === t.scene)?.title
    if (title) out.sceneTitle = title
    if (!sec) {
      const holds = plan?.sections.find((s) => s.scenes.some((x) => x.n === t.scene))
      if (holds) Object.assign(out, { section: holds.n, title: holds.title })
    }
    const last = Object.entries(readCues(chapter, t.scene)?.cues ?? {}).filter(([, s]) => s <= out.sceneAt! + 0.05).sort((a, b) => b[1] - a[1])[0]
    if (last) out.cue = last[0]
    const words = saying(chapter, t.scene, out.sceneAt)
    if (words) out.words = words
    break
  }
  return out
}

/** The message a note becomes: what comes before the owner's words, and after them. */
export function message(w: Where, whole: boolean, id = "…") {
  const place = [
    w.section ? `section ${w.section}${w.title ? `, "${w.title}"` : ""}` : whole ? "the whole video" : "the chapter",
    w.at !== undefined ? `at ${clock(w.at)} of ${whole ? "the whole video" : "it"}` : "",
    w.scene ? `scene ${w.scene}${w.sceneTitle ? ` "${w.sceneTitle}"` : ""}, ${clock(w.sceneAt ?? 0)} (${w.sceneAt} s) into it${w.cue ? `, after its cue {${w.cue}}` : ""}` : "",
    w.words ? `the voice there: "${w.words}"` : "",
  ].filter(Boolean)
  return {
    before: `The owner's note (${id}) on ${place.join("; ")}:`,
    after: `Carry it out${w.scene ? " there, and wherever else the same thing is wrong" : ""}, then resolve_note ${id} with what you changed${w.section ? `, check section ${w.section} again and ask its stop` : ""}.`,
  }
}

/** Keeps the owner's note and gives it to the Director (and their words to the course's other Directors). A section it is on is no longer "ready": changes are asked. */
export function sendNote(chapter: string, text: string, section?: number, at?: number, whole = false) {
  if (!text.trim()) throw new Error("the note is empty")
  const w = where(chapter, section, at)
  const note = addNote(chapter, { text, ...w })
  const m = message(w, whole, note.id)
  const stop = w.section ? `section-${w.section}` : ""
  if (stop && validStop(stop) && readStops(chapter)[stop]) decideStop(chapter, stop, false, text.trim())
  shareOwnerWords(chapter, text, w.section ? `section ${w.section}` : undefined)
  const told = tellDirector(chapter, `${m.before} "${text.trim()}" ${m.after}`)
  return { note, told }
}

const what = (stop: string) => (stop === "plan" ? "the plan" : stop === "scripts" ? "the scripts" : stop === "look" ? "the look" : stop === "thumbnail" ? "the thumbnail" : `section ${stop.slice(8)}`)

/** The owner's decision at a stop, from the app's button. */
export function decideHere(chapter: string, stop: string, yes: boolean, words = "") {
  if (!validStop(stop)) throw new Error(`no such stop: ${stop}`)
  const said = words.trim()
  const r = decide(chapter, stop, yes, said)
  if (!yes) shareOwnerWords(chapter, said, what(stop))
  // Claude Code, when the look is approved, starts a new conversation for the building and is told its job there
  if (yes && stop === "look" && agentState(chapter).name === "Claude Code") return r
  const next = !yes
    ? `Make the changes, then ask the stop again.`
    : stop === "plan"
      ? "Carry on: the story, the lessons and the scripts."
      : stop === "look"
        ? "Carry on: the sections, one by one."
        : stop === "scripts"
        ? "The voice is being made. Carry on: the film map and the look."
        : stop === "thumbnail"
        ? "The thumbnail is done. Nothing more is asked: no render unless the owner asks for one. End your turn."
        : "Carry on with what is left (chapter_status)."
  tellDirector(chapter, `The owner ${yes ? "approved" : "asks changes to"} ${what(stop)}, in the app${said ? `: "${said}"` : ""}. It is recorded (do not call owner_decided). ${next}`)
  return r
}

/** An approval taken back: the stop waits for the owner again. */
export function takeBack(chapter: string, stop: string) {
  if (!validStop(stop)) throw new Error(`no such stop: ${stop}`)
  return askAgain(chapter, stop)
}
