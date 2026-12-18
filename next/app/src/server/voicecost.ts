import fs from "node:fs"
import path from "node:path"
import { readNarration, sceneFolder } from "../../../engine/src/narration.ts"
import { repo } from "../../../engine/src/places.ts"
import { isChapter } from "../../../engine/src/promo.ts"

const CHARS_PER_MINUTE = 782

interface Plan {
  name: string
  price: number
  chars: number
}
interface Price {
  perMinute?: number
  perThousandChars?: number
  plans?: Plan[]
  free?: string
  basis: string
  source: string
  checked: string
}

const prices = () =>
  (JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "media.json"), "utf8")) as { voicePrices?: Record<string, Price> }).voicePrices ?? {}

function spoken(course: string) {
  let chars = 0
  let seconds = 0
  let chapters = 0
  let written = 0
  for (const name of fs.readdirSync(course)) {
    const chapter = path.join(course, name)
    if (!isChapter(chapter)) continue
    chapters++
    const comp = path.join(chapter, "compositions")
    let here = 0
    for (const d of fs.existsSync(comp) ? fs.readdirSync(comp) : []) {
      const m = /^scene-(\d+)$/.exec(d)
      if (!m) continue
      const folder = sceneFolder(chapter, Number(m[1]))
      const script = path.join(folder, "script.md")
      if (!fs.existsSync(script)) continue
      const n = readNarration(script).spoken.length
      here += n
      chars += n
      try {
        seconds += (JSON.parse(fs.readFileSync(path.join(folder, "cues.json"), "utf8")) as { duration: number }).duration
      } catch {
        seconds += (n / CHARS_PER_MINUTE) * 60
      }
    }
    if (here) written++
  }
  return { chapters, written, chars, minutes: seconds / 60 }
}

function cost(p: Price, chars: number, minutes: number) {
  if (p.perMinute !== undefined) return { usd: minutes * p.perMinute }
  const usd = (chars / 1000) * (p.perThousandChars ?? 0)
  const plan = p.plans?.find((x) => x.chars >= chars)
  return { usd, ...(plan ? { plan: `${plan.name} plan ($${plan.price}/month, ${Math.round(plan.chars / 1000)}k characters)` } : {}) }
}

export function voiceCosts(course: string) {
  const s = spoken(course)
  const perChapter = s.written ? { chars: s.chars / s.written, minutes: s.minutes / s.written } : undefined
  const engines = Object.entries(prices()).filter(([id]) => !id.startsWith("$"))
  return {
    course: { ...s, measured: s.written > 0 },
    engines: Object.fromEntries(
      engines.map(([id, p]) => [
        id,
        {
          ...p,
          hour: cost(p, CHARS_PER_MINUTE * 60, 60),
          ...(perChapter ? { chapter: cost(p, perChapter.chars, perChapter.minutes) } : {}),
          ...(perChapter ? { whole: cost(p, perChapter.chars * s.chapters, perChapter.minutes * s.chapters) } : {}),
        },
      ]),
    ),
  }
}
