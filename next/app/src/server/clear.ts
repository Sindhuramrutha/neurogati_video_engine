// A chapter's past work, cleared for a fresh start (the owner, 21 Nov: "if we are starting fresh, how to delete the
// outputs of the past"). Everything the Director and the app made from the source goes from the chapter: the plan and
// its stops, every scene, the voices and pictures, the previews, the notes, and the tools' working files.
// Kept: the chapter's files and their text (source/, with the owner's edits), its reading settings (chapter.json), the
// agents' connection files, and the finished films (renders/) and their hand-over, unless the owner asks for them to go
// too: hours of rendering. It cannot be undone: the owner is told so before.
import fs from "node:fs"
import path from "node:path"
import { forgetScreen } from "./director/terminal.ts"
import { previews, renderState } from "./video.ts"
import { voicingState } from "./voicing.ts"

/** What a chapter's past work is, inside its folder. */
const work = ["plan", "compositions", "assets", "previews", "notes.json", "credits.json", "index.html", ".director", ".hyperframes", "thumbnail"]
/** The finished films and what goes out with them. */
const films = ["renders", "handover"]

/** Clears the chapter's past work; refused while the app is still making something for it. */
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
  // a preview's own root, left beside index.html
  for (const f of fs.readdirSync(chapter)) if (/^preview-.+\.html$/.test(f)) (fs.rmSync(path.join(chapter, f), { force: true }), gone.push(f))
  // clean behind the files too (the owner, 21 Nov: "it should also become clean in the backend"): no agent resumes
  // its old conversation here (it would remember the cleared plan and scenes), and the terminal's kept screen goes
  fs.mkdirSync(path.join(chapter, ".director"), { recursive: true })
  fs.writeFileSync(path.join(chapter, ".director", ".gitignore"), "*\n")
  fs.writeFileSync(freshMark(chapter), new Date().toISOString() + "\n")
  forgetScreen(chapter)
  return { cleared: gone, filmsKept: !o.films && films.some((f) => fs.existsSync(path.join(chapter, f))) }
}

/** Marks a chapter whose next agent starts a new conversation (written when its work is cleared). */
export const freshMark = (chapter: string) => path.join(chapter, ".director", "start-fresh")
