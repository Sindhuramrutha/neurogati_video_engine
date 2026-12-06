// Voice samples for the course's Voice setup: the same short teaching line in any voice, at any pace, made once
// and kept (…\pipeline\runtime-data\app\voice-samples\), so choosing a voice is done by ear.
// Made one at a time (21 Nov: each sample is a voice program of its own, about 2 GB with its model; clicking through
// a few voices started them all at once and the machine choked), each in its voice's own language.
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import type { VoiceChoice } from "../../../engine/src/identity.ts"
import { pipeline } from "../../../engine/src/places.ts"
import { languageOf, speak } from "../../../engine/src/voice.ts"
import { engineOf } from "../../../engine/src/voices.ts"

const folder = path.join(pipeline, "runtime-data", "app", "voice-samples")
/** The sample line, in each language a voice speaks (a Hindi voice reading English said nothing about it). */
const lines: Record<string, string> = {
  // two sentences, a turn and a new paragraph: every pause the course sets is heard (22 Nov)
  en: "Every great idea in science begins with a simple question. But the answer is rarely simple.\n\nToday, let's follow one question, step by step, and see where it takes us.",
  hi: "विज्ञान का हर बड़ा विचार एक सरल प्रश्न से शुरू होता है।\n\nआज हम ऐसे ही एक प्रश्न के साथ, कदम दर कदम, चलेंगे और देखेंगे कि वह हमें कहाँ ले जाता है।",
  te: "విజ్ఞానంలో ప్రతి గొప్ప ఆలోచన ఒక సరళమైన ప్రశ్నతో మొదలవుతుంది.\n\nఈరోజు అలాంటి ఒక ప్రశ్నను అడుగడుగునా అనుసరించి, అది మనల్ని ఎక్కడికి తీసుకెళ్తుందో చూద్దాం.",
}

const making = new Map<string, Promise<string>>()
const failures = new Map<string, { at: number; why: string }>()
/** The samples wait their turn: one voice program at a time. */
let queue: Promise<unknown> = Promise.resolve()
const nameOf = (c: VoiceChoice) =>
  `${c.engine}-${c.voice.replace(/[^\w-]/g, "")}-${crypto.createHash("sha1").update(JSON.stringify([c.engine, c.voice, c.speed, c.style ?? "", languageOf(c), c.pauses ?? null])).digest("hex").slice(0, 10)}.mp3`

/** A sample of a voice: its file name (made now, or already kept). */
export async function sample(choice: VoiceChoice) {
  if (!engineOf(choice.engine)) throw new Error(`no voice engine ${choice.engine}`)
  const name = nameOf(choice)
  const file = path.join(folder, name)
  if (fs.existsSync(file)) return { name }
  // a sample that could not be made is not tried again at every click (22 Nov: Indic Parler, too big for the 4 GB
  // card, was started afresh each time the owner pressed Sample): the reason is given at once, for ten minutes
  const failed = failures.get(name)
  if (failed && Date.now() - failed.at < 10 * 60_000) throw new Error(failed.why)
  if (!making.has(name)) {
    const line = lines[languageOf(choice)] ?? lines.en!
    const turn = queue.then(() => speak(choice, line, file, path.join(folder, `${name}.words.json`), true))
    queue = turn.catch(() => undefined)
    making.set(
      name,
      turn
        .then(() => name)
        .catch((e: Error) => {
          failures.set(name, { at: Date.now(), why: `This voice could not be made on this machine: ${e.message.replace(/^the voice failed \([^)]*\): /, "")}` })
          throw e
        })
        .finally(() => making.delete(name)),
    )
  }
  await making.get(name)
  return { name }
}

/** A kept sample's file, for the pages to play. */
export function sampleFile(name: string) {
  const file = path.resolve(folder, path.basename(name))
  if (!file.startsWith(folder + path.sep) || !fs.existsSync(file)) throw new Error("no such sample")
  return file
}
