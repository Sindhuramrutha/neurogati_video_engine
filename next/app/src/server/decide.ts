import fs from "node:fs"
import path from "node:path"
import { decideStop, readStops, validStop, sectionPut } from "../../../engine/src/stops.ts"
import { commandFor, directorSettings, driverNamed, driverOf } from "./director/agents.ts"
import { agentState, buildJob, leftOpen, startAnew, tellDirector, wordsJob } from "./director/terminal.ts"
import { readPlan } from "../../../engine/src/plan.ts"
import { voiced } from "../../../engine/src/voice.ts"
import { mayHelp } from "../../../engine/src/sharing.ts"
import { startVoicing } from "./voicing.ts"

export function decide(chapter: string, stop: string, approved: boolean, words = "") {
  if (!validStop(stop)) throw new Error(`no such stop: ${stop} (plan, scripts, look, section-N or thumbnail)`)
  const decided = decideStop(chapter, stop, approved, words)
  const voicing = stop === "scripts" && approved ? startVoicing(chapter) : undefined
  if (stop === "look" && approved) newConversation(chapter)
  return { stop, ...decided, ...(voicing ? { voicing: `the voice started for ${voicing.waiting.length + voicing.done.length} scene(s)` } : {}) }
}

export function newConversation(chapter: string, enough = 0): boolean {
  const settings = directorSettings()
  const one = !settings.newConversation
  const stops = readStops(chapter)
  const has = (n: number, f: string) => fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, f))
  const next = readPlan(chapter)?.sections.find((s) => !sectionPut(stops, s.n))
  if (!next) return false
  const d = driverNamed(agentState(chapter).name ?? leftOpen(chapter) ?? "") ?? driverOf("claude")!
  if (!next.scenes.every((x) => has(x.n, "script.md"))) {
    if (enough || stops.look?.state !== "approved" || stops.scripts?.state !== "approved") return false
    if (one) tellDirector(chapter, `Section ${next.n} comes next: its story part, lesson notes, concepts and scripts, heard back once and mended, at the standard of the sections before; then ask the scripts stop.`)
    else void startAnew(chapter, commandFor(d, chapter, true), wordsJob(next.n)).catch(() => undefined)
    return true
  }
  const open = next.scenes.map((x) => x.n).filter((n) => !has(n, "review.md"))
  const spoken = open.filter((n) => voiced(chapter, n))
  if (open.length && spoken.length < Math.max(1, Math.min(enough, open.length))) return false
  const mine = one ? spoken : spoken.slice(0, Math.max(1, settings.scenesPerConversation || 4))
  const improving = fs.existsSync(path.join(chapter, "plan", "improve.md")) && stops[`section-${next.n}`]?.state === "changes"
  if (one) {
    if (told.get(chapter) === `${next.n}:${mine.join(",")}`) return false
    told.set(chapter, `${next.n}:${mine.join(",")}`)
    const help = mayHelp(chapter, `${next.title} ${next.scenes.map((x) => x.title).join(" ")}`)
    tellDirector(
      chapter,
      (mine.length
        ? `Section ${next.n} comes next. First look_at_standard: this section is made as well as the best of the chapter so far, each scene given what its idea needs, however far into the chapter it comes. Then its board, then scene${mine.length === 1 ? "" : "s"} ${mine.join(", ")}${mine.length < open.length ? ` (the rest when their voice is made)` : ""}, each looked at as it is built. Then check_section for what is broken, and ask its stop.`
        : `Section ${next.n}'s scenes are all built: look through them yourself against the chapter's standard (look_at_standard), check_section for what is broken, then ask its stop.`) + (help ? ` ${help.replaceAll("\n", " ")}` : ""),
    )
  } else void startAnew(chapter, commandFor(d, chapter, true), buildJob(next.n, mine, mine.length === open.length, improving)).catch(() => undefined)
  return true
}

const told = new Map<string, string>()
const later = new Map<string, ReturnType<typeof setInterval>>()
export function voicesDone(chapter: string, still = false): boolean {
  if (readStops(chapter).look?.state !== "approved") return false
  if (agentState(chapter).working) {
    if (!later.has(chapter) && !still)
      later.set(
        chapter,
        setInterval(() => {
          if (agentState(chapter).working) return
          clearInterval(later.get(chapter))
          later.delete(chapter)
          newConversation(chapter)
        }, 60_000),
      )
    return true
  }
  return newConversation(chapter, still ? Math.max(1, directorSettings().scenesPerConversation || 4) : 0)
}
