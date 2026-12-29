import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { DEFAULT_PAUSES, readIdentity, type VoiceChoice } from "./identity.ts"
import { key, withKeys } from "./keys.ts"
import { cueTimes, readNarration, sceneFolder, timedWords, type Narration } from "./narration.ts"
import { repo } from "./places.ts"
import { programs } from "./platform.ts"
import { track } from "./processes.ts"
import { retime, spokenNow } from "./retime.ts"
import { engineOf, voiceModel } from "./voices.ts"
import { replaceFile, saveText } from "./safe.ts"
import { levelsOf, restPlace } from "./rests.ts"
import { recordedScene, recordedVoiceKey, recordingOf } from "./recording.ts"

export function languageOf(choice: VoiceChoice) {
  const name = engineOf(choice.engine)?.voices.find((v) => v.id === choice.voice)?.language ?? "English"
  return ({ Hindi: "hi", Telugu: "te" } as Record<string, string>)[name] ?? "en"
}

let spoken: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = spoken.then(work, work)
  spoken = mine.catch(() => {})
  return mine
}

export async function speak(choice: VoiceChoice, text: string, audio: string, wordsFile: string, quick = false) {
  const engine = engineOf(choice.engine)
  if (!engine) throw new Error(`no voice engine ${choice.engine}`)
  return engine.needs ? withKeys(engine.needs, () => speakOnce(choice, text, audio, wordsFile, quick)) : speakOnce(choice, text, audio, wordsFile, quick)
}
async function speakOnce(choice: VoiceChoice, text: string, audio: string, wordsFile: string, quick: boolean) {
  const engine = engineOf(choice.engine)!
  const secret = engine.needs ? key(engine.needs) : undefined
  if (engine.needs && !secret) throw new Error(`${engine.name} needs your key: Settings > Keys`)
  fs.mkdirSync(path.dirname(audio), { recursive: true })
  const textFile = `${audio}.txt`
  const jobFile = `${audio}.job.json`
  fs.writeFileSync(textFile, text)
  const pauses = { ...DEFAULT_PAUSES, ...choice.pauses }
  saveText(jobFile, JSON.stringify({ ...choice, pauses, model: voiceModel(choice.engine), language: languageOf(choice), text: textFile, audio, words: wordsFile }))
  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  if (secret) env.SPEAK_KEY = secret
  let err = ""
  const run = (cpu: boolean) =>
    new Promise<number | null>((resolve) => {
      err = ""
      const child = track(
        spawn(programs.electron, [path.join(repo, "next", "tools", "speak.cjs"), jobFile], {
          env: cpu ? { ...env, VOICE_CPU: "1" } : env,
          stdio: ["ignore", "ignore", "pipe"],
          windowsHide: true,
        }),
        quick ? 3 * 60_000 : 30 * 60_000,
      )
      child.stderr!.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-1500)))
      child.on("exit", resolve)
    })
  const local = !engine.needs && !quick
  const job = async () => {
    let status = await run(false)
    if (status !== 0 && !engine.needs) {
      await new Promise((r) => setTimeout(r, 3000))
      status = await run(false)
    }
    if (status !== 0 && !engine.needs && !quick) status = await run(true)
    return status
  }
  const status = await (local ? inTurn(job) : job())
  fs.rmSync(jobFile, { force: true })
  fs.rmSync(textFile, { force: true })
  if (status !== 0) fs.rmSync(`${audio}.parts`, { recursive: true, force: true })
  if (status !== 0) throw new Error(`the voice failed (${engine.name}): ${/FAILED ([^\n]+)/.exec(err)?.[1] ?? `exit ${status}`}`)
  return JSON.parse(fs.readFileSync(wordsFile, "utf8")) as Timed
}

export function mediaSeconds(file: string): number | undefined {
  const r = spawnSync(programs.ffmpeg, ["-hide_banner", "-i", file], { encoding: "utf8", windowsHide: true })
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.stderr ?? "")
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : undefined
}

interface Timed {
  duration_ms: number
  words: { text: string; start_ms: number; duration_ms?: number }[]
}

export function putRests(script: Narration, timed: Timed, audio: string, wordsFile: string) {
  const at = timedWords(script, timed.words)
  const merged = new Map<number, number>()
  for (const r of script.rests) merged.set(r.word, (merged.get(r.word) ?? 0) + r.seconds)
  const level = levelsOf(audio)
  const cuts = [...merged].map(([word, seconds]) => ({ word, seconds }))
    .filter((r) => r.word > 0 && r.word < at.length && at[r.word]! > 0)
    .flatMap((r) => {
      const next = timed.words[at[r.word]!]!
      const before = timed.words[at[r.word]! - 1]!
      const end = before.start_ms + (before.duration_ms ?? 0)
      // found in the sound: by the words' times alone the cut fell inside the next word
      const place = restPlace(level, before, next)
      if (place === undefined) return []
      return [{ word: at[r.word]!, ms: Math.round(r.seconds * 1000 - (next.start_ms - end)), at: place }]
    })
    .filter((c) => c.ms > 150)
    .sort((a, b) => a.word - b.word)
    .filter((c, i, all) => i === 0 || c.at > all[i - 1]!.at + 0.01)
  if (!cuts.length) return
  const edges = [0, ...cuts.map((c) => c.at)]
  const filter = edges.map((from, i) => `[0:a]atrim=start=${from.toFixed(3)}${cuts[i] ? `:end=${cuts[i]!.at.toFixed(3)}` : ""},asetpts=PTS-STARTPTS${cuts[i] ? `,apad=pad_dur=${cuts[i]!.ms}ms` : ""}[p${i}]`).join(";")
  const out = audio.replace(/\.mp3$/, ".rests.mp3")
  const r = spawnSync(programs.ffmpeg, ["-y", "-v", "error", "-i", audio, "-filter_complex", `${filter};${edges.map((_, i) => `[p${i}]`).join("")}concat=n=${edges.length}:v=0:a=1[a]`, "-map", "[a]", "-c:a", "libmp3lame", "-b:a", "160k", out], { encoding: "utf8", windowsHide: true })
  if (r.status !== 0) throw new Error(`the rests could not be put into the voice: ${(r.stderr ?? "").slice(-300)}`)
  replaceFile(out, audio)
  let k = 0
  let later = 0
  timed.words.forEach((w, i) => {
    for (; k < cuts.length && cuts[k]!.word <= i; k++) later += cuts[k]!.ms
    w.start_ms += later
  })
  timed.duration_ms += later
  saveText(wordsFile, JSON.stringify(timed))
}

export async function voiceScene(chapter: string, scene: number) {
  const before = fs.existsSync(path.join(sceneFolder(chapter, scene), "scene.html")) ? spokenNow(chapter, scene) : undefined
  const folder = sceneFolder(chapter, scene)
  const script = readNarration(path.join(folder, "script.md"))
  const name = `scene-${String(scene).padStart(2, "0")}`
  const voices = path.join(chapter, "assets", "voice")
  const audio = path.join(voices, `${name}.mp3`)
  const choice = readIdentity(chapter).voice
  const wordsFile = path.join(voices, `${name}.words.json`)
  const recording = recordingOf(chapter)
  const timed = recording ? recordedScene(chapter, scene, audio, wordsFile) : await speak(choice, script.spoken, audio, wordsFile)
  if (!recording && script.rests.length) putRests(script, timed, audio, wordsFile)
  const cues = cueTimes(script, timed.words)
  const duration = Math.round((mediaSeconds(audio) ?? timed.duration_ms / 1000) * 100) / 100
  const out = { audio: path.relative(chapter, audio).replaceAll("\\", "/"), duration, cues, voice: recording ? recordedVoiceKey(chapter, scene) : voiceKey(choice) }
  saveText(path.join(folder, "cues.json"), JSON.stringify(out, null, 2))
  return { ...out, retimed: before ? retime(chapter, scene, before) : undefined }
}

const VOICE_MEMORY: Record<string, { gpu: number; ram: number }> = {
  kokoro: { gpu: 1536, ram: 2048 },
  chatterbox: { gpu: 2600, ram: 4096 },
  parler: { gpu: 3200, ram: 5120 },
}

export function voiceParallel(engine = "kokoro"): number {
  const setting = JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "voice.json"), "utf8")).parallel
  if (setting !== "auto") return Math.max(1, Number(setting) || 1)
  const need = VOICE_MEMORY[engine]
  if (!need) return 4
  const byRam = Math.floor((os.freemem() / 2 ** 20 - 1536) / need.ram)
  return Math.max(1, Math.min(os.cpus().length, byRam))
}

const SPOKEN: Record<string, number> = { kokoro: 3 }

const voiceKey = (c: VoiceChoice) => {
  const p = { ...DEFAULT_PAUSES, ...c.pauses }
  const way = SPOKEN[c.engine] ? `/spoken:${SPOKEN[c.engine]}` : ""
  return `${c.engine}/${c.voice}/${c.speed}/${c.style ?? ""}/paused:${p.sentence},${p.turn},${p.paragraph}${way}`
}

export function voiced(chapter: string, scene: number) {
  const folder = sceneFolder(chapter, scene)
  const cues = path.join(folder, "cues.json")
  if (!fs.existsSync(cues) || fs.statSync(cues).mtimeMs <= fs.statSync(path.join(folder, "script.md")).mtimeMs) return false
  try {
    const spokenBy = (JSON.parse(fs.readFileSync(cues, "utf8")) as { voice?: string }).voice
    if (recordingOf(chapter)) return spokenBy !== undefined && spokenBy === recordedVoiceKey(chapter, scene)
    return spokenBy === voiceKey(readIdentity(chapter).voice)
  } catch {
    return false
  }
}
