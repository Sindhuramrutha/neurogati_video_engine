import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { key } from "./keys.ts"
import { repo } from "./places.ts"

export type EngineId = "kokoro" | "chatterbox" | "parler" | "openai" | "elevenlabs" | "gemini"

export interface Voice {
  id: string
  name: string
  gender?: "female" | "male"
  accent?: string
  language?: string
  about?: string
  sample?: string
}
export interface Engine {
  id: EngineId
  name: string
  where: "local" | "cloud"
  about: string
  needs?: string
  styled?: boolean
  voices: Voice[]
}

const kokoro = (id: string, name: string, about?: string): Voice => ({
  id,
  name,
  gender: id[1] === "f" ? "female" : "male",
  accent: id[0] === "a" ? "American" : id[0] === "h" ? "Indian" : "British",
  language: "English",
  ...(about ? { about } : {}),
})

const openaiSamples = new Set(["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"])
const geminiSample = (id: string) => `https://docs.cloud.google.com/static/text-to-speech/docs/audio/chirp3-hd-${id === "Aoede" ? "aoeda" : id.toLowerCase()}.wav`

const engines: Engine[] = [
  {
    id: "kokoro",
    name: "Kokoro",
    where: "local",
    about: "Fast and clear English, on this machine. Free and private.",
    voices: [
      kokoro("af_heart", "Heart", "warm and gentle"),
      kokoro("af_bella", "Bella", "bright and lively"),
      kokoro("af_nicole", "Nicole", "soft, close"),
      kokoro("af_sarah", "Sarah"),
      kokoro("af_sky", "Sky"),
      kokoro("af_nova", "Nova"),
      kokoro("af_river", "River"),
      kokoro("af_kore", "Kore"),
      kokoro("af_aoede", "Aoede"),
      kokoro("af_alloy", "Alloy"),
      kokoro("af_jessica", "Jessica"),
      kokoro("am_michael", "Michael", "steady and clear"),
      kokoro("am_fenrir", "Fenrir", "deep"),
      kokoro("am_puck", "Puck", "lively"),
      kokoro("am_adam", "Adam"),
      kokoro("am_echo", "Echo"),
      kokoro("am_eric", "Eric"),
      kokoro("am_liam", "Liam"),
      kokoro("am_onyx", "Onyx"),
      kokoro("bf_emma", "Emma", "calm and measured"),
      kokoro("bf_isabella", "Isabella"),
      kokoro("bf_alice", "Alice"),
      kokoro("bf_lily", "Lily"),
      kokoro("bm_george", "George", "a classic narrator"),
      kokoro("bm_fable", "Fable", "a storyteller"),
      kokoro("bm_lewis", "Lewis"),
      kokoro("bm_daniel", "Daniel"),
      kokoro("hf_alpha", "Alpha", "Indian English"),
      kokoro("hf_beta", "Beta", "Indian English"),
      kokoro("hm_omega", "Omega", "Indian English"),
      kokoro("hm_psi", "Psi", "Indian English"),
    ],
  },
  {
    id: "chatterbox",
    name: "Chatterbox",
    where: "local",
    about: "More expressive English, on this machine. Free and private; slower than Kokoro.",
    voices: [{ id: "default", name: "The narrator", gender: "female", accent: "American", language: "English", about: "expressive, natural pauses" }],
  },
  {
    id: "parler",
    name: "Indic Parler",
    where: "local",
    about: "Indian languages and Indian English, on this machine. Free and private.",
    voices: [
      { id: "Thoma", name: "Thoma", gender: "male", accent: "Indian", language: "English" },
      { id: "Mary", name: "Mary", gender: "female", accent: "Indian", language: "English" },
      { id: "Rohit", name: "Rohit", gender: "male", accent: "Indian", language: "Hindi" },
      { id: "Divya", name: "Divya", gender: "female", accent: "Indian", language: "Hindi" },
      { id: "Prakash", name: "Prakash", gender: "male", accent: "Indian", language: "Telugu" },
      { id: "Lalitha", name: "Lalitha", gender: "female", accent: "Indian", language: "Telugu" },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    where: "cloud",
    needs: "openai",
    styled: true,
    about: "Natural voices that follow how you ask them to speak. Uses your API credits.",
    voices: [
      { id: "coral", name: "Coral", gender: "female", about: "warm, friendly" },
      { id: "sage", name: "Sage", gender: "female", about: "calm, thoughtful" },
      { id: "shimmer", name: "Shimmer", gender: "female", about: "bright" },
      { id: "nova", name: "Nova", gender: "female", about: "energetic" },
      { id: "alloy", name: "Alloy", about: "neutral" },
      { id: "ballad", name: "Ballad", gender: "male", about: "gentle" },
      { id: "ash", name: "Ash", gender: "male", about: "clear" },
      { id: "echo", name: "Echo", gender: "male", about: "even" },
      { id: "fable", name: "Fable", gender: "male", accent: "British", about: "a storyteller" },
      { id: "onyx", name: "Onyx", gender: "male", about: "deep" },
      { id: "verse", name: "Verse", gender: "male", about: "expressive" },
    ].map((v) => ({ language: "English", ...(openaiSamples.has(v.id) ? { sample: `https://cdn.openai.com/API/docs/audio/${v.id}.wav` } : {}), ...v }) as Voice),
  },
  {
    id: "elevenlabs",
    name: "ElevenLabs",
    where: "cloud",
    needs: "elevenlabs",
    about: "Often the most natural voices, from your ElevenLabs account. Paid, with a small free allowance.",
    voices: [],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    where: "cloud",
    needs: "gemini",
    styled: true,
    about: "About 30 voices that follow how you ask them to speak. A free tier on your Gemini key.",
    voices: [
      ["Kore", "female", "firm"],
      ["Aoede", "female", "breezy"],
      ["Leda", "female", "youthful"],
      ["Callirrhoe", "female", "easy-going"],
      ["Autonoe", "female", "bright"],
      ["Despina", "female", "smooth"],
      ["Erinome", "female", "clear"],
      ["Laomedeia", "female", "upbeat"],
      ["Achernar", "female", "soft"],
      ["Gacrux", "female", "mature"],
      ["Pulcherrima", "female", "forward"],
      ["Vindemiatrix", "female", "gentle"],
      ["Sulafat", "female", "warm"],
      ["Zephyr", "female", "bright"],
      ["Charon", "male", "informative"],
      ["Puck", "male", "upbeat"],
      ["Fenrir", "male", "excitable"],
      ["Orus", "male", "firm"],
      ["Enceladus", "male", "breathy"],
      ["Iapetus", "male", "clear"],
      ["Umbriel", "male", "easy-going"],
      ["Algieba", "male", "smooth"],
      ["Algenib", "male", "gravelly"],
      ["Rasalgethi", "male", "informative"],
      ["Alnilam", "male", "firm"],
      ["Schedar", "male", "even"],
      ["Achird", "male", "friendly"],
      ["Zubenelgenubi", "male", "casual"],
      ["Sadachbia", "male", "lively"],
      ["Sadaltager", "male", "knowledgeable"],
    ].map(([id, gender, about]) => ({ id: id!, name: id!, gender: gender as "female" | "male", about: about!, language: "English and 20+ more", sample: geminiSample(id!) })),
  },
]

export function voiceModel(engine: EngineId): string {
  const media = JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "media.json"), "utf8")) as { voiceModels?: Record<string, string> }
  return media.voiceModels?.[engine] ?? ""
}

let eleven: { at: number; withKey: boolean; voices: Voice[] } | undefined
async function elevenVoices(): Promise<Voice[]> {
  const k = key("elevenlabs")
  if (eleven && eleven.withKey === !!k && Date.now() - eleven.at < 10 * 60_000) return eleven.voices
  const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: k ? { "xi-api-key": k } : {}, signal: AbortSignal.timeout(20000) })
  if (!r.ok) return eleven?.voices ?? []
  const data = (await r.json()) as { voices?: { voice_id: string; name: string; labels?: Record<string, string>; description?: string; preview_url?: string }[] }
  const voices = (data.voices ?? []).map((v) => ({
    id: v.voice_id,
    name: v.name.split(" - ")[0]!,
    ...(v.labels?.gender === "female" || v.labels?.gender === "male" ? { gender: v.labels.gender as "female" | "male" } : {}),
    ...(v.labels?.accent ? { accent: v.labels.accent.replace(/^./, (c) => c.toUpperCase()) } : {}),
    language: !v.labels?.language || v.labels.language === "en" ? "English and 30+ more" : v.labels.language,
    ...(v.name.includes(" - ") ? { about: v.name.split(" - ").slice(1).join(" - ") } : v.labels?.description || v.description ? { about: v.labels?.description ?? v.description } : {}),
    ...(v.preview_url ? { sample: v.preview_url } : {}),
  }))
  eleven = { at: Date.now(), withKey: !!k, voices }
  return voices
}

let cardMib: number | undefined | null = null
function card() {
  if (cardMib !== null) return cardMib
  if (process.platform !== "win32") return (cardMib = undefined)
  try {
    const displays = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}"
    const out = execFileSync("reg.exe", ["query", displays, "/s", "/v", "HardwareInformation.qwMemorySize"], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] })
    const sizes = [...out.matchAll(/REG_QWORD\s+(0x[0-9a-f]+)/gi)].map((m) => Number(m[1]) / 2 ** 20)
    cardMib = sizes.length ? Math.max(...sizes) : undefined
  } catch {
    cardMib = undefined
  }
  return cardMib
}

function tooBig(id: string): string | undefined {
  const mib = card()
  if (id === "parler" && mib !== undefined && mib <= 4096) return `Too big for this machine: it needs a graphics card with more than 4 GB (this one has ${Math.round(mib / 1024)} GB). Its voices fail or take hours here.`
  return undefined
}

export async function voiceCatalog() {
  return Promise.all(
    engines.map(async (e) => ({
      ...e,
      ready: !e.needs || !!key(e.needs),
      ...(e.where === "local" && tooBig(e.id) ? { warning: tooBig(e.id) } : {}),
      voices: e.id === "elevenlabs" ? await elevenVoices().catch(() => []) : e.voices,
    })),
  )
}

export const engineOf = (id: string) => engines.find((e) => e.id === id)
