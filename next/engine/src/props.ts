// The course's prop room (docs/HOW-FILMS-ARE-MADE.md): things drawn properly once and used in every chapter: a brain in all its
// regions, a neuron, an eye.  courses/<course>/props/<set>/props.json  names them and their credit; the files beside it.
import fs from "node:fs"
import path from "node:path"
import { repo } from "./places.ts"

export interface PropSet {
  id: string
  title: string
  about: string
  credit: { title: string; author: string; source: string; licence: string; url: string }
  items: { file: string; what: string }[]
  folder: string
}

/** Every set of a chapter's course. */
export function propRoom(chapter: string): PropSet[] {
  const room = path.join(path.dirname(chapter), "props")
  if (!fs.existsSync(room)) return []
  return fs.readdirSync(room).flatMap((id) => {
    try {
      const set = JSON.parse(fs.readFileSync(path.join(room, id, "props.json"), "utf8")) as Omit<PropSet, "id" | "folder">
      return [{ ...set, id, folder: path.join(room, id) }]
    } catch {
      return []
    }
  })
}

/** The prop room in words, for the Director. */
export const inProps = (chapter: string) =>
  propRoom(chapter)
    .map((s) => `### ${s.title} (take one with use_prop: "${s.id}/<file>")\n\n${s.about}\n\n${s.items.map((i) => `- ${i.file}: ${i.what}`).join("\n")}`)
    .join("\n\n")

/* ---- rigs: code shared by every chapter of a course (courses/<course>/rigs/*.js, README.md) ----------------------- */

const rigsOf = (chapter: string) => path.join(path.dirname(chapter), "rigs")

/** A chapter's rig, kept for its course; its line in the README replaced. */
export function keepRig(chapter: string, name: string, about: string) {
  const dir = rigsOf(chapter)
  fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(path.join(chapter, "compositions", "_rig", name), path.join(dir, name))
  const file = path.join(dir, "README.md")
  const was = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "# The course's rigs\n\nLoad with `<script src=\"compositions/_rig/<name>\"></script>` before scene.js.\n"
  const others = was.split(/^(?=## )/m).filter((p) => !p.startsWith(`## ${name}`))
  fs.writeFileSync(file, `${others.join("").trimEnd()}\n\n## ${name}\n\n${about.trim()}\n`)
}

/** The course's rigs, put into a chapter that has not got them (its own, changed ones are left). */
export function bringRigs(chapter: string) {
  const from = rigsOf(chapter)
  if (!fs.existsSync(from)) return
  const to = path.join(chapter, "compositions", "_rig")
  fs.mkdirSync(to, { recursive: true })
  for (const f of fs.readdirSync(from)) if (!fs.existsSync(path.join(to, f)) || f === "README.md") fs.copyFileSync(path.join(from, f), path.join(to, f))
}

/** The app's scene-maker's paper (leaf.js, the leaf and sheet papers) and its README, into a chapter's compositions/_rig/
 *  (1 Dec: the owner chose one shared scene-maker for every chapter, so none has to make its own again). A chapter's own,
 *  or its course's (bringRigs, first), is never replaced; the README is always the app's latest. */
export function bringSceneMaker(chapter: string) {
  const kit = path.join(repo, "next", "kit", "scenes")
  const to = path.join(chapter, "compositions", "_rig")
  fs.mkdirSync(to, { recursive: true })
  for (const f of fs.readdirSync(path.join(kit, "paper"))) if (!fs.existsSync(path.join(to, f))) fs.copyFileSync(path.join(kit, "paper", f), path.join(to, f))
  fs.copyFileSync(path.join(kit, "README.md"), path.join(to, "SCENE-MAKER.md"))
}
