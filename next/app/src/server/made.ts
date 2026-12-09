import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "../../../engine/src/narration.ts"
import { spokenNow, type Spoken } from "../../../engine/src/retime.ts"
import { readCues, slot } from "../../../engine/src/root.ts"
import { saveText } from "../../../engine/src/safe.ts"

export interface Made {
  from: string
  scenes: ({ scene: number } & Spoken)[]
}

const record = (video: string) => video.replace(/\.mp4$/, ".made.json")

export function takeRecord(chapter: string, video: string, scenes: number[]) {
  const list = scenes.flatMap((scene) => {
    const s = spokenNow(chapter, scene)
    return s ? [{ scene, ...s }] : []
  })
  saveText(record(video), JSON.stringify({ from: new Date().toISOString(), scenes: list } satisfies Made))
}

export function readRecord(video: string): Made | undefined {
  try {
    return JSON.parse(fs.readFileSync(record(video), "utf8")) as Made
  } catch {
    return undefined
  }
}

export function moveVideo(from: string, to: string) {
  fs.rmSync(to, { force: true })
  fs.renameSync(from, to)
  fs.rmSync(record(to), { force: true })
  if (fs.existsSync(record(from))) fs.renameSync(record(from), record(to))
}
export function removeVideo(video: string) {
  fs.rmSync(video, { force: true })
  fs.rmSync(record(video), { force: true })
}

const time = (file: string) => (fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0)
const some = (what: string, list: number[]) => (list.length ? [`${what} of scene${list.length === 1 ? "" : "s"} ${list.join(", ")}`] : [])

export function changedSince(chapter: string, video: string, scenes: number[]): string[] {
  const made = readRecord(video)
  const since = made ? Date.parse(made.from) : time(video)
  const voice: number[] = []
  const picture: number[] = []
  const sound: number[] = []
  for (const n of scenes) {
    const f = (name: string) => time(path.join(sceneFolder(chapter, n), name))
    const spoken = f("cues.json")
    if (spoken > since) voice.push(n)
    const other = (names: string[]) => Math.max(...names.map(f)) > Math.max(since, spoken > since ? spoken + 5000 : 0)
    if (other(["scene.html", "scene.css", "scene.js", "backgrounds.json"])) picture.push(n)
    if (other(["sounds.json"])) sound.push(n)
  }
  const added = made ? scenes.filter((n) => !made.scenes.some((s) => s.scene === n)) : []
  const there = (n: number) => !added.includes(n)
  return [...some("the voice", voice.filter(there)), ...some("the picture", picture.filter(there)), ...some("the sounds", sound.filter(there)), ...(added.length ? [`scene${added.length === 1 ? "" : "s"} ${added.join(", ")} added`] : [])]
}

export function scenesIn(chapter: string, video: string, scenes: number[]): ({ scene: number; length: number } & Partial<Spoken>)[] {
  const made = readRecord(video)
  if (made) return made.scenes
  const at = time(video)
  return scenes.flatMap((scene) => {
    const kept = path.join(sceneFolder(chapter, scene), "retime.json")
    if (time(path.join(sceneFolder(chapter, scene), "cues.json")) > at && fs.existsSync(kept)) return [{ scene, ...(JSON.parse(fs.readFileSync(kept, "utf8")) as Spoken) }]
    const cues = readCues(chapter, scene)
    return cues ? [{ scene, length: slot(cues), ...(spokenNow(chapter, scene) ?? {}) }] : []
  })
}
