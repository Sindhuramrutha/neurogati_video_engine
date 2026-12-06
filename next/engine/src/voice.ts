// The voice (code, no model): the course's voice speaks a scene's script; its word timings give the scene's cues.
// Writes assets/voice/scene-NN.mp3 (HyperFrames takes media from assets/) and the scene's cues.json: each {cue} of
// script.md in seconds (plan item 7: the model names cues, code times them). Which voice: the course identity
// (identity.ts: an engine of voices.ts, a voice, a speed, a style); next/config/voice.json says how many speak at
// once. Spoken by next/tools/speak.cjs (the local engines through the old app's voice code; cloud ones on a key).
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

/** A voice's language as a code ("en", "hi", "te"): the words are found in it once spoken. */
export function languageOf(choice: VoiceChoice) {
  const name = engineOf(choice.engine)?.voices.find((v) => v.id === choice.voice)?.language ?? "English"
  return ({ Hindi: "hi", Telugu: "te" } as Record<string, string>)[name] ?? "en"
}

/** One local voice at a time on this machine, whatever chapter it speaks for (23 Nov: chapters 3 and 4 spoke at once,
 *  beside a render, and each took twice as long). A `quick` sample does not wait. */
let spoken: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = spoken.then(work, work)
  spoken = mine.catch(() => {})
  return mine
}

/** Speaks `text` with a voice into `audio` (.mp3), its word timings into `wordsFile`. */
/** `quick` (a voice sample): a few minutes at most, and no slow fallback to the processor. */
export async function speak(choice: VoiceChoice, text: string, audio: string, wordsFile: string, quick = false) {
  const engine = engineOf(choice.engine)
  if (!engine) throw new Error(`no voice engine ${choice.engine}`)
  // a cloud voice with fallback keys: the next is tried when one is refused or out of credit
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
  delete env.ELECTRON_RUN_AS_NODE // the voice runs in Electron itself (WebGPU), not as plain Node
  if (secret) env.SPEAK_KEY = secret // the key goes to the voice program only, never into a file
  let err = ""
  const run = (cpu: boolean) =>
    new Promise<number | null>((resolve) => {
      err = ""
      // a voice that hangs (a stuck graphics driver) is ended after half an hour, and none outlives the app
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
    // a local voice that failed on the graphics card (its device lost, or a wrong result: seen on the 4 GB RTX 2050,
    // 20 Nov) is tried on the card once more (a lost device usually comes back: 22 Nov, the same text spoke on the
    // second try), then on the processor: slower, but steady
    if (status !== 0 && !engine.needs) {
      await new Promise((r) => setTimeout(r, 3000))
      status = await run(false)
    }
    if (status !== 0 && !engine.needs && !quick) status = await run(true)
    return status
  }
  const status = await (local ? inTurn(job) : job())
  fs.rmSync(jobFile, { force: true })
  fs.rmSync(textFile, { force: true }) // the text was only for the voice program
  if (status !== 0) fs.rmSync(`${audio}.parts`, { recursive: true, force: true }) // a failed run's pieces
  if (status !== 0) throw new Error(`the voice failed (${engine.name}): ${/FAILED ([^\n]+)/.exec(err)?.[1] ?? `exit ${status}`}`)
  return JSON.parse(fs.readFileSync(wordsFile, "utf8")) as Timed
}

/** A media file's real length in seconds, read by the project's ffmpeg; undefined when it cannot tell. */
export function mediaSeconds(file: string): number | undefined {
  const r = spawnSync(programs.ffmpeg, ["-hide_banner", "-i", file], { encoding: "utf8", windowsHide: true })
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.stderr ?? "")
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : undefined
}

interface Timed {
  duration_ms: number
  words: { text: string; start_ms: number; duration_ms?: number }[]
}

/** The script's rests ({rest}), put into the spoken voice: the silence before the word made that long in all, and every
 *  word after it later by as much (25 Nov: a paragraph's own is about 1.8 s). */
export function putRests(script: Narration, timed: Timed, audio: string, wordsFile: string) {
  const at = timedWords(script, timed.words)
  // rests side by side ({rest} then {rest}) fall before the same word: one rest of their length together
  // (4 Dec: two cuts at one place made an empty piece, and ffmpeg failed chapter 12's scenes 66 and 98)
  const merged = new Map<number, number>()
  for (const r of script.rests) merged.set(r.word, (merged.get(r.word) ?? 0) + r.seconds)
  const cuts = [...merged].map(([word, seconds]) => ({ word, seconds }))
    .filter((r) => r.word > 0 && r.word < at.length && at[r.word]! > 0)
    .map((r) => {
      const next = timed.words[at[r.word]!]!
      const before = timed.words[at[r.word]! - 1]!
      const end = before.start_ms + (before.duration_ms ?? 0)
      return { word: at[r.word]!, ms: Math.round(r.seconds * 1000 - (next.start_ms - end)), at: Math.min(next.start_ms - 20, Math.max((end + next.start_ms) / 2, next.start_ms - 200)) / 1000 }
    })
    .filter((c) => c.ms > 150) // the pause there is already that long
    .sort((a, b) => a.word - b.word)
    .filter((c, i, all) => i === 0 || c.at > all[i - 1]!.at + 0.01) // each piece must have some sound in it
  if (!cuts.length) return
  // the pieces between the rests, each rest a silence joined to the end of its piece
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

/** Speaks a scene. One already built is moved to its new voice by code (`retimed`; false: its Director must). */
export async function voiceScene(chapter: string, scene: number) {
  const before = fs.existsSync(path.join(sceneFolder(chapter, scene), "scene.html")) ? spokenNow(chapter, scene) : undefined
  const folder = sceneFolder(chapter, scene)
  const script = readNarration(path.join(folder, "script.md"))
  const name = `scene-${String(scene).padStart(2, "0")}`
  const voices = path.join(chapter, "assets", "voice")
  const audio = path.join(voices, `${name}.mp3`)
  const choice = readIdentity(chapter).voice
  const wordsFile = path.join(voices, `${name}.words.json`)
  const timed = await speak(choice, script.spoken, audio, wordsFile)
  if (script.rests.length) putRests(script, timed, audio, wordsFile)
  const cues = cueTimes(script, timed.words)
  // the voice's length is the file's own (the engine's figure ran 0.65 s past the mp3 on 21 Nov: HyperFrames warned
  // that every voice was shorter than its slot)
  const duration = Math.round((mediaSeconds(audio) ?? timed.duration_ms / 1000) * 100) / 100
  // which voice spoke it: a scene spoken in another voice than the course's is spoken again (one voice a video)
  const out = { audio: path.relative(chapter, audio).replaceAll("\\", "/"), duration, cues, voice: voiceKey(choice) }
  saveText(path.join(folder, "cues.json"), JSON.stringify(out, null, 2))
  return { ...out, retimed: before ? retime(chapter, scene, before) : undefined }
}

/**
 * How many scenes are spoken at once (next/config/voice.json "parallel"): a number, or "auto" -- sized from this
 * machine when the run starts. Measured 19 Nov (Kokoro under Electron, on the NVIDIA card): one voice takes about
 * 2 GB of RAM and 1 GB of graphics memory; 1.5 GB of RAM and 0.5 GB of graphics memory are left for everything else.
 * The RAM alone decides: no graphics card is asked.
 */
/** What one voice of an engine takes, in MiB of graphics memory and of RAM. Kokoro is small; Chatterbox and Indic
 *  Parler (with its text encoder) are several times larger (22 Nov: two Parler voices at once lost the 4 GB card, and
 *  both fell back to the processor, where Parler took over 20 minutes without finishing a paragraph). */
const VOICE_MEMORY: Record<string, { gpu: number; ram: number }> = {
  kokoro: { gpu: 1536, ram: 2048 },
  chatterbox: { gpu: 2600, ram: 4096 },
  parler: { gpu: 3200, ram: 5120 },
}

/** How many scenes may be spoken at once with an engine: the config's number, or sized from free memory. A cloud voice
 *  takes none of this machine's. */
export function voiceParallel(engine = "kokoro"): number {
  const setting = JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "voice.json"), "utf8")).parallel
  if (setting !== "auto") return Math.max(1, Number(setting) || 1)
  const need = VOICE_MEMORY[engine]
  if (!need) return 4 // in the cloud
  const byRam = Math.floor((os.freemem() / 2 ** 20 - 1536) / need.ram)
  // no graphics card is asked (23 Nov: nvidia-smi woke the card that crashed the laptop)
  return Math.max(1, Math.min(os.cpus().length, byRam))
}

/** How an engine speaks here, counted up when that changes for the ear: what was spoken before is spoken again. Kokoro 2
 *  (24 Nov): whole sentences in its own alphabet; before, most small words were said one by one, in full stress. Kokoro 3
 *  (30 Nov): words it held far too long are tightened (next/tools/speak.cjs, tighten). */
const SPOKEN: Record<string, number> = { kokoro: 3 }

/** A voice choice as one comparable line, with its pauses: a scene spoken with other pauses, or before the voices
 *  paused between sentences at all (22 Nov), is spoken again. */
const voiceKey = (c: VoiceChoice) => {
  const p = { ...DEFAULT_PAUSES, ...c.pauses }
  const way = SPOKEN[c.engine] ? `/spoken:${SPOKEN[c.engine]}` : ""
  return `${c.engine}/${c.voice}/${c.speed}/${c.style ?? ""}/paused:${p.sentence},${p.turn},${p.paragraph}${way}`
}

/**
 * A scene already spoken from its current script (cues.json newer than script.md), in the course's current voice, is
 * not spoken again. One spoken in another voice is (21 Nov: changing the voice left a chapter with two voices). A scene
 * spoken before the voice was recorded is spoken again too (24 Nov).
 */
export function voiced(chapter: string, scene: number) {
  const folder = sceneFolder(chapter, scene)
  const cues = path.join(folder, "cues.json")
  if (!fs.existsSync(cues) || fs.statSync(cues).mtimeMs <= fs.statSync(path.join(folder, "script.md")).mtimeMs) return false
  try {
    const spokenBy = (JSON.parse(fs.readFileSync(cues, "utf8")) as { voice?: string }).voice
    return spokenBy === voiceKey(readIdentity(chapter).voice)
  } catch {
    return false
  }
}
