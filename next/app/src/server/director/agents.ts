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
  find(): string | undefined
  install?: string
  command: string | ((chapter: string) => string)
  login(): { state: "signed-in" | "none" | "blocked" | "unknown"; how?: string }
  signIn: string
  keyEnv?: string
}

const agentsDir = path.join(repo, ".rt", "agents")

export const directorSettings = () => JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "director.json"), "utf8")) as { think: string; build: string; thinkEffort?: string; buildEffort?: string; newConversation: boolean; scenesPerConversation: number }

export const modelFor = (chapter: string) => {
  const newWay = fs.existsSync(path.join(chapter, "plan", "story.md")) || !approved(chapter, "scripts")
  const { think, build } = directorSettings()
  return approved(chapter, newWay ? "look" : "plan") ? build : think
}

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

const claude: Driver = {
  id: "claude",
  name: "Claude Code",
  find: () => onPath(["claude"]),
  install: "Install Claude Code from claude.com/claude-code, then sign in once in a terminal (claude).",
  command: (chapter) => `claude --continue --permission-mode bypassPermissions --model ${modelFor(chapter)}${effortFor(chapter) ? ` --effort ${effortFor(chapter)}` : ""}`,
  login: () => (readJson(at(".claude", ".credentials.json"))?.claudeAiOauth ? { state: "signed-in", how: "a Claude account" } : { state: "none" }),
  signIn: "Open it in a chapter's terminal and type /login (a Claude subscription), or give it an Anthropic API key below.",
  keyEnv: "ANTHROPIC_API_KEY",
}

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
    if (fs.existsSync(at(".gemini", "oauth_creds.json")) || /oauth|google/i.test(type))
      return { state: "blocked", how: "Google no longer lets personal accounts use Gemini CLI (since 18 June 2026): give it a paid Gemini API key below, or use Antigravity CLI, its successor" }
    return { state: "none" }
  },
  signIn: "Gemini CLI now works only with a paid Gemini API key (below) or Vertex AI: Google moved free personal use to Antigravity CLI.",
  keyEnv: "GEMINI_API_KEY",
}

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
    }
    return { state: "unknown", how: "its sign-in is kept in Windows' credential store: it asks when it opens, if needed" }
  },
  signIn: "Open it in a chapter's terminal: it asks you to sign in with Google the first time (free for personal accounts, with a weekly quota).",
}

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

const qwen: Driver = {
  id: "qwen",
  name: "Qwen Code",
  find: () => local("qwen") ?? onPath(["qwen"]),
  install: "npm:@qwen-code/qwen-code",
  command: "qwen --continue --approval-mode yolo",
  login: () => (fs.existsSync(at(".qwen", "oauth_creds.json")) || (readJson(at(".qwen", "settings.json")) as { security?: { auth?: { selectedType?: string } } } | undefined)?.security?.auth?.selectedType ? { state: "signed-in", how: "its saved sign-in" } : { state: "none" }),
  signIn: "Open it in a chapter's terminal and type /auth: a Qwen account (free), or any provider's key.",
}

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

const devinModels: Record<string, string> = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5" }
const devin: Driver = {
  id: "devin",
  name: "Devin CLI",
  find: () => onPath(["devin"]) ?? [path.join(process.env.LOCALAPPDATA ?? at("AppData", "Local"), "devin", "cli", "bin", windows ? "devin.exe" : "devin"), at(".local", "bin", "devin")].find((f) => fs.existsSync(f)),
  install: `Install it ${windows ? "in PowerShell with: irm https://static.devin.ai/cli/setup.ps1 | iex" : "with: curl -fsSL https://cli.devin.ai/install.sh | bash"}, then close and reopen the app. Sign in the first time it opens (or: devin auth login).`,
  command: (chapter) => {
    const model = devinModels[modelFor(chapter)]
    const effort = effortFor(chapter)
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
export function commandFor(d: Driver, chapter: string, fresh = false) {
  const command = typeof d.command === "string" ? d.command : d.command(chapter)
  return fresh ? command.replace(/\s--continue\b/, "") : command
}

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

export function saveAgentKey(id: string, value: string) {
  const d = driverOf(id)
  if (!d?.keyEnv) throw new Error(`${d?.name ?? id} takes no key here: it is set up in its own screen`)
  const keys = readKeys()
  if (value.trim()) keys[agentKey(id)] = value.trim()
  else delete keys[agentKey(id)]
  writeKeys(keys)
  return { saved: true }
}

export function agentKeyEnv(): Record<string, string> {
  const keys = readKeys()
  const env: Record<string, string> = {}
  for (const d of drivers) if (d.keyEnv && keys[agentKey(d.id)]) env[d.keyEnv] = keys[agentKey(d.id)]!
  return env
}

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
