import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { repo } from "../../../engine/src/places.ts"
import { readPlan } from "../../../engine/src/plan.ts"
import { readStops } from "../../../engine/src/stops.ts"
import { chapterPath, listChapters } from "./chapters.ts"
import { drawAhead, drawnAhead, idle } from "./pieces.ts"
import { renderState } from "./video.ts"

interface Night {
  on: boolean
  from: number
  to: number
  idleMinutes: number
}
const settings = () => (JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "render.json"), "utf8")) as { night: Night }).night

function free(n: Night) {
  const hour = new Date().getHours()
  if (!n.on || !(n.from > n.to ? hour >= n.from || hour < n.to : hour >= n.from && hour < n.to)) return false
  if (!process.versions.electron) return false
  try {
    const { powerMonitor } = createRequire(import.meta.url)("electron") as { powerMonitor?: { getSystemIdleTime(): number; isOnBatteryPower(): boolean } }
    return !!powerMonitor && !powerMonitor.isOnBatteryPower() && powerMonitor.getSystemIdleTime() >= n.idleMinutes * 60
  } catch {
    return false
  }
}

let busy = false
async function look() {
  if (busy || !free(settings()) || !idle()) return
  busy = true
  try {
    const chapters = listChapters()
    if (chapters.some((c) => c.voicing || c.agent.working)) return
    for (const c of chapters) {
      const chapter = chapterPath(c.id)
      if (renderState(chapter)?.running) continue
      const stops = readStops(chapter)
      for (const s of readPlan(chapter)?.sections ?? []) {
        if (stops[`section-${s.n}`]?.state !== "approved") continue
        const scenes = s.scenes.map((x) => x.n)
        if (drawnAhead(chapter, scenes)) continue
        const drawn = await drawAhead(chapter, scenes, () => free(settings()))
        if (drawn) console.log(`drawn ahead for the film: ${c.id} section ${s.n}, ${drawn} scene(s)`)
        if (!free(settings())) return
      }
    }
  } catch (e) {
    console.error(`drawing ahead: ${(e as Error).message}`)
  } finally {
    busy = false
  }
}

export const nights = () => void setInterval(() => void look(), 5 * 60_000).unref()
