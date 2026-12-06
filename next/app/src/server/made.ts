// What a video was made from (24 Nov, the owner: "don't remove the old video while the new one is being made: keep the
// older version there, with a big bold message"). Beside each video, a record: when it was started, its scenes, their
// lengths, cues and words as they were. From it: whether the scenes changed since and what did, and where a moment of
// an older version is (its voice's times are no longer the scenes').
import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "../../../engine/src/narration.ts"
import { spokenNow, type Spoken } from "../../../engine/src/retime.ts"
import { readCues, slot } from "../../../engine/src/root.ts"
import { saveText } from "../../../engine/src/safe.ts"

export interface Made {
  /** When it was started: a change after that is not in it. */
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

/** A video and its record, moved or removed together. */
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

/** What changed in these scenes since the video was started; nothing: it is up to date. */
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
    // the moment its voice is made, a built scene is moved to it by code: that is the voice's change, not the picture's
    const other = (names: string[]) => Math.max(...names.map(f)) > Math.max(since, spoken > since ? spoken + 5000 : 0)
    if (other(["scene.html", "scene.css", "scene.js", "backgrounds.json"])) picture.push(n)
    if (other(["sounds.json"])) sound.push(n)
  }
  const added = made ? scenes.filter((n) => !made.scenes.some((s) => s.scene === n)) : []
  const there = (n: number) => !added.includes(n)
  return [...some("the voice", voice.filter(there)), ...some("the picture", picture.filter(there)), ...some("the sounds", sound.filter(there)), ...(added.length ? [`scene${added.length === 1 ? "" : "s"} ${added.join(", ")} added`] : [])]
}

/** The scenes of a video as they are in it: from its record; without one (made before 24 Nov), from what each scene was
 *  built to when its voice was made again since, else as it is now. */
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
