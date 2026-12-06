// Sound design (the owner chose it, 21 Nov): small sound effects on the moments that matter (a whoosh on a
// transition, a soft hit as something lands), placed by the Director per scene in compositions/scene-NN/sounds.json
// and mixed into the video by the app, under the voice. The library is HyperFrames' bundled set (Pixabay Content
// License: free, no attribution needed; credited anyway), read where the vendor tree keeps it.
//   sounds.json   [{ at, sound, volume? }]   at: a cue name or seconds into the scene
import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "./narration.ts"
import { repo } from "./places.ts"
import { readCues, slot } from "./root.ts"
import { saveText } from "./safe.ts"

export const soundLibrary = path.join(repo, "next", "vendor", "hyperframes", "skills", "media-use", "audio", "assets", "sfx")

export interface SoundInfo {
  name: string
  file: string
  seconds: number
  about: string
}
export interface Sound {
  at: string | number
  sound: string
  /** 0-0.4, relative to the voice (default 0.2: felt more than heard, never over the words; 21 Nov at 0.35 the
   *  effects and the music together made the sound uneasy). */
  volume?: number
}

/** The sounds there are, with their length and what each is for. */
export function sounds(): SoundInfo[] {
  const file = path.join(soundLibrary, "manifest.json")
  if (!fs.existsSync(file)) return []
  const m = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, { file: string; duration: number; description: string }>
  return Object.entries(m).map(([name, s]) => ({ name, file: s.file, seconds: s.duration, about: s.description }))
}

export const soundsFile = (chapter: string, scene: number) => path.join(sceneFolder(chapter, scene), "sounds.json")

export function readSounds(chapter: string, scene: number): Sound[] {
  const file = soundsFile(chapter, scene)
  if (!fs.existsSync(file)) return []
  try {
    const list = JSON.parse(fs.readFileSync(file, "utf8")) as Sound[]
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** Each sound's time in the scene and its file; throws with every problem at once. */
export function resolveSounds(chapter: string, scene: number, list: Sound[]) {
  const cues = readCues(chapter, scene)
  if (!cues) throw new Error(`scene ${scene} has no voice yet: its sounds are timed to its cues. Set them once voice_status says it is spoken`)
  const length = slot(cues)
  const lib = new Map(sounds().map((s) => [s.name, s]))
  const problems: string[] = []
  const out = list.map((s, i) => {
    const info = lib.get(s.sound)
    if (!info) problems.push(`sound ${i + 1}: no sound "${s.sound}" (list_sounds)`)
    let at = 0
    if (typeof s.at === "number" || /^\d+(\.\d+)?$/.test(String(s.at))) at = Number(s.at)
    else if (cues.cues[String(s.at)] !== undefined) at = cues.cues[String(s.at)]!
    else problems.push(`sound ${i + 1}: no cue {${s.at}} (the scene's cues: ${Object.keys(cues.cues).join(", ")})`)
    if (at < 0 || at >= length) problems.push(`sound ${i + 1}: ${at} s is outside the scene`)
    const volume = Math.min(0.4, Math.max(0.02, typeof s.volume === "number" ? s.volume : 0.2))
    return { at: Math.round(at * 100) / 100, sound: s.sound, volume, file: info?.file ?? "", seconds: Math.min(info?.seconds ?? 1, length - at) }
  })
  if (problems.length) throw new Error(problems.join("\n"))
  return out
}

export function saveSounds(chapter: string, scene: number, list: Sound[]) {
  const out = resolveSounds(chapter, scene, list)
  saveText(soundsFile(chapter, scene), JSON.stringify(list, null, 2) + "\n")
  return out
}

/** Copies the sounds a chapter uses into its assets/sounds/ (a composition loads files inside its own folder). */
export function shareSounds(chapter: string, files: string[]) {
  const to = path.join(chapter, "assets", "sounds")
  for (const f of new Set(files)) {
    const from = path.join(soundLibrary, f)
    if (!fs.existsSync(from)) continue
    fs.mkdirSync(to, { recursive: true })
    if (!fs.existsSync(path.join(to, f))) fs.copyFileSync(from, path.join(to, f))
  }
}
