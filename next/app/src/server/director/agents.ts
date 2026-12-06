// The coding agents the owner may run as a chapter's Director, in the chapter's terminal (terminal.ts): Claude Code,
// Codex, Gemini CLI, OpenCode, Qwen Code, DeepSeek Harness and Devin CLI, each on the owner's own login. The Keys page shows which this machine has
// (found on the PATH, or in the project's own .rt/agents/, where the app installs the ones that are missing).
// Each reaches the app's tools through the files prepareDirector writes in the chapter's folder.
import { execFile, execFileSync, spawn } from "node:child_process"
import os from "node:os"
import fs from "node:fs"
import path from "node:path"
import { readKeys, writeKeys } from "../../../../engine/src/keys.ts"
import { repo } from "../../../../engine/src/places.ts"
import { npmBin, programs, runLine, which, windows } from "../../../../engine/src/platform.ts"
import { sceneFolder } from "../../../../engine/src/narration.ts"
import { readPlan } from "../../../../engine/src/plan.ts"
import { approved, readStops, sectionPut } from "../../../../engine/src/stops.ts"

export interface Driver {
  id: "claude" | "codex" | "antigravity" | "gemini" | "opencode" | "qwen" | "deepseek" | "devin"
  name: string
  /** The program, if this machine has it. */
  find(): string | undefined
  /** How to get it, when it is missing. */
  install?: string
  /** The command that opens it in the chapter's terminal, continuing its last conversation there where it has one,
   *  and acting without asking for each step (the chapter is its workshop); for some agents it depends on where the
   *  chapter stands (Claude Code's model). */
  command: string | ((chapter: string) => string)
  /** Whether it is signed in, read from its own login files in the owner's home (never their contents' secrets). */
  login(): { state: "signed-in" | "none" | "blocked" | "unknown"; how?: string }
  /** How the owner signs it in. */
  signIn: string
  /** The environment variable that gives it an API key instead of a login, where it takes one. */
  keyEnv?: string
}

const agentsDir = path.join(repo, ".rt", "agents")

/** The Director's settings (next/config/director.json): its models, and whether building starts in a new conversation. */
export const directorSettings = () => JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "director.json"), "utf8")) as { think: string; build: string; thinkEffort?: string; buildEffort?: string; newConversation: boolean; scenesPerConversation: number }

/** Claude Code's model for a chapter: the thinking one (plan, story, scripts, look) until the owner approves the look, then
 *  the building one. A chapter made the older way (no look book) builds once its plan is approved. Aliases: Claude Code
 *  takes them to the newest of each. */
export const modelFor = (chapter: string) => {
  const newWay = fs.existsSync(path.join(chapter, "plan", "story.md")) || !approved(chapter, "scripts")
  const { think, build } = directorSettings()
  return approved(chapter, newWay ? "look" : "plan") ? build : think
}

/** How much Claude Code thinks at each step: the building effort once the look is approved and the next section's scripts
 *  are written; the thinking one before that, and whenever words are still to be written. */
export const effortFor = (chapter: string) => {
  const { thinkEffort, buildEffort } = directorSettings()
  const stops = readStops(chapter)
  const next = readPlan(chapter)?.sections.find((s) => !sectionPut(stops, s.n))
  const written = next?.scenes.every((x) => fs.existsSync(path.join(sceneFolder(chapter, x.n), "script.md"))) ?? true
  return approved(chapter, "look") && written ? buildEffort : thinkEffort
}

const onPath = which
const local = (bin: string) => {
  const file = npmBin(agentsDir, bin)
  return fs.existsSync(file) ? file : undefined
}

const home = os.homedir()
const at = (...p: string[]) => path.join(home, ...p)
const readJson = (file: string): Record<string, unknown> | undefined => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>
  } catch {
    return undefined
  }
}

/* Claude Code: its tools come from the chapter's .mcp.json, allowed (and sub-agents denied) by its .claude/settings.json. */
const claude: Driver = {
  id: "claude",
  name: "Claude Code",
  find: () => onPath(["claude"]),
  install: "Install Claude Code from claude.com/claude-code, then sign in once in a terminal (claude).",
  // the model follows the work (config/director.json; the app moves it over, decide.ts)
  command: (chapter) => `claude --continue --permission-mode bypassPermissions --model ${modelFor(chapter)}${effortFor(chapter) ? ` --effort ${effortFor(chapter)}` : ""}`,
  login: () => (readJson(at(".claude", ".credentials.json"))?.claudeAiOauth ? { state: "signed-in", how: "a Claude account" } : { state: "none" }),
  signIn: "Open it in a chapter's terminal and type /login (a Claude subscription), or give it an Anthropic API key below.",
  keyEnv: "ANTHROPIC_API_KEY",
}

/* Codex: its tools from the chapter's .codex/config.toml. */
const codex: Driver = {
  id: "codex",
  name: "Codex",
  find: () => local("codex") ?? onPath(["codex"]),
  install: "npm:@openai/codex",
  command: "codex --dangerously-bypass-approvals-and-sandbox",
  login: () => (fs.existsSync(at(".codex", "auth.json")) ? { state: "signed-in", how: "a ChatGPT account or its key" } : { state: "none" }),
  signIn: "Run codex login in a chapter's terminal (a ChatGPT plan), or give it an OpenAI API key below.",
  keyEnv: "OPENAI_API_KEY",
}

/* Gemini CLI: its tools from the chapter's .gemini/settings.json. */
const gemini: Driver = {
  id: "gemini",
  name: "Gemini CLI",
  find: () => local("gemini") ?? onPath(["gemini"]),
  install: "npm:@google/gemini-cli",
  command: "gemini --approval-mode yolo",
  login: () => {
    const s = readJson(at(".gemini", "settings.json")) as { selectedAuthType?: string; security?: { auth?: { selectedType?: string } } } | undefined
    const type = s?.security?.auth?.selectedType ?? s?.selectedAuthType ?? ""
    if (/api-key|vertex/i.test(type)) return { state: "signed-in", how: type.includes("vertex") ? "Vertex AI" : "a Gemini API key" }
    // Google stopped serving personal accounts in Gemini CLI on 18 June 2026 ("This client is no longer supported
    // for Gemini Code Assist for individuals"): a Google sign-in is there but refused (the owner, 21 Nov)
    if (fs.existsSync(at(".gemini", "oauth_creds.json")) || /oauth|google/i.test(type))
      return { state: "blocked", how: "Google no longer lets personal accounts use Gemini CLI (since 18 June 2026): give it a paid Gemini API key below, or use Antigravity CLI, its successor" }
    return { state: "none" }
  },
  signIn: "Gemini CLI now works only with a paid Gemini API key (below) or Vertex AI: Google moved free personal use to Antigravity CLI.",
  keyEnv: "GEMINI_API_KEY",
}

/* Antigravity CLI (agy): Google's successor to Gemini CLI, free on a personal Google account (a weekly quota). Its
   tools from the chapter's .agents/mcp_config.json; it reads AGENTS.md and GEMINI.md. Its sign-in is kept in Windows'
   credential store, not in a file. */
const antigravity: Driver = {
  id: "antigravity",
  name: "Antigravity CLI",
  find: () => onPath(["agy"]),
  install:
    `Install it ${windows ? "in PowerShell with: winget install Google.AntigravityCLI (or: irm https://antigravity.google/install.ps1 | iex)" : "from https://antigravity.google"}, then close and reopen the app. Sign in with your Google account the first time it opens.`,
  command: "agy --continue --dangerously-skip-permissions",
  login: () => {
    if (!windows) return { state: "unknown", how: "it asks when it opens, if needed" }
    try {
      const list = execFileSync("cmdkey.exe", ["/list"], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] })
      if (/antigravity/i.test(list)) return { state: "signed-in", how: "a Google account" }
    } catch {
      /* no credential list */
    }
    return { state: "unknown", how: "its sign-in is kept in Windows' credential store: it asks when it opens, if needed" }
  },
  signIn: "Open it in a chapter's terminal: it asks you to sign in with Google the first time (free for personal accounts, with a weekly quota).",
}

/* OpenCode: open source, with free models (OpenCode Zen) beside any provider's key; the model is picked in its own
   screen (/models). Its tools and permissions come from the chapter's opencode.json. */
const opencode: Driver = {
  id: "opencode",
  name: "OpenCode",
  find: () => local("opencode") ?? onPath(["opencode"]),
  install: "npm:opencode-ai",
  command: "opencode --continue",
  login: () => {
    const providers = Object.keys(readJson(at(".local", "share", "opencode", "auth.json")) ?? {})
    return providers.length ? { state: "signed-in", how: `connected: ${providers.join(", ")}` } : { state: "none" }
  },
  signIn: "Open it in a chapter's terminal and type /connect: its free models (OpenCode Zen), or any provider's key (DeepSeek, OpenRouter…). Pick the model with /models.",
}

/* Qwen Code: open source (a Gemini CLI fork), on a Qwen account or any provider's key (/auth); the app installs it
   into .rt/agents. Its tools from the chapter's .qwen/settings.json and QWEN.md. */
const qwen: Driver = {
  id: "qwen",
  name: "Qwen Code",
  find: () => local("qwen") ?? onPath(["qwen"]),
  install: "npm:@qwen-code/qwen-code",
  command: "qwen --continue --approval-mode yolo",
  login: () => (fs.existsSync(at(".qwen", "oauth_creds.json")) || (readJson(at(".qwen", "settings.json")) as { security?: { auth?: { selectedType?: string } } } | undefined)?.security?.auth?.selectedType ? { state: "signed-in", how: "its saved sign-in" } : { state: "none" }),
  signIn: "Open it in a chapter's terminal and type /auth: a Qwen account (free), or any provider's key.",
}

/* DeepSeek Harness (dsh): open source, on a DeepSeek API key. It ships no terminal chat, only a web app and ACP (the
   Agent Client Protocol), so the chapter's terminal runs the app's own small chat for it, next/tools/dsh-chat.mjs,
   which drives `dsh --profile acp` with the chapter's folder and the app's tools (its .mcp.json). It reads AGENTS.md
   and CLAUDE.md; its sessions and settings stay in the project (.rt/dsh). (The owner asked for it, 22 Nov.) */
const dshChat = path.join(repo, "next", "tools", "dsh-chat.mjs")
const deepseek: Driver = {
  id: "deepseek",
  name: "DeepSeek Harness",
  find: () => local("dsh") ?? onPath(["dsh"]),
  install: "npm:@deepseek-ai/dsh",
  command: runLine(programs.node, dshChat, "--continue"),
  login: () => {
    if (readKeys()[agentKey("deepseek")] || process.env.DEEPSEEK_API_KEY) return { state: "signed-in", how: "a DeepSeek API key" }
    if (fs.existsSync(path.join(repo, ".rt", "dsh", ".credentials.yaml"))) return { state: "signed-in", how: "its own saved key" }
    return { state: "none" }
  },
  signIn: "Give it a DeepSeek API key below (from platform.deepseek.com). In its chat, /model and /effort choose the model and how hard it thinks.",
  keyEnv: "DEEPSEEK_API_KEY",
}

/* Devin CLI (Cognition): on the owner's Devin plan, with Claude, GPT and its own models (26 Nov, the owner). It reads the
   chapter's .mcp.json, CLAUDE.md and AGENTS.md as they are; its own rules in .devin/config.json (prepareDirector). Its model
   names carry the effort ("claude-opus-5-5-high"): the Director's models and efforts of config/director.json. */
const devinModels: Record<string, string> = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5" }
const devin: Driver = {
  id: "devin",
  name: "Devin CLI",
  find: () => onPath(["devin"]) ?? [path.join(process.env.LOCALAPPDATA ?? at("AppData", "Local"), "devin", "cli", "bin", windows ? "devin.exe" : "devin"), at(".local", "bin", "devin")].find((f) => fs.existsSync(f)),
  install: `Install it ${windows ? "in PowerShell with: irm https://static.devin.ai/cli/setup.ps1 | iex" : "with: curl -fsSL https://cli.devin.ai/install.sh | bash"}, then close and reopen the app. Sign in the first time it opens (or: devin auth login).`,
  command: (chapter) => {
    const model = devinModels[modelFor(chapter)]
    const effort = effortFor(chapter)
    // it refuses --continue where it has no conversation yet ("No sessions to continue in this directory"), and its own list
    // is a screen, not text: the app marks a chapter once it has opened Devin there
    const mark = path.join(chapter, ".devin", "opened")
    const before = fs.existsSync(mark)
    fs.mkdirSync(path.dirname(mark), { recursive: true })
    fs.writeFileSync(mark, new Date().toISOString() + "\n")
    return `devin${before ? " --continue" : ""} --permission-mode dangerous --respect-workspace-trust false${model ? ` --model ${model}${effort ? `-${effort}` : ""}` : ` --model ${modelFor(chapter)}`}`
  },
  login: () =>
    [path.join(process.env.APPDATA ?? at("AppData", "Roaming"), "devin", "credentials.toml"), at(".local", "share", "devin", "credentials.toml"), at(".config", "devin", "credentials.toml")].some((f) => fs.existsSync(f))
      ? { state: "signed-in", how: "a Devin account" }
      : { state: "none" },
  signIn: "Open it in a chapter's terminal: it asks you to sign in the first time (or run devin auth login). It uses your Devin plan's quota.",
}

export const drivers: Driver[] = [claude, codex, antigravity, gemini, opencode, qwen, deepseek, devin]
export const driverOf = (id: string) => drivers.find((d) => d.id === id)
export const driverNamed = (name: string) => drivers.find((d) => d.name === name)
/** The command that opens an agent for this chapter; `fresh`, in a new conversation (its last one stays in its own
 *  history) instead of continuing it. */
export function commandFor(d: Driver, chapter: string, fresh = false) {
  const command = typeof d.command === "string" ? d.command : d.command(chapter)
  return fresh ? command.replace(/\s--continue\b/, "") : command
}

/** An agent's version, asked once and kept (a .cmd launcher runs through the shell). */
const versions = new Map<string, Promise<string | undefined>>()
function versionOf(program: string) {
  if (!versions.has(program))
    versions.set(
      program,
      new Promise((resolve) =>
        execFile(/\.cmd$/i.test(program) ? `"${program}"` : program, ["--version"], { timeout: 15_000, windowsHide: true, shell: /\.cmd$/i.test(program) }, (_e, out) =>
          resolve(/\d+\.\d+[\w.\-]*/.exec(String(out ?? ""))?.[0]),
        ),
      ),
    )
  return versions.get(program)!
}

const agentKey = (id: string) => `agent:${id}`

/** Every agent: on this machine or not (its version), signed in or not, and its API key (masked) where it takes one. */
export async function agentsView() {
  const keys = readKeys()
  return Promise.all(
    drivers.map(async (d) => {
      const program = d.find()
      const k = keys[agentKey(d.id)]
      return {
        id: d.id,
        name: d.name,
        found: !!program,
        version: program ? await versionOf(program) : undefined,
        install: d.install,
        login: d.login(),
        signIn: d.signIn,
        keyEnv: d.keyEnv,
        key: k ? `${k.slice(0, 3)}••••${k.slice(-4)}` : null,
      }
    }),
  )
}

/** Saves (or, empty, removes) the API key an agent is given instead of its login. */
export function saveAgentKey(id: string, value: string) {
  const d = driverOf(id)
  if (!d?.keyEnv) throw new Error(`${d?.name ?? id} takes no key here: it is set up in its own screen`)
  const keys = readKeys()
  if (value.trim()) keys[agentKey(id)] = value.trim()
  else delete keys[agentKey(id)]
  writeKeys(keys)
  return { saved: true }
}

/** The environment that gives each agent its API key, where the owner set one (the chapter's terminal adds it). */
export function agentKeyEnv(): Record<string, string> {
  const keys = readKeys()
  const env: Record<string, string> = {}
  for (const d of drivers) if (d.keyEnv && keys[agentKey(d.id)]) env[d.keyEnv] = keys[agentKey(d.id)]!
  return env
}

/** Installs a missing npm-based agent into the project's own .rt/agents/ (nothing goes to the owner's user folder). */
export function installAgent(id: string) {
  const d = driverOf(id)
  if (!d?.install?.startsWith("npm:")) throw new Error(`${d?.name ?? id} is not installed by the app: ${d?.install ?? ""}`)
  fs.mkdirSync(agentsDir, { recursive: true })
  if (!fs.existsSync(path.join(agentsDir, "package.json"))) fs.writeFileSync(path.join(agentsDir, "package.json"), '{ "private": true }\n')
  const npm = programs.npm
  return new Promise<void>((resolve, reject) => {
    const child = spawn(`"${npm}"`, ["install", "--no-audit", "--no-fund", d.install!.slice(4)], { cwd: agentsDir, shell: true, windowsHide: true })
    let err = ""
    child.stderr.on("data", (x: Buffer) => (err += x.toString()))
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`installing ${d.name} failed: ${err.slice(-400)}`))))
  })
}
