import { execFile } from "node:child_process"
import os from "node:os"
import fs from "node:fs"
import path from "node:path"
import { readKeys, writeKeys } from "../../../../engine/src/keys.ts"
import { repo } from "../../../../engine/src/places.ts"
import { which } from "../../../../engine/src/platform.ts"
import { sceneFolder } from "../../../../engine/src/narration.ts"
import { readPlan } from "../../../../engine/src/plan.ts"
import { approved, readStops, sectionPut } from "../../../../engine/src/stops.ts"

export interface Driver {
  id: "claude"
  name: string
  find(): string | undefined
  install: string
  command: string | ((chapter: string) => string)
  login(): { state: "signed-in" | "none" | "blocked" | "unknown"; how?: string }
  signIn: string
  keyEnv?: string
}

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

/** The Director is Claude Code: the one agent this app opens. */
export const drivers: Driver[] = [claude]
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
