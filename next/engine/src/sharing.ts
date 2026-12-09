import { kindOf } from "./promo.ts"
import fs from "node:fs"
import path from "node:path"
import { kitOf } from "./coursekit.ts"
import { readPlan } from "./plan.ts"
import { readJson, saveText } from "./safe.ts"
import { readStops } from "./stops.ts"

const name = (chapter: string) => path.basename(chapter)
export const sceneId = (n: number) => `scene-${String(n).padStart(2, "0")}`

export const otherChapters = (chapter: string) => {
  const kind = kindOf(chapter)
  if (kind === "promo") return []
  return fs.readdirSync(path.dirname(chapter)).map((d) => path.join(path.dirname(chapter), d)).filter((d) => d !== chapter && fs.existsSync(path.join(d, "plan", "plan.json")) && kindOf(d) === kind)
}

export interface ApprovedScene {
  chapter: string
  scene: number
  title: string
  words: string
}

export function approvedWork(chapter: string): ApprovedScene[] {
  const out: ApprovedScene[] = []
  for (const other of otherChapters(chapter)) {
    try {
      const stops = readStops(other)
      for (const s of readPlan(other)?.sections ?? []) {
        if (stops[`section-${s.n}`]?.state !== "approved") continue
        for (const x of s.scenes) {
          const folder = path.join(other, "compositions", sceneId(x.n))
          if (!fs.existsSync(path.join(folder, "scene.html"))) continue
          const read = (f: string) => (fs.existsSync(path.join(folder, f)) ? fs.readFileSync(path.join(folder, f), "utf8") : "")
          out.push({ chapter: other, scene: x.n, title: x.title, words: `${x.title} ${s.title} ${read("concept.md")} ${read("script.md")}` })
        }
      }
    } catch {
    }
  }
  return out
}

const bag = (text: string) => new Set((text.toLowerCase().match(/[a-z]{5,}/g) ?? []).map((w) => w.replace(/(ies|es|s|ing|ed)$/, "")))

export function relatedWork(chapter: string, about: string, most = 3): ApprovedScene[] {
  const all = approvedWork(chapter).map((s) => ({ s, words: bag(s.words) }))
  const count = new Map<string, number>()
  for (const a of all) for (const w of a.words) count.set(w, (count.get(w) ?? 0) + 1)
  const asked = [...bag(about)].filter((w) => count.has(w))
  return all
    .map(({ s, words }) => ({ s, score: asked.reduce((t, w) => t + (words.has(w) ? Math.log(1 + all.length / count.get(w)!) : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map((x) => x.s)
}

export const relatedInWords = (found: ApprovedScene[]) => found.map((f) => `- ${name(f.chapter)}, scene ${f.scene}, "${f.title}" (../${name(f.chapter)}/compositions/${sceneId(f.scene)}/)`).join("\n")

export function mayHelp(chapter: string, about: string, most = 3): string {
  const found = relatedWork(chapter, about, most)
  return found.length ? `Work the owner approved in other chapters that may help (course_work shows it; take from it or leave it):\n${relatedInWords(found)}` : ""
}

interface Said {
  at: string
  chapter: string
  where?: string
  words: string
}
const saidFile = (chapter: string) => path.join(kitOf(chapter), "owner.json")
const allSaid = (chapter: string): Said[] => (fs.existsSync(saidFile(chapter)) ? readJson<Said[]>(saidFile(chapter)) : [])

export function keepOwnerWords(chapter: string, words: string, where?: string): boolean {
  const said = words.trim()
  const list = allSaid(chapter)
  if (!said || list.some((x) => x.words === said && x.chapter === name(chapter))) return false
  fs.mkdirSync(kitOf(chapter), { recursive: true })
  saveText(saidFile(chapter), JSON.stringify([...list, { at: new Date().toISOString(), chapter: name(chapter), ...(where ? { where } : {}), words: said }], null, 2) + "\n")
  return true
}

export const ownerWordsElsewhere = (chapter: string) => allSaid(chapter).filter((x) => x.chapter !== name(chapter)).map((x) => `- ${x.chapter}${x.where ? `, ${x.where}` : ""}: "${x.words}"`)
