import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { courses } from "./places.ts"
import { saveText } from "./safe.ts"

const slash = (p: string) => p.replaceAll("\\", "/")

function change(file: string, edit: (o: Record<string, unknown>) => boolean) {
  let o: Record<string, unknown> = {}
  if (fs.existsSync(file)) {
    try {
      o = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>
    } catch {
      return
    }
  } else if (!fs.existsSync(path.dirname(file))) return
  if (edit(o)) saveText(file, JSON.stringify(o, null, 2) + "\n")
}

export function trustChapter(chapter: string) {
  const home = os.homedir()
  change(path.join(home, ".claude.json"), (o) => {
    const projects = (o.projects ??= {}) as Record<string, Record<string, unknown>>
    const key = slash(chapter)
    if (projects[key]?.hasTrustDialogAccepted === true) return false
    projects[key] = { ...(projects[key] ?? {}), hasTrustDialogAccepted: true }
    return true
  })
  for (const dir of [".gemini", ".qwen"])
    change(path.join(home, dir, "trustedFolders.json"), (o) => {
      const key = slash(courses).toLowerCase()
      if (o[key] === "TRUST_FOLDER") return false
      o[key] = "TRUST_FOLDER"
      return true
    })
  change(path.join(home, ".gemini", "antigravity-cli", "settings.json"), (o) => {
    const list = (Array.isArray(o.trustedWorkspaces) ? o.trustedWorkspaces : []) as string[]
    if (list.some((p) => p.toLowerCase() === chapter.toLowerCase())) return false
    o.trustedWorkspaces = [...list, chapter]
    return true
  })
  const codex = path.join(home, ".codex", "config.toml")
  if (fs.existsSync(path.dirname(codex))) {
    const have = fs.existsSync(codex) ? fs.readFileSync(codex, "utf8") : ""
    const table = `[projects.'${chapter}']`
    if (!have.includes(table)) fs.writeFileSync(codex, `${have}${have && !have.endsWith("\n") ? "\n" : ""}\n${table}\ntrust_level = "trusted"\n`)
  }
}
