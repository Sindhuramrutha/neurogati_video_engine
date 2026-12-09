import fs from "node:fs"
import path from "node:path"
import { readInstructions } from "./identity.ts"
import { chapterNames, courseLanguages, pipeline, repo } from "./places.ts"
import { languageNamed } from "./languages.ts"
import { programs } from "./platform.ts"
import directorBrief from "./briefs/director.md" with { type: "text" }
import promoBrief from "./briefs/promo.md" with { type: "text" }
import storyBrief from "./briefs/story.md" with { type: "text" }
import { kindOf, writeCourseIndex } from "./promo.ts"
import { bringRigs, bringSceneMaker } from "./props.ts"
import { skillLines } from "./skills.ts"

const node = programs.node
const bridge = path.join(repo, "next", "tools", "mcp-bridge.mjs")
const guide = path.join(repo, "next", "vendor", "hyperframes", "skills", "hyperframes")

export const chapterId = (chapter: string) => path.relative(pipeline, chapter).replaceAll("\\", "/")

const fill = (text: string, chapter: string) => {
  const n = chapterNames(chapter)
  return text.replaceAll("{{chapter-name}}", n.chapter).replaceAll("{{course-name}}", n.course).replaceAll("{{hyperframes-guide}}", guide.replaceAll("\\", "/")).replaceAll("{{skills}}", skillLines()).replaceAll("{{instructions}}", () => readInstructions(chapter) || "None yet.") + languageNote(chapter)
}

function languageNote(chapter: string): string {
  let own: string | undefined
  try {
    own = (JSON.parse(fs.readFileSync(path.join(chapter, "chapter.json"), "utf8")) as { language?: string }).language
  } catch {
    own = undefined
  }
  const code = own ?? courseLanguages(path.basename(path.dirname(chapter)))[0]!
  if (code === "en") return ""
  const l = languageNamed(code)
  const name = l ? `${l.name} (${l.native})` : code
  return `
## Its language

This is made in **${name}**: its scripts, its voice and its words on screen are in ${l?.name ?? code}, written for
the ear of someone who speaks it, never translated word by word from a source in another language.${l?.fonts ? ` Words on screen
use a font that has its script (${l.fonts.plain}; ${l.fonts.rounded} for children; ${l.fonts.book} for a book's voice).` : ""} How it
speaks of technical things (everyday words with the English terms kept, or formal ones) is asked of the owner once
for the course, unless the course's instructions say it.
`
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
  write("DIRECTOR.md", fill(kind === "promo" ? promoBrief : kind === "story" ? storyBrief : directorBrief, chapter))
  write("CLAUDE.md", pointer("Claude Code"))
  write("AGENTS.md", pointer("Codex / OpenCode / Antigravity CLI"))
  write("GEMINI.md", pointer("Gemini CLI"))
  write("QWEN.md", pointer("Qwen Code"))

  const tools = toolCommand(chapter)
  write(".mcp.json", JSON.stringify({ mcpServers: { explainer: tools } }, null, 2) + "\n")
  write(
    ".claude/settings.json",
    JSON.stringify({ enableAllProjectMcpServers: true, showThinkingSummaries: true, permissions: { allow: ["mcp__explainer"], deny: [...NO_SWARM, "Read(./source/original.md)"] }, hooks: { PreToolUse: [{ matcher: "Bash|PowerShell|Write|Edit|NotebookEdit|Read|Grep|Glob", hooks: [{ type: "command", command: guard(chapter) }] }] } }, null, 2) + "\n",
  )
  write(".devin/config.json", JSON.stringify({ permissions: { allow: ["mcp__explainer__*"], deny: ["Read(source/original.md)"] } }, null, 2) + "\n")
  write(".gemini/settings.json", JSON.stringify({ mcpServers: { explainer: { ...tools, trust: true } } }, null, 2) + "\n")
  write(".qwen/settings.json", JSON.stringify({ mcpServers: { explainer: { ...tools, trust: true } } }, null, 2) + "\n")
  write(".agents/mcp_config.json", JSON.stringify({ mcpServers: { explainer: { ...tools, timeoutSeconds: 3600 } } }, null, 2) + "\n")
  const toml = (s: string) => JSON.stringify(s)
  write(".codex/config.toml", `[mcp_servers.explainer]\ncommand = ${toml(tools.command)}\nargs = [${tools.args.map(toml).join(", ")}]\n`)
  write(
    "opencode.json",
    JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        mcp: { explainer: { type: "local", command: [tools.command, ...tools.args], enabled: true } },
        permission: { edit: "allow", bash: "allow", webfetch: "allow", task: "deny" },
      },
      null,
      2,
    ) + "\n",
  )

  const ignore = path.join(chapter, ".gitignore")
  const have = fs.existsSync(ignore) ? fs.readFileSync(ignore, "utf8") : ""
  const want = [...(promo ? ["COURSE.md"] : []), ".mcp.json", ".claude/", ".devin/", ".gemini/", ".qwen/", ".codex/", ".agents/", "opencode.json", "CLAUDE.md", "AGENTS.md", "GEMINI.md", "QWEN.md", "DIRECTOR.md"]
  const missing = want.filter((w) => !have.split(/\r?\n/).includes(w))
  if (missing.length) fs.writeFileSync(ignore, (have && !have.endsWith("\n") ? have + "\n" : have) + missing.join("\n") + "\n")
}

export const antigravityConfig = (chapter: string) =>
  JSON.stringify({ mcpServers: { [`explainer-${path.basename(chapter)}`]: toolCommand(chapter) } }, null, 2)
