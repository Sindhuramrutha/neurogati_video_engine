import fs from "node:fs"
import path from "node:path"
import { readInstructions } from "./identity.ts"
import { chapterNames, pipeline, repo } from "./places.ts"
import { programs } from "./platform.ts"
import directorBrief from "./briefs/director.md" with { type: "text" }
import promoBrief from "./briefs/promo.md" with { type: "text" }
import { kindOf, writeCourseIndex } from "./promo.ts"
import { bringRigs, bringSceneMaker } from "./props.ts"
import { skillLines } from "./skills.ts"

const node = programs.node
const bridge = path.join(repo, "next", "tools", "mcp-bridge.mjs")
const guide = path.join(repo, "next", "vendor", "hyperframes", "skills", "hyperframes")

export const chapterId = (chapter: string) => path.relative(pipeline, chapter).replaceAll("\\", "/")

const fill = (text: string, chapter: string) => {
  const n = chapterNames(chapter)
  return text.replaceAll("{{chapter-name}}", n.chapter).replaceAll("{{course-name}}", n.course).replaceAll("{{hyperframes-guide}}", guide.replaceAll("\\", "/")).replaceAll("{{skills}}", skillLines()).replaceAll("{{instructions}}", () => readInstructions(chapter) || "None yet.")
}

export const toolCommand = (chapter: string) => ({ command: node, args: [bridge, "--chapter", chapterId(chapter)] })

const pointer = (agent: string) =>
  `# ${agent}: this folder is a chapter of the Explainer\n\nWhen the owner asks you to be the Director (or to work on this chapter), read DIRECTOR.md and follow it.\n`

const NO_SWARM = ["Agent", "Task", "Workflow", "TeamCreate", "SendMessage", "RemoteTrigger", "CronCreate", ...["claude", "codex", "gemini", "opencode", "agy", "qwen", "dsh", "devin"].flatMap((c) => [`Bash(${c}:*)`, `PowerShell(${c}:*)`])]

const guard = (chapter: string) => [node, path.join(repo, "next", "tools", "director-guard.mjs"), chapter].map((p) => `"${p.replaceAll("\\", "/")}"`).join(" ")

const LIBS = 1
function bringLibraries(chapter: string) {
  const lib = path.join(chapter, "compositions", "_lib")
  const mark = path.join(lib, `.version-${LIBS}`)
  if (fs.existsSync(mark)) return
  const modules = path.join(repo, "next", "node_modules")
  const copy = (from: string, to: string) => {
    fs.mkdirSync(path.dirname(path.join(lib, to)), { recursive: true })
    fs.copyFileSync(path.join(modules, from), path.join(lib, to))
  }
  try {
    copy("katex/dist/katex.min.js", "katex/katex.min.js")
    copy("katex/dist/katex.min.css", "katex/katex.min.css")
    for (const f of fs.readdirSync(path.join(modules, "katex/dist/fonts"))) copy(`katex/dist/fonts/${f}`, `katex/fonts/${f}`)
    copy("@highlightjs/cdn-assets/highlight.min.js", "highlight/highlight.min.js")
    for (const s of ["github", "github-dark", "atom-one-dark", "atom-one-light", "vs2015", "monokai"])
      copy(`@highlightjs/cdn-assets/styles/${s}.min.css`, `highlight/${s}.min.css`)
    fs.copyFileSync(path.join(repo, "next", "engine", "src", "briefs", "lib-readme.md"), path.join(lib, "README.md"))
    fs.writeFileSync(mark, new Date().toISOString() + "\n")
  } catch {
  }
}

export function prepareDirector(chapter: string) {
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(chapter, rel)), { recursive: true })
    fs.writeFileSync(path.join(chapter, rel), text)
  }
  bringRigs(chapter)
  bringSceneMaker(chapter)
  bringLibraries(chapter)
  const kind = kindOf(chapter)
  const promo = kind !== "chapter"
  if (promo) writeCourseIndex(chapter)
  write("DIRECTOR.md", fill(kind === "promo" ? promoBrief : directorBrief, chapter))
  write("CLAUDE.md", pointer("Claude Code"))

  const tools = toolCommand(chapter)
  write(".mcp.json", JSON.stringify({ mcpServers: { explainer: tools } }, null, 2) + "\n")
  write(
    ".claude/settings.json",
    JSON.stringify({ enableAllProjectMcpServers: true, showThinkingSummaries: true, permissions: { allow: ["mcp__explainer"], deny: [...NO_SWARM, "Read(./source/original.md)"] }, hooks: { PreToolUse: [{ matcher: "Bash|PowerShell|Write|Edit|NotebookEdit|Read|Grep|Glob", hooks: [{ type: "command", command: guard(chapter) }] }] } }, null, 2) + "\n",
  )

  const ignore = path.join(chapter, ".gitignore")
  const have = fs.existsSync(ignore) ? fs.readFileSync(ignore, "utf8") : ""
  const want = [...(promo ? ["COURSE.md"] : []), ".mcp.json", ".claude/", "CLAUDE.md", "DIRECTOR.md"]
  const missing = want.filter((w) => !have.split(/\r?\n/).includes(w))
  if (missing.length) fs.writeFileSync(ignore, (have && !have.endsWith("\n") ? have + "\n" : have) + missing.join("\n") + "\n")
}
