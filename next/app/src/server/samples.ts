import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { DEFAULT_PAUSES, type VoiceChoice } from "../../../engine/src/identity.ts"
import { pipeline, repo } from "../../../engine/src/places.ts"
import { languageOf, speak } from "../../../engine/src/voice.ts"
import { engineOf, voiceCatalog, type EngineId } from "../../../engine/src/voices.ts"

export const teacher = "A calm, warm teacher explaining clearly"

const folder = path.join(pipeline, "runtime-data", "app", "voice-samples")
export const keptFolder = path.join(repo, "next", "voice", "samples")
const cloudFolder = path.join(folder, "cloud")

const lines: Record<string, string> = {
  en: "Every great idea in science begins with a simple question. But the answer is rarely simple.\n\nToday, let's follow one question, step by step, and see where it takes us.",
  hi: "विज्ञान का हर बड़ा विचार एक सरल प्रश्न से शुरू होता है।\n\nआज हम ऐसे ही एक प्रश्न के साथ, कदम दर कदम, चलेंगे और देखेंगे कि वह हमें कहाँ ले जाता है।",
  te: "విజ్ఞానంలో ప్రతి గొప్ప ఆలోచన ఒక సరళమైన ప్రశ్నతో మొదలవుతుంది.\n\nఈరోజు అలాంటి ఒక ప్రశ్నను అడుగడుగునా అనుసరించి, అది మనల్ని ఎక్కడికి తీసుకెళ్తుందో చూద్దాం.",
}

const making = new Map<string, Promise<string>>()
const failures = new Map<string, { at: number; why: string }>()
let queue: Promise<unknown> = Promise.resolve()

const stem = (engine: string, voice: string) => `${engine}-${voice.replace(/[^\w-]/g, "")}`
const settingsName = (c: VoiceChoice) =>
  `${stem(c.engine, c.voice)}-${crypto.createHash("sha1").update(JSON.stringify([c.engine, c.voice, c.speed, c.style ?? "", languageOf(c), c.pauses ?? null])).digest("hex").slice(0, 10)}.mp3`

export function ownChoice(engine: EngineId, voice: string): VoiceChoice {
  return { engine, voice, speed: 1, pauses: { ...DEFAULT_PAUSES }, ...(engineOf(engine)?.styled ? { style: teacher } : {}) }
}

const ownFile = (engine: EngineId, voice: string) => path.join(engineOf(engine)?.where === "cloud" ? cloudFolder : keptFolder, `${stem(engine, voice)}.mp3`)
const providerFile = (engine: string, voice: string) => {
  const base = `${stem(engine, voice)}.provider`
  const found = fs.existsSync(cloudFolder) ? fs.readdirSync(cloudFolder).find((f) => f.startsWith(base + ".")) : undefined
  return found ? path.join(cloudFolder, found) : undefined
}

export interface Preview {
  name: string
  from: "made" | "provider"
}

export function previewOf(engine: EngineId, voice: string): Preview | undefined {
  const own = ownFile(engine, voice)
  if (fs.existsSync(own)) return { name: `${engineOf(engine)?.where === "cloud" ? "cloud" : "kept"}/${path.basename(own)}`, from: "made" }
  const theirs = providerFile(engine, voice)
  if (theirs) return { name: `cloud/${path.basename(theirs)}`, from: "provider" }
  return undefined
}

function make(choice: VoiceChoice, file: string) {
  const name = path.basename(file)
  const failed = failures.get(file)
  if (failed && Date.now() - failed.at < 10 * 60_000) return Promise.reject(new Error(failed.why))
  if (!making.has(file)) {
    const line = lines[languageOf(choice)] ?? lines.en!
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const words = path.join(path.dirname(file), `${name}.words.json`)
    const turn = queue.then(async () => {
      await speak(choice, line, file, words, true)
      if (path.dirname(file) !== folder) fs.rmSync(words, { force: true })
    })
    queue = turn.catch(() => undefined)
    making.set(
      file,
      turn
        .then(() => name)
        .catch((e: Error) => {
          fs.rmSync(file, { force: true })
          failures.set(file, { at: Date.now(), why: `This voice could not be made on this machine: ${e.message.replace(/^the voice failed \([^)]*\): /, "")}` })
          throw e
        })
        .finally(() => making.delete(file)),
    )
  }
  return making.get(file)!
}

export async function sample(choice: VoiceChoice) {
  if (!engineOf(choice.engine)) throw new Error(`no voice engine ${choice.engine}`)
  const name = settingsName(choice)
  if (!fs.existsSync(path.join(folder, name))) await make(choice, path.join(folder, name))
  return { name }
}

export async function preview(engine: EngineId, voice: string): Promise<Preview> {
  const e = engineOf(engine)
  if (!e) throw new Error(`no voice engine ${engine}`)
  const have = previewOf(engine, voice)
  if (have) return have
  if (e.where === "cloud") {
    const got = await download(engine, voice)
    if (got) return got
    if (!e.needs) throw new Error("no sample")
  }
  await make(ownChoice(engine, voice), ownFile(engine, voice))
  return previewOf(engine, voice)!
}

async function download(engine: EngineId, voice: string): Promise<Preview | undefined> {
  const url = (await voiceCatalog()).find((x) => x.id === engine)?.voices.find((v) => v.id === voice)?.sample
  if (!url) return undefined
  const key = `download ${engine} ${voice}`
  if (!making.has(key))
    making.set(
      key,
      (async () => {
        const r = await fetch(url, { signal: AbortSignal.timeout(60_000) })
        if (!r.ok) throw new Error(`the provider's sample could not be fetched (HTTP ${r.status})`)
        const type = r.headers.get("content-type") ?? ""
        const ext = /wav/.test(type) ? "wav" : /ogg/.test(type) ? "ogg" : /mpeg|mp3/.test(type) ? "mp3" : (/\.(mp3|wav|ogg|m4a)(\?|$)/i.exec(url)?.[1]?.toLowerCase() ?? "mp3")
        fs.mkdirSync(cloudFolder, { recursive: true })
        const file = path.join(cloudFolder, `${stem(engine, voice)}.provider.${ext}`)
        fs.writeFileSync(`${file}.part`, Buffer.from(await r.arrayBuffer()))
        fs.renameSync(`${file}.part`, file)
        return path.basename(file)
      })().finally(() => making.delete(key)),
    )
  await making.get(key)
  return previewOf(engine, voice)
}

let fetching: Promise<void> | undefined
export function fetchProviderSamples() {
  fetching ??= (async () => {
    const wanted = (await voiceCatalog()).flatMap((e) => (e.where === "cloud" ? e.voices.filter((v) => v.sample && !previewOf(e.id, v.id)).map((v) => [e.id, v.id] as const) : []))
    for (let i = 0; i < wanted.length; i += 4) await Promise.all(wanted.slice(i, i + 4).map(([e, v]) => download(e, v).catch(() => undefined)))
  })().catch(() => undefined)
  return fetching
}

export async function catalogWithSamples() {
  void fetchProviderSamples()
  return (await voiceCatalog()).map((e) => ({ ...e, voices: e.voices.map(({ sample: url, ...v }) => ({ ...v, preview: previewOf(e.id, v.id), ...(url ? { fetchable: true } : {}) })) }))
}

export function sampleFile(name: string) {
  const [where, rest] = name.includes("/") ? (name.split("/", 2) as [string, string]) : ["", name]
  const dir = where === "kept" ? keptFolder : where === "cloud" ? cloudFolder : folder
  const file = path.resolve(dir, path.basename(rest))
  if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) throw new Error("no such sample")
  return file
}
