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

export const inProps = (chapter: string) =>
  propRoom(chapter)
    .map((s) => `### ${s.title} (take one with use_prop: "${s.id}/<file>")\n\n${s.about}\n\n${s.items.map((i) => `- ${i.file}: ${i.what}`).join("\n")}`)
    .join("\n\n")

const rigsOf = (chapter: string) => path.join(path.dirname(chapter), "rigs")

export function keepRig(chapter: string, name: string, about: string) {
  const dir = rigsOf(chapter)
  fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(path.join(chapter, "compositions", "_rig", name), path.join(dir, name))
  const file = path.join(dir, "README.md")
  const was = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "# The course's rigs\n\nLoad with `<script src=\"compositions/_rig/<name>\"></script>` before scene.js.\n"
  const others = was.split(/^(?=## )/m).filter((p) => !p.startsWith(`## ${name}`))
  fs.writeFileSync(file, `${others.join("").trimEnd()}\n\n## ${name}\n\n${about.trim()}\n`)
}

export function bringRigs(chapter: string) {
  const from = rigsOf(chapter)
  if (!fs.existsSync(from)) return
  const to = path.join(chapter, "compositions", "_rig")
  fs.mkdirSync(to, { recursive: true })
  for (const f of fs.readdirSync(from)) if (!fs.existsSync(path.join(to, f)) || f === "README.md") fs.copyFileSync(path.join(from, f), path.join(to, f))
}

export function bringSceneMaker(chapter: string) {
  const kit = path.join(repo, "next", "kit", "scenes")
  const to = path.join(chapter, "compositions", "_rig")
  fs.mkdirSync(to, { recursive: true })
  for (const f of fs.readdirSync(path.join(kit, "paper"))) if (!fs.existsSync(path.join(to, f))) fs.copyFileSync(path.join(kit, "paper", f), path.join(to, f))
  fs.copyFileSync(path.join(kit, "README.md"), path.join(to, "SCENE-MAKER.md"))
}
