import fs from "node:fs"
import path from "node:path"
import { chapterNames } from "./places.ts"

export function thumbnailBase(chapter: string) {
  const name = chapterNames(chapter).chapter.replace(/[\\/:*?"<>|]+/g, " -").replace(/\s+/g, " ").trim()
  return `${name || path.basename(chapter)} - thumbnail`
}

const isPicture = (f: string) => /\.(png|jpe?g)$/i.test(f) && (/^thumbnail\.(png|jpe?g)$/i.test(f) || / - thumbnail\.(png|jpe?g)$/i.test(f))

export function settleThumbnail(chapter: string): string | null {
  const dir = path.join(chapter, "thumbnail")
  if (!fs.existsSync(dir)) return null
  const found = fs
    .readdirSync(dir)
    .filter(isPicture)
    .map((f) => ({ f, at: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.at - a.at)
  if (!found.length) return null
  const newest = found[0]!.f
  const want = `${thumbnailBase(chapter)}${path.extname(newest).toLowerCase().replace(".jpeg", ".jpg")}`
  try {
    if (newest !== want) fs.renameSync(path.join(dir, newest), path.join(dir, want))
    for (const { f } of found.slice(1)) if (f !== want) fs.rmSync(path.join(dir, f), { force: true })
    return `thumbnail/${want}`
  } catch {
    return `thumbnail/${newest}`
  }
}
