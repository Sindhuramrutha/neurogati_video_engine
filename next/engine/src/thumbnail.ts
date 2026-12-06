// A chapter's thumbnail file, named after the chapter wherever it lies (6 Dec, the owner: "even when it is put inside the
// course folder, in whatever place, it should be named properly"):
//   <chapter>/thumbnail/Chapter 3 - Single Neuron Signaling - thumbnail.png    (a .jpg when the .png passes 2 MB)
// thumbnail.html beside it is the page it is taken from. An older name (thumbnail.png, or the chapter's name before it was
// renamed) is moved to the right one whenever the thumbnail is looked for, so nothing keeps a wrong name.
import fs from "node:fs"
import path from "node:path"
import { chapterNames } from "./places.ts"

/** "Chapter 7: How do we see -a computational perspective" → "Chapter 7 - How do we see -a computational perspective - thumbnail" */
export function thumbnailBase(chapter: string) {
  const name = chapterNames(chapter).chapter.replace(/[\\/:*?"<>|]+/g, " -").replace(/\s+/g, " ").trim()
  return `${name || path.basename(chapter)} - thumbnail`
}

const isPicture = (f: string) => /\.(png|jpe?g)$/i.test(f) && (/^thumbnail\.(png|jpe?g)$/i.test(f) || / - thumbnail\.(png|jpe?g)$/i.test(f))

/** The chapter's thumbnail, by its proper name (moved there if it had another): its path inside the chapter, or null. */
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
    // only one thumbnail picture: older ones are of a thumbnail as it no longer is
    for (const { f } of found.slice(1)) if (f !== want) fs.rmSync(path.join(dir, f), { force: true })
    return `thumbnail/${want}`
  } catch {
    // held open by something this moment: found under the name it has, and moved the next time
    return `thumbnail/${newest}`
  }
}
