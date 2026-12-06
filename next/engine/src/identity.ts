// A course's identity (plan item 27), shared by all its chapters: its voice, its look, its logo with an intro and an
// outro, and its music. Kept with the course: courses/<course>/identity/.
//   identity.json   the settings below
//   logo.*          the logo, if any
//   music/          the course's tracks (free-licence ones, credited, or the owner's own)
// The look is a HyperFrames theme (the 18 tokens of next/vendor/hyperframes/themes/CONTRACT.md): every scene and
// every structure block takes its colours, fonts, shapes and motion from it. Each chapter gets a copy of what it
// needs in assets/identity/ (look.css, the logo, the music), since a composition only uses files inside its folder.
import fs from "node:fs"
import path from "node:path"
import { courses, repo } from "./places.ts"
import type { EngineId } from "./voices.ts"
import { saveText } from "./safe.ts"

export interface Track {
  file: string
  title: string
  /** Where it came from and its licence (credited), or "the owner's own". */
  credit: string
}
/** A course's voice: an engine and one of its voices (voices.ts), its pace, and how to speak (for the engines that take it). */
export interface VoiceChoice {
  engine: EngineId
  voice: string
  /** 1 is the engine's teaching pace; 0.8 slower, 1.2 faster. */
  speed: number
  style?: string
  /** The pauses, in seconds (the owner, 22 Nov: "why don't I have these controls"): after a sentence, before a
   *  sentence that turns the idea ("But", "Now"), between paragraphs. The local voices take all three; the cloud ones,
   *  which pace their own sentences, the paragraph one. */
  pauses?: Pauses
}
export interface Pauses {
  sentence: number
  turn: number
  paragraph: number
}
/** A teacher's pauses, set to the old app's narration, which the owner preferred (measured 22 Nov: its pauses ran
 *  about 0.55 s, at most 1.4 s; 1.0 s after every sentence, the first setting, ran about 1.5 s with the voice's own
 *  fall, and dragged). These give about 0.75 s, at most 1.45 s. */
export const DEFAULT_PAUSES: Pauses = { sentence: 0.4, turn: 0.7, paragraph: 0.9 }

export interface Identity {
  voice: VoiceChoice
  look: { theme: "neutral" | "editorial" | "bold" | "custom"; tokens: Record<string, string> }
  logo?: string
  intro: { enabled: boolean; seconds: number }
  outro: { enabled: boolean; seconds: number }
  music: { enabled: boolean; track?: string; volume: number; tracks: Track[] }
  /** The logo in a corner of the video, over every scene (the owner, 21 Nov): where, how tall (px at 1080p), how strong. */
  corner: { enabled: boolean; position: Corner; size: number; opacity: number }
  /** The finish over the whole film (the owner chose it, 21 Nov): film grain and a vignette (0 off, up to 1), motion
   *  blur in the final video, and the Director's sound effects. */
  finish: { grain: number; vignette: number; sounds: boolean }
}
export type Corner = "top-right" | "top-left" | "bottom-right" | "bottom-left"

/** The three theme packs HyperFrames ships, read from their files. */
export function themes(): Record<string, Record<string, string>> {
  const dir = path.join(repo, "next", "vendor", "hyperframes", "themes")
  const out: Record<string, Record<string, string>> = {}
  for (const name of ["neutral", "editorial", "bold"]) {
    const css = fs.existsSync(path.join(dir, `${name}.css`)) ? fs.readFileSync(path.join(dir, `${name}.css`), "utf8") : ""
    out[name] = Object.fromEntries([...css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((m) => [m[1]!, m[2]!.trim()]))
  }
  return out
}

const defaults = (): Identity => {
  const voice = JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "voice.json"), "utf8")) as { provider: string; voice: string }
  return {
    voice: { engine: voice.provider as EngineId, voice: voice.voice, speed: 1 },
    look: { theme: "editorial", tokens: themes().editorial ?? {} },
    intro: { enabled: false, seconds: 4 },
    outro: { enabled: false, seconds: 4 },
    music: { enabled: false, volume: 0.12, tracks: [] },
    corner: { enabled: true, position: "top-right", size: 64, opacity: 0.85 },
    finish: { grain: 0.35, vignette: 0.35, sounds: true },
  }
}

/** The identity folder of the course a chapter belongs to. */
export function identityFolder(chapter: string): string {
  const course = path.relative(courses, chapter).split(path.sep)[0]
  if (!course || course.startsWith("..")) throw new Error(`${chapter} is not a chapter of a course`)
  return path.join(courses, course, "identity")
}

export function readIdentity(chapter: string): Identity {
  const file = path.join(identityFolder(chapter), "identity.json")
  const base = defaults()
  if (!fs.existsSync(file)) return base
  const saved = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<Identity> & { voice?: { provider?: string } }
  // a voice saved before engines were named (19-20 Nov: { provider, voice })
  if (saved.voice && !saved.voice.engine && saved.voice.provider) saved.voice = { engine: saved.voice.provider as EngineId, voice: saved.voice.voice ?? "af_heart", speed: 1 }
  return { ...base, ...saved, music: { ...base.music, ...saved.music }, look: { ...base.look, ...saved.look }, corner: { ...base.corner, ...saved.corner }, finish: { ...base.finish, ...saved.finish } }
}

/** The look as a theme pack: one :root block with every token. */
export const lookCss = (identity: Identity) =>
  `/* The course's look (written by the app from identity.json): HyperFrames' theme tokens. */\n:root {\n${Object.entries(identity.look.tokens)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n")}\n}\n`

export function saveIdentity(chapter: string, identity: Identity) {
  const dir = identityFolder(chapter)
  fs.mkdirSync(path.join(dir, "music"), { recursive: true })
  saveText(path.join(dir, "identity.json"), JSON.stringify(identity, null, 2) + "\n")
  fs.writeFileSync(path.join(dir, "look.css"), lookCss(identity))
}

/** Copies what the chapter's compositions use (look.css, the logo, the chosen track) into its assets/identity/. */
export function shareIdentity(chapter: string) {
  const identity = readIdentity(chapter)
  const from = identityFolder(chapter)
  const to = path.join(chapter, "assets", "identity")
  fs.rmSync(to, { recursive: true, force: true })
  fs.mkdirSync(to, { recursive: true })
  fs.writeFileSync(path.join(to, "look.css"), lookCss(identity))
  if (identity.logo && fs.existsSync(path.join(from, identity.logo))) fs.copyFileSync(path.join(from, identity.logo), path.join(to, path.basename(identity.logo)))
  const track = identity.music.enabled && identity.music.track ? path.join(from, identity.music.track) : undefined
  if (track && fs.existsSync(track)) fs.copyFileSync(track, path.join(to, path.basename(track)))
  return identity
}

/** The identity in words, for the agents: the brand for the frame only, the voice, the music and the finish. The
 *  scenes' design is the storyboard-and-motion skill's, from the subject's own world (the owner, 21 Nov: one design guide,
 *  in Settings, never a second one per course). */
export function describeIdentity(chapter: string) {
  const i = readIdentity(chapter)
  const t = i.look.tokens
  return [
    "Design every scene by the storyboard-and-motion skill, from the subject's own world.",
    "",
    "# The brand: for the course's frame only (titles, section cards, lower thirds, the intro and outro)",
    `Colours: main ${t["--brand"]}, accent ${t["--accent"]}, background ${t["--bg"]}, text ${t["--fg"]}. Title font: ${t["--font-display"]}.`,
    "Registry pieces (list_blocks, use_block) take these by themselves. Inside your scenes, choose colours and type freely.",
    i.logo
      ? `Logo: assets/identity/${path.basename(i.logo)} (the intro and outro show it${i.corner.enabled ? `; the app also sets it in the ${i.corner.position.replace("-", " ")} corner over every scene, about ${i.corner.size} px tall: keep that corner clear` : ""}; scenes need not show it).`
      : "No logo.",
    `Intro: ${i.intro.enabled ? `${i.intro.seconds} s, made by the app` : "none"}. Outro: ${i.outro.enabled ? `${i.outro.seconds} s, made by the app` : "none"}.`,
    `Voice: ${i.voice.voice} (${i.voice.engine}). Music: ${i.music.enabled && i.music.track ? "a quiet track under the voice, lowered while it speaks, added by the app" : "none"}.`,
    `The finish, added by the app over every scene: ${[i.finish.grain ? "film grain" : "", i.finish.vignette ? "a vignette" : ""].filter(Boolean).join(", ") || "none"}. Sound effects (set_sounds): ${i.finish.sounds ? "on" : "off, by the owner: place none"}.`,
  ].join("\n")
}

/* ---- the owner's instructions for the course (identity/instructions.md, 25 Nov): every chapter's Director reads them ---- */

const instructionsFile = (course: string) => path.join(identityFolder(course), "instructions.md")
export const readInstructions = (course: string) => (fs.existsSync(instructionsFile(course)) ? fs.readFileSync(instructionsFile(course), "utf8").trim() : "")
export function saveInstructions(course: string, text: string) {
  fs.mkdirSync(identityFolder(course), { recursive: true })
  fs.writeFileSync(instructionsFile(course), text.replace(/\r\n/g, "\n").trim() + "\n")
}
/** The lines the app offers to paste. */
export const instructionLines = () => (JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "instructions.json"), "utf8")) as { lines: { name: string; text: string }[] }).lines
