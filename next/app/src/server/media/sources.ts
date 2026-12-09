import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { readCredits, type Credit } from "./common.ts"

const PICTURE = /(?:compositions\/[\w-]+\/|(?<![\w/.-])assets\/)(?:[\w.-]+\/)*[\w.-]+?\.(?:jpe?g|png|webp|svg|gif|mp4|webm)/g

export function picturesShown(chapter: string): Map<string, number[]> {
  const shown = new Map<string, number[]>()
  const all = path.join(chapter, "compositions")
  if (!fs.existsSync(all)) return shown
  for (const d of fs.readdirSync(all).filter((x) => /^scene-\d+$/.test(x)).sort()) {
    for (const f of ["scene.html", "scene.css", "scene.js", "backdrop.html"]) {
      const file = path.join(all, d, f)
      if (!fs.existsSync(file)) continue
      for (const m of new Set(fs.readFileSync(file, "utf8").match(PICTURE) ?? [])) {
        if (m.startsWith("assets/") && !fs.existsSync(path.join(chapter, m))) continue
        const at = shown.get(m) ?? []
        const n = Number(d.slice(6))
        if (!at.includes(n)) shown.set(m, [...at, n])
      }
    }
  }
  return shown
}

const print = (file: string) => crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex")

export function drawingsShown(chapter: string): Credit[] {
  const all = path.join(chapter, "compositions")
  if (!fs.existsSync(all)) return []
  const text = fs
    .readdirSync(all)
    .filter((x) => /^scene-\d+$/.test(x))
    .map((d) => path.join(all, d, "scene.html"))
    .filter((f) => fs.existsSync(f))
    .map((f) => fs.readFileSync(f, "utf8"))
    .join("\n")
  return readCredits(chapter).filter((c) => /\.js$/.test(c.file) && text.includes(path.basename(c.file)))
}

export function pictureSources(chapter: string) {
  const list = readCredits(chapter)
  const byFile = new Map(list.map((c) => [c.file, c]))
  const byPrint = new Map<string, Credit>()
  for (const c of list) {
    const f = path.join(chapter, c.file)
    if (fs.existsSync(f)) byPrint.set(print(f), c)
  }
  const roots = (c: Credit, seen = new Set<string>()): Credit[] => {
    if (seen.has(c.file)) return []
    seen.add(c.file)
    if (!c.from?.length) return [c]
    return c.from.flatMap((f) => (byFile.has(f) ? roots(byFile.get(f)!, seen) : []))
  }
  return [...picturesShown(chapter)].map(([file, scenes]) => {
    const real = path.join(chapter, file)
    const own = byFile.get(file) ?? (fs.existsSync(real) ? byPrint.get(print(real)) : undefined)
    return { file, scenes, credits: own ? roots(own) : [] }
  })
}
