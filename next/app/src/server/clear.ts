import fs from "node:fs"
import path from "node:path"
import { forgetScreen } from "./director/terminal.ts"
import { previews, renderState } from "./video.ts"
import { voicingState } from "./voicing.ts"

const work = ["plan", "compositions", "assets", "previews", "notes.json", "credits.json", "index.html", ".director", ".hyperframes", "thumbnail"]
const films = ["renders", "handover"]

export function clearWork(chapter: string, o: { films?: boolean } = {}) {
  if (voicingState(chapter)?.running) throw new Error("the voice is being made for this chapter: wait until it is done")
  if (renderState(chapter)?.running) throw new Error("this chapter's video is being rendered: wait until it is done")
  if (Object.values(previews(chapter)).some((p) => p.state === "making")) throw new Error("a section's preview is being made: wait until it is done")
  const gone: string[] = []
  for (const name of [...work, ...(o.films ? films : [])]) {
    const full = path.join(chapter, name)
    if (!fs.existsSync(full)) continue
    fs.rmSync(full, { recursive: true, force: true })
    gone.push(name)
  }
  for (const f of fs.readdirSync(chapter)) if (/^preview-.+\.html$/.test(f)) (fs.rmSync(path.join(chapter, f), { force: true }), gone.push(f))
  fs.mkdirSync(path.join(chapter, ".director"), { recursive: true })
  fs.writeFileSync(path.join(chapter, ".director", ".gitignore"), "*\n")
  fs.writeFileSync(freshMark(chapter), new Date().toISOString() + "\n")
  forgetScreen(chapter)
  return { cleared: gone, filmsKept: !o.films && films.some((f) => fs.existsSync(path.join(chapter, f))) }
}

export const freshMark = (chapter: string) => path.join(chapter, ".director", "start-fresh")
