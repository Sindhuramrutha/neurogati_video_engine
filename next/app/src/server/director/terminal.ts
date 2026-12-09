import fs from "node:fs"
import path from "node:path"
import pty, { type IPty } from "@lydell/node-pty"
import { prepareDirector } from "../../../../engine/src/director.ts"
import { repo } from "../../../../engine/src/places.ts"
import { childrenLater, childrenOf, clearScreen, shell } from "../../../../engine/src/platform.ts"
import { trustChapter } from "../../../../engine/src/trust.ts"
import { closing } from "../../../../engine/src/processes.ts"
import { agentKeyEnv, commandFor, driverNamed } from "./agents.ts"
import { saveText } from "../../../../engine/src/safe.ts"

interface Term {
  p: IPty
  alive: boolean
  opened?: number
  seen?: { at: number; lines: string[]; looking?: boolean }
  last: number
  limit?: { said: string; until: number; over?: boolean; busy: number }
}

const terms = new Map<string, Term>()
const screens = new Map<string, string>()
const watchers = new Map<string, Set<(data: string) => void>>()
const MOST = 500_000

const show = (chapter: string, data: string) => {
  screens.set(chapter, ((screens.get(chapter) ?? "") + data).slice(-MOST))
  for (const w of watchers.get(chapter) ?? []) w(data)
}
const note = (chapter: string, text: string) => show(chapter, `\r\n\x1b[2m${text}\x1b[0m\r\n`)

const running = (chapter: string) => {
  const t = terms.get(chapter)
  return t?.alive ? t : undefined
}

export function openTerminal(chapter: string, size = { cols: 120, rows: 36 }) {
  const open = running(chapter)
  if (open) return open
  prepareDirector(chapter)
  trustChapter(chapter)
  const env: Record<string, string> = { ...(process.env as Record<string, string>), TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "xterm.js" }
  delete env.ELECTRON_RUN_AS_NODE
  for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "npm_config_cache", "npm_config_devdir", "BUN_INSTALL_CACHE_DIR"]) delete env[k]
  for (const k of Object.keys(env)) if (k.startsWith("OPENCODE_")) delete env[k]
  Object.assign(env, agentKeyEnv())
  env.PATH = `${path.join(repo, ".rt", "agents", "node_modules", ".bin")}${path.delimiter}${env.PATH ?? env.Path ?? ""}`
  const s = shell()
  const p = pty.spawn(s.file, s.args, { name: "xterm-256color", cols: size.cols, rows: size.rows, cwd: chapter, env })
  const t: Term = { p, alive: true, last: Date.now() }
  terms.set(chapter, t)
  note(chapter, "This chapter's terminal. Start your agent here (the buttons above, or claude, agy, opencode, qwen, codex, devin) and tell it: Be the Director of this chapter.")
  p.onData((d) => {
    t.last = Date.now()
    show(chapter, d)
  })
  p.onExit(() => {
    t.alive = false
    note(chapter, "The terminal closed. It opens again when you come back to this page.")
  })
  return t
}

const inside = (t: Term): string[] => childrenOf(t.p.pid)

const agentInside = (t: Term) => inside(t).length > 0

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function quiet(t: Term, still: number, most: number) {
  const since = Date.now()
  while (Date.now() - t.last < still && Date.now() - since < most) await sleep(250)
  return Date.now() - t.last >= still
}

export async function startAnew(chapter: string, command: string, job: string) {
  const t = running(chapter)
  if (!t || !agentInside(t)) {
    if (!left.has(chapter)) return
    left.delete(chapter)
    await runAgent(chapter, command, true, job)
    return
  }
  if (!(await quiet(t, 8000, 20 * 60_000))) return note(chapter, "The app could not start a new conversation (the Director kept working).")
  if (asking(chapter)) return
  await runAgent(chapter, command, true, job)
}

export const wordsJob = (section: number) =>
  `You are the Director of this chapter, in a new conversation. Section ${section} comes next: if plan/choices.md or the owner's instructions say to wait before it, end your turn. Else read DIRECTOR.md, then using-the-app, teaching, story-and-script and direction, then plan/choices.md, plan/story.md, plan/taught.md, the section before's scripts (its last two only), and section ${section}'s share of the source and its pictures. Write its part of plan/story.md, its lessons, concepts, scripts and hand-offs, heard back once and mended, at the standard of the sections before; ask the scripts stop. While its voice is made: its part of plan/film-map.md and of the colour script in plan/look.md. Then end your turn: the app opens the building by itself.`

export const buildJob = (section: number, scenes: number[], last: boolean, improving = false) =>
  `You are the Director of this chapter, in a new, short conversation: the thinking is done and written down. Read DIRECTOR.md, then using-the-app, storyboard-and-motion, look-and-pictures and composition, then plan/choices.md, plan/film-map.md, plan/look.md, compositions/_rig/README.md if it is there, plan/boards/section-${section}.md, and only these scenes' lessons, scripts and cues. ` +
  (improving ? `Section ${section} is being IMPROVED, not remade: read the improving skill and plan/improve.md first; what is good stays. ` : "") +
  (scenes.length
    ? `Make scene${scenes.length === 1 ? "" : "s"} ${scenes.join(", ")} of section ${section}: board, pictures, build, look_at_scene, mend, to the standard of the style frames and to each scene's weight in the film map. ${last ? `Then finish the section (finishing skill) and ask its stop.` : `Then call part_done and end your turn: the app opens a new conversation for the rest.`}`
    : `Section ${section}'s scenes are all built: look through them yourself against the chapter's standard (look_at_standard), check_section for what is broken, then ask its stop.`)

export function agentIdle(chapter: string, still: number) {
  const t = running(chapter)
  if (!t || Date.now() - t.last < still) return false
  return !asking(chapter) && agentInside(t)
}

const lately = (chapter: string, most = 2500) => (screens.get(chapter) ?? "").slice(-most).replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\s/g, "")
const asking = (chapter: string) => /entertoselect|submitanswers|esctoskip|tonavigate|entertoconfirm/i.test(lately(chapter))

const AGENTS: [RegExp, string][] = [
  [/dsh-chat/i, "DeepSeek Harness"],
  [/\bdevin/i, "Devin CLI"],
  [/claude/i, "Claude Code"],
  [/\bagy/i, "Antigravity CLI"],
  [/gemini/i, "Gemini CLI"],
  [/opencode/i, "OpenCode"],
  [/qwen/i, "Qwen Code"],
  [/codex/i, "Codex"],
]

export interface AgentState {
  name?: string
  working?: boolean
  asking?: boolean
  limit?: string
  waiting?: number
  quiet?: number
}

const limitOn = (chapter: string) => /hityour[\w-]*limit.{0,3}resets([\d:]+[ap]m)/i.exec(lately(chapter, 3000))?.[1]

export function limitEnds(said: string, now = new Date()): number {
  const [, h, m = "0", half] = /^(\d+)(?::(\d+))?([ap]m)$/i.exec(said) ?? []
  if (!h) return Infinity
  const d = new Date(now)
  d.setHours((Number(h) % 12) + (half!.toLowerCase() === "pm" ? 12 : 0), Number(m), 0, 0)
  if (d < now) d.setDate(d.getDate() + 1)
  return d.getTime() - now.getTime() > 5.5 * 3600_000 ? d.getTime() - 24 * 3600_000 : d.getTime()
}

setInterval(() => {
  for (const [chapter, t] of terms) {
    const said = t.alive ? limitOn(chapter) : undefined
    if (!said) {
      t.limit = undefined
      continue
    }
    if (t.limit?.said !== said) t.limit = { said, until: limitEnds(said), busy: 0 }
    const l = t.limit
    if (l.over) continue
    l.busy = Date.now() - t.last < 12_000 ? l.busy + 1 : 0
    if (l.busy >= 3 && Date.now() > l.until) l.over = true
  }
}, 10_000).unref()

export function agentState(chapter: string): AgentState {
  const waiting = outbox(chapter).length
  const t = running(chapter)
  if (!t) return waiting ? { waiting } : {}
  const seen = t.seen
  if (!seen || (!seen.looking && Date.now() - seen.at > 15_000)) {
    t.seen = { at: seen?.at ?? 0, lines: seen?.lines ?? [], looking: true }
    childrenLater(t.p.pid, (lines) => (t.seen = { at: Date.now(), lines: lines ?? seen?.lines ?? [] }))
  }
  const line = (t.seen?.lines ?? []).join(" ")
  if (!line) return waiting ? { waiting } : {}
  const name = AGENTS.find(([re]) => re.test(line))?.[1] ?? line.split(" ")[0] ?? "an agent"
  const limit = t.limit?.over ? undefined : limitOn(chapter)
  const still = Math.floor((Date.now() - t.last) / 60_000)
  return { name, working: Date.now() - t.last < 12_000, ...(still >= 15 ? { quiet: still } : {}), ...(asking(chapter) ? { asking: true } : {}), ...(limit ? { limit } : {}), ...(waiting ? { waiting } : {}) }
}

const outboxFile = (chapter: string) => path.join(chapter, ".director", "outbox.json")
function outbox(chapter: string): string[] {
  try {
    return JSON.parse(fs.readFileSync(outboxFile(chapter), "utf8")) as string[]
  } catch {
    return []
  }
}
function keepOutbox(chapter: string, list: string[]) {
  fs.mkdirSync(path.dirname(outboxFile(chapter)), { recursive: true })
  if (list.length) saveText(outboxFile(chapter), JSON.stringify(list, null, 2) + "\n")
  else fs.rmSync(outboxFile(chapter), { force: true })
}
const type = (t: Term, text: string) => {
  t.p.write(`\x1b[200~${text}\x1b[201~`)
  setTimeout(() => t.alive && t.p.write("\r"), 250)
}
setInterval(() => {
  for (const [chapter, t] of terms) {
    if (!t.alive || Date.now() - (t.opened ?? 0) < 25_000) continue
    const list = outbox(chapter)
    if (!list.length || asking(chapter) || !agentInside(t)) continue
    keepOutbox(chapter, [])
    type(t, list.length === 1 ? list[0]! : `Meanwhile: ${list.map((m, i) => `(${i + 1}) ${m}`).join(" ")}`)
  }
}, 10_000).unref()

export function tellDirector(chapter: string, text: string): "now" | "later" {
  const t = running(chapter)
  if (t && Date.now() - (t.opened ?? 0) > 25_000 && !asking(chapter) && agentInside(t)) {
    type(t, text)
    return "now"
  }
  keepOutbox(chapter, [...outbox(chapter), text])
  note(chapter, `The app will tell the Director: ${text}`)
  if (left.has(chapter) && !(t && agentInside(t))) reopen(chapter, left.get(chapter)!)
  return "later"
}

interface Open {
  agent: string
  working: boolean
  at: string
}
const openFile = (chapter: string) => path.join(chapter, ".director", "open.json")
const left = new Map<string, string>()
export const leftOpen = (chapter: string) => left.get(chapter)
setInterval(() => {
  if (closing()) return
  for (const [chapter, t] of terms) {
    if (!t.alive || Date.now() - (t.opened ?? 0) < 25_000) continue
    const s = agentState(chapter)
    if (s.name) {
      fs.mkdirSync(path.dirname(openFile(chapter)), { recursive: true })
      saveText(openFile(chapter), JSON.stringify({ agent: s.name, working: !s.limit && !!(s.working || s.asking), at: new Date().toISOString() } satisfies Open) + "\n")
    } else if (t.seen?.at) fs.rmSync(openFile(chapter), { force: true })
  }
}, 30_000).unref()

function reopen(chapter: string, agent: string) {
  left.delete(chapter)
  const d = driverNamed(agent)
  if (!d?.find()) return
  try {
    saveText(reopenedFile(chapter), JSON.stringify({ at: new Date().toISOString(), agent }) + "\n")
  } catch {}
  void runAgent(chapter, commandFor(d, chapter)).catch((e: Error) => console.error(`${chapter}: ${e.message}`))
}
const reopenedFile = (chapter: string) => path.join(chapter, ".director", "reopened.json")
export function reopened(chapter: string): { at: string; agent: string } | undefined {
  try {
    return JSON.parse(fs.readFileSync(reopenedFile(chapter), "utf8")) as { at: string; agent: string }
  } catch {
    return undefined
  }
}
export const reopenedSeen = (chapter: string) => fs.rmSync(reopenedFile(chapter), { force: true })

export async function reopenDirectors(chapters: string[]) {
  for (const chapter of chapters) {
    let was: Open
    try {
      was = JSON.parse(fs.readFileSync(openFile(chapter), "utf8")) as Open
    } catch {
      continue
    }
    fs.rmSync(openFile(chapter), { force: true })
    if (Date.now() - Date.parse(was.at) > 24 * 3600_000) continue
    left.set(chapter, was.agent)
    if (!was.working) {
      if (outbox(chapter).length) reopen(chapter, was.agent)
      continue
    }
    tellDirector(chapter, "The app was closed and opened again while you worked. Go on from where you were (look at your files first: your last step may be half done). If you were asking the owner something, ask it again.")
    await sleep(8000)
  }
}

export async function closeAgent(chapter: string) {
  reopenedSeen(chapter)
  const t = running(chapter)
  if (!t || !agentInside(t)) return
  t.p.write("\x03")
  await sleep(500)
  t.p.write("\x03")
  for (let i = 0; i < 30 && agentInside(t); i++) await sleep(400)
  t.seen = undefined
  if (agentInside(t)) throw new Error("the agent running here did not close: close it yourself (/exit), then Start fresh again")
}

export async function runAgent(chapter: string, command: string, fresh = false, job = "Be the Director of this chapter: read DIRECTOR.md, then start with chapter_status.", intention = "") {
  const t = openTerminal(chapter)
  if (agentInside(t)) {
    if (!fresh) throw new Error("an agent is already running in this terminal: close it first (/exit, or Ctrl+C twice), or choose Start fresh")
    await closeAgent(chapter)
  }
  await quiet(t, 800, 15_000)
  if (fresh) {
    t.p.write(clearScreen)
    await quiet(t, 600, 5000)
  }
  t.opened = Date.now()
  t.seen = undefined
  t.p.write(command)
  await sleep(150)
  t.p.write("\r")
  const told = fresh ? job + (intention ? `\n\nThe owner's intention for this chapter (also in plan/intention.md):\n${intention}` : "") : intention ? `The owner's intention for this chapter (kept in plan/intention.md):\n${intention}` : ""
  if (told)
    void (async () => {
      await sleep(5000)
      await quiet(t, 3000, 90_000)
      if (!agentInside(t)) return
      t.p.write(`\x1b[200~${told}\x1b[201~`)
      await sleep(250)
      t.p.write("\r")
    })()
  return { started: true }
}

export function escape(chapter: string) {
  running(chapter)?.p.write("\x1b")
  return { sent: true }
}

export function dropTerminal(chapter: string) {
  const t = running(chapter)
  if (t) t.p.kill()
  terms.delete(chapter)
  screens.delete(chapter)
}

export function forgetScreen(chapter: string) {
  screens.delete(chapter)
  for (const w of watchers.get(chapter) ?? []) w("\x1b[2J\x1b[3J\x1b[H")
  note(chapter, "This chapter's past work was deleted: a clean board. The next agent opened here starts a new conversation.")
}

export function typeKeys(chapter: string, data: string) {
  running(chapter)?.p.write(data)
}

export function resizeTerminal(chapter: string, cols: number, rows: number) {
  if (cols > 10 && rows > 4) running(chapter)?.p.resize(Math.floor(cols), Math.floor(rows))
}

export function watchTerminal(chapter: string, each: (data: string) => void) {
  const set = watchers.get(chapter) ?? new Set()
  watchers.set(chapter, set)
  const lately = screens.get(chapter)
  if (lately) each(lately)
  set.add(each)
  return () => set.delete(each)
}

process.on("exit", () => {
  for (const t of terms.values()) if (t.alive) t.p.kill()
})
