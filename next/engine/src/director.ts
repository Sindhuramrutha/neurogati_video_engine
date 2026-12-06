// Makes a chapter folder ready for its Director (plan item 27): open the folder in any coding agent, say "be the
// Director", and it knows its job and has the app's tools.
//   DIRECTOR.md                      the brief (from src/briefs/), filled in for this chapter
//   CLAUDE.md, AGENTS.md, GEMINI.md each agent's own instruction file, pointing at DIRECTOR.md
//   .mcp.json + .claude/settings.json   Claude Code: the app's tools, allowed for this folder
//   .gemini/settings.json            Gemini CLI
//   .qwen/settings.json, QWEN.md     Qwen Code
//   .codex/config.toml               Codex (a project config, read when the folder is trusted)
//   .agents/mcp_config.json          Antigravity CLI (agy)
//   .devin/config.json               Devin CLI: its rules (it reads .mcp.json and CLAUDE.md as they are)
//   opencode.json                    OpenCode: the app's tools, and its own tools allowed without asking
// Every connection runs next/tools/mcp-bridge.mjs, which carries the agent's tool calls to the running app on this
// machine. Antigravity keeps its tools in its own settings: the app shows the lines to paste (antigravityConfig).
// Written again whenever the app prepares the Director, so the briefs follow the app.
import fs from "node:fs"
import path from "node:path"
import { readInstructions } from "./identity.ts"
import { chapterNames, pipeline, repo } from "./places.ts"
import { programs } from "./platform.ts"
import directorBrief from "./briefs/director.md" with { type: "text" }
import promoBrief from "./briefs/promo.md" with { type: "text" }
import { isPromo, writeCourseIndex } from "./promo.ts"
import { bringRigs, bringSceneMaker } from "./props.ts"
import { skillLines } from "./skills.ts"

const node = programs.node
const bridge = path.join(repo, "next", "tools", "mcp-bridge.mjs")
const guide = path.join(repo, "next", "vendor", "hyperframes", "skills", "hyperframes")

/** The chapter's id, as the app names it: "courses/<course>/<chapter>". */
export const chapterId = (chapter: string) => path.relative(pipeline, chapter).replaceAll("\\", "/")

const fill = (text: string, chapter: string) => {
  const n = chapterNames(chapter)
  return text.replaceAll("{{chapter-name}}", n.chapter).replaceAll("{{course-name}}", n.course).replaceAll("{{hyperframes-guide}}", guide.replaceAll("\\", "/")).replaceAll("{{skills}}", skillLines()).replaceAll("{{instructions}}", () => readInstructions(chapter) || "None yet.")
}

/** The command that connects an agent to the app's tools for this chapter. */
export const toolCommand = (chapter: string) => ({ command: node, args: [bridge, "--chapter", chapterId(chapter)] })

const pointer = (agent: string) =>
  `# ${agent}: this folder is a chapter of the Explainer\n\nWhen the owner asks you to be the Director (or to work on this chapter), read DIRECTOR.md and follow it.\n`

/** One Director, no swarm, ever (the owner, 25 Nov): Claude Code's tools that start other agents, and starting one from a
 *  shell, are denied (a denial holds in every permission mode). */
const NO_SWARM = ["Agent", "Task", "Workflow", "TeamCreate", "SendMessage", "RemoteTrigger", "CronCreate", ...["claude", "codex", "gemini", "opencode", "agy", "qwen", "dsh", "devin"].flatMap((c) => [`Bash(${c}:*)`, `PowerShell(${c}:*)`])]

/** Asked before every command, and every file it reads or writes (tools/director-guard.mjs): no browser of its own,
 *  nothing changed outside its chapter, the owner's keys out of reach, no command that harms the machine. */
const guard = (chapter: string) => [node, path.join(repo, "next", "tools", "director-guard.mjs"), chapter].map((p) => `"${p.replaceAll("\\", "/")}"`).join(" ")

/** Libraries a scene may load from the chapter itself (27 Nov: equations and code on screen), so a render needs no
 *  network: KaTeX for maths, highlight.js for code. compositions/_lib/README.md says how. */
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
    // an install without them: the skills say to ask the app's owner (report_problem)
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
  // a course's promo (4 Dec) has its own brief, and the course as it stands now
  const promo = isPromo(chapter)
  if (promo) writeCourseIndex(chapter)
  write("DIRECTOR.md", fill(promo ? promoBrief : directorBrief, chapter))
  write("CLAUDE.md", pointer("Claude Code"))
  write("AGENTS.md", pointer("Codex / OpenCode / Antigravity CLI"))
  write("GEMINI.md", pointer("Gemini CLI"))
  write("QWEN.md", pointer("Qwen Code"))

  const tools = toolCommand(chapter)
  write(".mcp.json", JSON.stringify({ mcpServers: { explainer: tools } }, null, 2) + "\n")
  // the app's tools allowed in this folder, without asking each time (they act only on this chapter); its thinking
  // summarised, so the owner can follow it in the app; one agent does the whole chapter (it starts no others)
  // and the text before the owner's edits is out of its reach: the edited source/content.md is the only source
  // (21 Nov: the Director read past the owner's edits and asked about a picture they had cut)
  write(
    ".claude/settings.json",
    JSON.stringify({ enableAllProjectMcpServers: true, showThinkingSummaries: true, permissions: { allow: ["mcp__explainer"], deny: [...NO_SWARM, "Read(./source/original.md)"] }, hooks: { PreToolUse: [{ matcher: "Bash|PowerShell|Write|Edit|NotebookEdit|Read|Grep|Glob", hooks: [{ type: "command", command: guard(chapter) }] }] } }, null, 2) + "\n",
  )
  // Devin CLI reads .mcp.json and CLAUDE.md as they are; its own rules: the app's tools allowed. No Exec(...) denials: with them
  // it asked the owner before every long shell line, even in its dangerous mode (26 Nov), and a Director that waits is worse;
  // no other agent and no browser of its own are in the brief and the skills
  write(".devin/config.json", JSON.stringify({ permissions: { allow: ["mcp__explainer__*"], deny: ["Read(source/original.md)"] } }, null, 2) + "\n")
  write(".gemini/settings.json", JSON.stringify({ mcpServers: { explainer: { ...tools, trust: true } } }, null, 2) + "\n")
  write(".qwen/settings.json", JSON.stringify({ mcpServers: { explainer: { ...tools, trust: true } } }, null, 2) + "\n")
  // Antigravity CLI (agy): a workspace's tools in .agents/mcp_config.json; renders and checks take minutes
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

  // these files are made by the app for this machine: they stay out of the chapter's history
  const ignore = path.join(chapter, ".gitignore")
  const have = fs.existsSync(ignore) ? fs.readFileSync(ignore, "utf8") : ""
  const want = [...(promo ? ["COURSE.md"] : []), ".mcp.json", ".claude/", ".devin/", ".gemini/", ".qwen/", ".codex/", ".agents/", "opencode.json", "CLAUDE.md", "AGENTS.md", "GEMINI.md", "QWEN.md", "DIRECTOR.md"]
  const missing = want.filter((w) => !have.split(/\r?\n/).includes(w))
  if (missing.length) fs.writeFileSync(ignore, (have && !have.endsWith("\n") ? have + "\n" : have) + missing.join("\n") + "\n")
}

/** For Antigravity (its tools live in its own settings): the lines the owner pastes there, once per chapter. */
export const antigravityConfig = (chapter: string) =>
  JSON.stringify({ mcpServers: { [`explainer-${path.basename(chapter)}`]: toolCommand(chapter) } }, null, 2)
