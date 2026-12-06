// The owner's agents trust the app's chapters without asking (21 Nov, the owner's choice: "default select the trust
// thing"). Each agent keeps the folders it trusts in its own settings, in the owner's home:
//   Claude Code   ~/.claude.json              projects["D:/…/<chapter>"].hasTrustDialogAccepted   (one entry a chapter)
//   Gemini CLI    ~/.gemini/trustedFolders.json  { "<folder>": "TRUST_FOLDER" }  (a folder and everything in it)
//   Qwen Code     ~/.qwen/trustedFolders.json    the same (Qwen Code is a Gemini CLI fork)
//   Codex         ~/.codex/config.toml        [projects.'<chapter>'] trust_level = "trusted"
// Only the app's courses folder (or chapter) is added; nothing else in those files changes. OpenCode asks no such question.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { courses } from "./places.ts"
import { saveText } from "./safe.ts"

const slash = (p: string) => p.replaceAll("\\", "/")

/** A JSON file changed in one step (read, change, written only when something changed); a file it cannot read is left
 *  alone rather than replaced. */
function change(file: string, edit: (o: Record<string, unknown>) => boolean) {
  let o: Record<string, unknown> = {}
  if (fs.existsSync(file)) {
    try {
      o = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>
    } catch {
      return
    }
  } else if (!fs.existsSync(path.dirname(file))) return // the agent has never run here: it will ask itself, once
  if (edit(o)) saveText(file, JSON.stringify(o, null, 2) + "\n")
}

/** Makes every agent on this machine trust `chapter` (Claude Code) and the courses folder (Gemini CLI, Qwen Code). */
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
  // Antigravity CLI keeps the folders it trusts in its settings ("trustedWorkspaces"); written only once it has run here
  change(path.join(home, ".gemini", "antigravity-cli", "settings.json"), (o) => {
    const list = (Array.isArray(o.trustedWorkspaces) ? o.trustedWorkspaces : []) as string[]
    if (list.some((p) => p.toLowerCase() === chapter.toLowerCase())) return false
    o.trustedWorkspaces = [...list, chapter]
    return true
  })
  // Codex reads a folder's own .codex/config.toml (the app's tools) only in a trusted project: without this it had no
  // tools at all. Its settings are TOML: the project's table is added at the end, once.
  const codex = path.join(home, ".codex", "config.toml")
  if (fs.existsSync(path.dirname(codex))) {
    const have = fs.existsSync(codex) ? fs.readFileSync(codex, "utf8") : ""
    const table = `[projects.'${chapter}']`
    if (!have.includes(table)) fs.writeFileSync(codex, `${have}${have && !have.endsWith("\n") ? "\n" : ""}\n${table}\ntrust_level = "trusted"\n`)
  }
}
