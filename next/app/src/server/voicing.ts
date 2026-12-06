// The voice, started by the app when the owner approves the scripts (plan item 27): every scene not yet spoken (or
// whose script changed since), several at once, as many as the machine holds (next/config/voice.json "parallel").
// Runs inside the app; its state is kept in memory and in <chapter>/.director/voice.json for the pages and tools.
import fs from "node:fs"
import path from "node:path"
import { scenes } from "../../../engine/src/chapter.ts"
import { writeRoot } from "../../../engine/src/root.ts"
import { closing } from "../../../engine/src/processes.ts"
import { voiced, voiceParallel, voiceScene } from "../../../engine/src/voice.ts"
import { readStops } from "../../../engine/src/stops.ts"
import { readPlan } from "../../../engine/src/plan.ts"
import { readIdentity } from "../../../engine/src/identity.ts"
import { agentIdle, tellDirector } from "./director/terminal.ts"
import { saveText } from "../../../engine/src/safe.ts"

interface Voicing {
  running: boolean
  started: string
  ended?: string
  done: number[]
  /** Built scenes moved to their new voice by code. */
  retimed?: number[]
  failed: { scene: number; error: string }[]
  waiting: number[]
  /** The scenes being spoken right now (taken off `waiting`; 23 Nov: without this they showed as "not spoken"). */
  speaking?: number[]
  /** Only these scenes, else every scene with an approved script. */
  only?: number[]
}

const now = new Map<string, Voicing>()
const file = (chapter: string) => path.join(chapter, ".director", "voice.json")

function save(chapter: string, v: Voicing) {
  fs.mkdirSync(path.dirname(file(chapter)), { recursive: true })
  saveText(file(chapter), JSON.stringify(v, null, 2) + "\n")
}

export function voicingState(chapter: string): Voicing | undefined {
  return now.get(chapter) ?? (fs.existsSync(file(chapter)) ? { ...(JSON.parse(fs.readFileSync(file(chapter), "utf8")) as Voicing), running: false } : undefined)
}

/** Voicing the app closed during (still "running" on disk) goes on when it opens again: the owner had approved the
 *  scripts, and its scenes would otherwise wait for ever. */
export function resumeVoicing(chapter: string) {
  if (now.has(chapter) || !fs.existsSync(file(chapter))) return
  const saved = JSON.parse(fs.readFileSync(file(chapter), "utf8")) as Voicing
  if (saved.running && !saved.ended) startVoicing(chapter, saved.only)
}

/** A builder that ended its turn to wait for the voice is told when its next scene is spoken (24 Nov: two Directors
 *  waited half an hour beside voices that were ready). */
async function wake(chapter: string, spoken?: number) {
  // where building has its own short conversations, one opens as soon as a few scenes are spoken (25 Nov: it was woken inside
  // the long conversation that wrote the words)
  if (readStops(chapter).look?.state === "approved") {
    if (agentIdle(chapter, 60_000)) {
      const moved = await import("./decide.ts").then((d) => d.voicesDone(chapter, true))
      // nothing new to build, only built scenes spoken again: told of each one, once (2 Dec: chapter 3 sat beside its new voices)
      if (!moved && spoken !== undefined && scenes(chapter).every((n) => built(chapter, n)) && !told.get(chapter)?.has(spoken)) {
        told.set(chapter, (told.get(chapter) ?? new Set()).add(spoken))
        tellDirector(chapter, `The new voice of scene ${spoken} is ready. Carry on.`)
      }
    }
    return // not enough spoken yet, or the Director works: the last voice opens it
  }
  // before any scene is built, the Director waits for the one it chose as its pilot, whichever it is (1 Dec: chapter 3's
  // pilot was scene 10, and it was woken only for scene 1): every scene spoken is said, once
  if (spoken !== undefined && !scenes(chapter).some((n) => built(chapter, n))) {
    if (agentIdle(chapter, 60_000) && !told.get(chapter)?.has(spoken)) {
      told.set(chapter, (told.get(chapter) ?? new Set()).add(spoken))
      const ready = scenes(chapter).filter((n) => voiced(chapter, n))
      tellDirector(chapter, `The voice of scene ${spoken} is ready (voiced so far: ${ready.join(", ")}). Carry on.`)
    }
    return
  }
  const next = scenes(chapter).find((n) => !fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, "scene.html")))
  // said once for a scene: every later voice of the chapter came through here too, and the same line reached a Director
  // fourteen times in one turn (26 Nov)
  if (next !== undefined && voiced(chapter, next) && agentIdle(chapter, 60_000) && woken.get(chapter) !== next) {
    woken.set(chapter, next)
    tellDirector(chapter, `The voice of scene ${next} is ready. Carry on building.`)
    return
  }
  // every scene built already and being spoken again (a chapter reworked to a new voice, 1 Dec: chapter 2 sat idle beside
  // four new voices it was waiting to rebuild on): an idle Director is told of each one, once
  if (spoken !== undefined && next === undefined && agentIdle(chapter, 60_000) && !told.get(chapter)?.has(spoken)) {
    told.set(chapter, (told.get(chapter) ?? new Set()).add(spoken))
    tellDirector(chapter, `The new voice of scene ${spoken} is ready. Carry on.`)
  }
}
const woken = new Map<string, number>()
const told = new Map<string, Set<number>>()

const built = (chapter: string, n: number) => fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, "scene.html"))

/** Speaks every scene that needs it (or those of `only`), in the background. Returns at once. */
export function startVoicing(chapter: string, only?: number[]) {
  const live = now.get(chapter)
  if (live?.running) {
    // speaking already: scenes whose words changed since join the queue, ahead of the built scenes spoken again (24 Nov: an approval during a revoicing was
    // taken for the revoicing itself, and the new words were never spoken)
    const more = scenes(chapter).filter(
      (n) => fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, "script.md")) && !voiced(chapter, n) && (!only || only.includes(n)) && !live.waiting.includes(n) && !live.speaking?.includes(n),
    )
    // in the scenes' order, the built ones (spoken again) after (1 Dec: scripts approved for later sections jumped the queue,
    // and the section being built waited behind them)
    live.waiting.push(...more)
    live.waiting.sort((a, b) => Number(built(chapter, a)) - Number(built(chapter, b)) || a - b)
    if (more.length) save(chapter, live)
    return live
  }
  const waiting = scenes(chapter).filter((n) => fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, "script.md")) && !voiced(chapter, n) && (!only || only.includes(n)))
  // the scenes already built: spoken again (a new voice, new pauses), their motion is moved to the words by code. The
  // scenes a builder waits for are spoken first
  const builtBefore = waiting.filter((n) => built(chapter, n))
  waiting.sort((a, b) => Number(builtBefore.includes(a)) - Number(builtBefore.includes(b)) || a - b)
  const v: Voicing = { running: true, started: new Date().toISOString(), done: [], failed: [], waiting: [...waiting], ...(only ? { only } : {}) }
  now.set(chapter, v)
  save(chapter, v)
  const worker = async () => {
    for (let n = v.waiting.shift(); n !== undefined && !closing(); n = v.waiting.shift()) {
      try {
        v.speaking = [...(v.speaking ?? []), n]
        save(chapter, v)
        const r = await voiceScene(chapter, n)
        v.done.push(n)
        if (r.retimed) v.retimed = [...(v.retimed ?? []), n]
        void wake(chapter, n)
      } catch (error) {
        if (closing()) return
        v.failed.push({ scene: n, error: error instanceof Error ? error.message : String(error) })
      }
      v.speaking = (v.speaking ?? []).filter((x) => x !== n)
      save(chapter, v)
    }
  }
  // a scene that failed with others speaking beside it (a graphics card out of memory, "device lost") is spoken
  // again on its own once the rest are done
  const again = async () => {
    for (const f of closing() ? [] : v.failed.splice(0)) {
      try {
        v.speaking = [...(v.speaking ?? []), f.scene]
        save(chapter, v)
        const r = await voiceScene(chapter, f.scene)
        v.done.push(f.scene)
        if (r.retimed) v.retimed = [...(v.retimed ?? []), f.scene]
      } catch (error) {
        v.failed.push({ scene: f.scene, error: error instanceof Error ? error.message : String(error) })
      }
      v.speaking = (v.speaking ?? []).filter((x) => x !== f.scene)
      save(chapter, v)
    }
  }
  void Promise.all(Array.from({ length: Math.max(1, Math.min(voiceParallel(readIdentity(chapter).voice.engine), waiting.length)) }, worker))
    .then(again)
    .then(async () => {
      if (closing()) return
      if (v.done.length) writeRoot(chapter) // the whole video's root composition now holds every voiced scene
      // the remake (22 Nov, the owner: "where can I remake the video with the new voice"): built scenes are moved to the
      // new voice by code and their sections' videos made again; only those code could not move (their words changed)
      // are for the Director to time
      const retime = builtBefore.filter((n) => v.done.includes(n) && !v.retimed?.includes(n))
      const moved = v.done.length ? await import("./decide.ts").then((d) => d.voicesDone(chapter)) : false
      if (retime.length && !moved) {
        const sections = readPlan(chapter)?.sections.filter((s) => s.scenes.some((x) => retime.includes(x.n))).map((s) => s.n) ?? []
        tellDirector(
          chapter,
          // their words changed, so the owner or the Director wanted something of them: never "change nothing else" (25 Nov: that
          // stopped a section's improvement half done)
          `The new words of scene${retime.length === 1 ? "" : "s"} ${retime.join(", ")} are spoken (section${sections.length === 1 ? "" : "s"} ${sections.join(", ")}); the old timings no longer fit. If you are already on ${retime.length === 1 ? "it" : "them"}, carry on as you are. Else take what was decided (the stop's words, plan/improve.md if it is there), time what stays to the new words, build what is new, look, then check_section and ask ${sections.length === 1 ? "the section's stop" : "the sections' stops"}.`,
        )
      }
    })
    .catch((e: Error) => v.failed.push({ scene: 0, error: e.message }))
    .finally(() => {
      if (closing()) return // it goes on when the app opens again (resumeVoicing)
      // always ended, so the chapter never shows "speaking" for ever
      v.running = false
      v.ended = new Date().toISOString()
      save(chapter, v)
      now.delete(chapter)
    })
  return v
}
