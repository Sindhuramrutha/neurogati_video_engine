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
  retimed?: number[]
  failed: { scene: number; error: string }[]
  waiting: number[]
  speaking?: number[]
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

export function resumeVoicing(chapter: string) {
  if (now.has(chapter) || !fs.existsSync(file(chapter))) return
  const saved = JSON.parse(fs.readFileSync(file(chapter), "utf8")) as Voicing
  if (saved.running && !saved.ended) startVoicing(chapter, saved.only)
}

async function wake(chapter: string, spoken?: number) {
  if (readStops(chapter).look?.state === "approved") {
    if (agentIdle(chapter, 60_000)) {
      const moved = await import("./decide.ts").then((d) => d.voicesDone(chapter, true))
      if (!moved && spoken !== undefined && scenes(chapter).every((n) => built(chapter, n)) && !told.get(chapter)?.has(spoken)) {
        told.set(chapter, (told.get(chapter) ?? new Set()).add(spoken))
        tellDirector(chapter, `The new voice of scene ${spoken} is ready. Carry on.`)
      }
    }
    return
  }
  if (spoken !== undefined && !scenes(chapter).some((n) => built(chapter, n))) {
    if (agentIdle(chapter, 60_000) && !told.get(chapter)?.has(spoken)) {
      told.set(chapter, (told.get(chapter) ?? new Set()).add(spoken))
      const ready = scenes(chapter).filter((n) => voiced(chapter, n))
      tellDirector(chapter, `The voice of scene ${spoken} is ready (voiced so far: ${ready.join(", ")}). Carry on.`)
    }
    return
  }
  const next = scenes(chapter).find((n) => !fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, "scene.html")))
  if (next !== undefined && voiced(chapter, next) && agentIdle(chapter, 60_000) && woken.get(chapter) !== next) {
    woken.set(chapter, next)
    tellDirector(chapter, `The voice of scene ${next} is ready. Carry on building.`)
    return
  }
  if (spoken !== undefined && next === undefined && agentIdle(chapter, 60_000) && !told.get(chapter)?.has(spoken)) {
    told.set(chapter, (told.get(chapter) ?? new Set()).add(spoken))
    tellDirector(chapter, `The new voice of scene ${spoken} is ready. Carry on.`)
  }
}
const woken = new Map<string, number>()
const told = new Map<string, Set<number>>()

const built = (chapter: string, n: number) => fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, "scene.html"))

export function startVoicing(chapter: string, only?: number[]) {
  const live = now.get(chapter)
  if (live?.running) {
    const more = scenes(chapter).filter(
      (n) => fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, "script.md")) && !voiced(chapter, n) && (!only || only.includes(n)) && !live.waiting.includes(n) && !live.speaking?.includes(n),
    )
    live.waiting.push(...more)
    live.waiting.sort((a, b) => Number(built(chapter, a)) - Number(built(chapter, b)) || a - b)
    if (more.length) save(chapter, live)
    return live
  }
  const waiting = scenes(chapter).filter((n) => fs.existsSync(path.join(chapter, "compositions", `scene-${String(n).padStart(2, "0")}`, "script.md")) && !voiced(chapter, n) && (!only || only.includes(n)))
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
      if (v.done.length) writeRoot(chapter)
      const retime = builtBefore.filter((n) => v.done.includes(n) && !v.retimed?.includes(n))
      const moved = v.done.length ? await import("./decide.ts").then((d) => d.voicesDone(chapter)) : false
      if (retime.length && !moved) {
        const sections = readPlan(chapter)?.sections.filter((s) => s.scenes.some((x) => retime.includes(x.n))).map((s) => s.n) ?? []
        tellDirector(
          chapter,
          `The new words of scene${retime.length === 1 ? "" : "s"} ${retime.join(", ")} are spoken (section${sections.length === 1 ? "" : "s"} ${sections.join(", ")}); the old timings no longer fit. If you are already on ${retime.length === 1 ? "it" : "them"}, carry on as you are. Else take what was decided (the stop's words, plan/improve.md if it is there), time what stays to the new words, build what is new, look, then check_section and ask ${sections.length === 1 ? "the section's stop" : "the sections' stops"}.`,
        )
      }
    })
    .catch((e: Error) => v.failed.push({ scene: 0, error: e.message }))
    .finally(() => {
      if (closing()) return
      v.running = false
      v.ended = new Date().toISOString()
      save(chapter, v)
      now.delete(chapter)
    })
  return v
}
