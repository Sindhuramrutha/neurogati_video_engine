import fs from "node:fs"
import os from "node:os"
import path from "node:path"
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
}
