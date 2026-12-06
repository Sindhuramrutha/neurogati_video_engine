// A chapter's terminal on the Director page (21 Nov, the owner's choice: "just put a simple terminal here"): a plain
// PowerShell in the chapter's folder, drawn by xterm.js over a WebSocket. The owner runs their own agent in it
// (claude, opencode, qwen, gemini, codex), which reads the chapter's DIRECTOR.md and reaches the app's tools.
// The app's own news (a section's video finished) is typed in as a message only while an agent is running there;
// at the bare prompt it is shown as a note, never run as a command.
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
  /** when an agent was last opened in it: it is given no message before it has settled */
  opened?: number
  /** the programs in it, as last looked up (agentState) */
  seen?: { at: number; lines: string[]; looking?: boolean }
  /** the last time its screen changed: something is working while it keeps drawing */
  last: number
  /** a usage limit it shows: its words, when it ends, and whether it is behind us (the words stay on the screen) */
  limit?: { said: string; until: number; over?: boolean; busy: number }
}

const terms = new Map<string, Term>()
/** what each chapter's screen has drawn lately (shown again to a page that opens), and who is watching it */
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

/** Opens the chapter's terminal (a PowerShell in its folder), if it is not open already. */
export function openTerminal(chapter: string, size = { cols: 120, rows: 36 }) {
  const open = running(chapter)
  if (open) return open
  prepareDirector(chapter) // the brief, the skills' paths and every agent's connection to the app's tools, current
  trustChapter(chapter) // no "do you trust this folder?" from the agents: the owner's standing choice
  const env: Record<string, string> = { ...(process.env as Record<string, string>), TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "xterm.js" }
  delete env.ELECTRON_RUN_AS_NODE
  // the page draws it with xterm.js, a full terminal: said, so Devin CLI does not take it for the old Windows console
  // ("Unsupported terminal", 26 Nov)
  // the owner's own agents run as in their own terminal: their settings and logins, not the project's tool folders
  // (21 Nov: XDG_* pointed OpenCode at the old harness's setup)
  for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "npm_config_cache", "npm_config_devdir", "BUN_INSTALL_CACHE_DIR"]) delete env[k]
  // nor the old harness's OpenCode settings (next/config: OmniRoute and its job lists; OpenCode wrote its own files there)
  for (const k of Object.keys(env)) if (k.startsWith("OPENCODE_")) delete env[k]
  // the API keys the owner gave agents instead of their logins (Settings > Agents)
  Object.assign(env, agentKeyEnv())
  // the agents the app installed for this project (.rt/agents) run by name too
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

/** The programs running inside the terminal now (besides the shell's own console): each one's name and command line. */
const inside = (t: Term): string[] => childrenOf(t.p.pid)

/** Whether an agent (any program besides the shell itself) is running inside the terminal now. */
const agentInside = (t: Term) => inside(t).length > 0

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Waits until the terminal has drawn nothing for `still` ms (an agent's turn is over), at most `most` ms. */
async function quiet(t: Term, still: number, most: number) {
  const since = Date.now()
  while (Date.now() - t.last < still && Date.now() - since < most) await sleep(250)
  return Date.now() - t.last >= still
}

/**
 * The same Director, in a new conversation (25 Nov: chapter 9's had grown to 400,000 tokens by the time it built, so every
 * step was dear). Its thinking is written in the chapter's files; the old conversation stays in the agent's own history.
 * Waits for the Director's turn to end, at most 20 minutes. Any agent: the one open there is opened anew.
 */
export async function startAnew(chapter: string, command: string, job: string) {
  const t = running(chapter)
  if (!t || !agentInside(t)) {
    // closed with the app, and the app opened again: opened for this (25 Nov: section 3 waited for nobody)
    if (!left.has(chapter)) return
    left.delete(chapter)
    await runAgent(chapter, command, true, job)
    return
  }
  if (!(await quiet(t, 8000, 20 * 60_000))) return note(chapter, "The app could not start a new conversation (the Director kept working).")
  if (asking(chapter)) return
  await runAgent(chapter, command, true, job)
}

/** What a Director is told when the next section's words begin. */
export const wordsJob = (section: number) =>
  `You are the Director of this chapter, in a new conversation. Section ${section} comes next: if plan/choices.md or the owner's instructions say to wait before it, end your turn. Else read DIRECTOR.md, then using-the-app, teaching, story-and-script and direction, then plan/choices.md, plan/story.md, plan/taught.md, the section before's scripts (its last two only), and section ${section}'s share of the source and its pictures. Write its part of plan/story.md, its lessons, concepts, scripts and hand-offs, heard back once and mended, at the standard of the sections before; ask the scripts stop. While its voice is made: its part of plan/film-map.md and of the colour script in plan/look.md. Then end your turn: the app opens the building by itself.`

/** What a Director is told at the start of a building conversation: some scenes of a section, or its finishing. */
export const buildJob = (section: number, scenes: number[], last: boolean, improving = false) =>
  `You are the Director of this chapter, in a new, short conversation: the thinking is done and written down. Read DIRECTOR.md, then using-the-app, storyboard-and-motion, look-and-pictures and composition, then plan/choices.md, plan/film-map.md, plan/look.md, compositions/_rig/README.md if it is there, plan/boards/section-${section}.md, and only these scenes' lessons, scripts and cues. ` +
  (improving ? `Section ${section} is being IMPROVED, not remade: read the improving skill and plan/improve.md first; what is good stays. ` : "") +
  (scenes.length
    ? `Make scene${scenes.length === 1 ? "" : "s"} ${scenes.join(", ")} of section ${section}: board, pictures, build, look_at_scene, mend, to the standard of the style frames and to each scene's weight in the film map. ${last ? `Then finish the section (finishing skill) and ask its stop.` : `Then call part_done and end your turn: the app opens a new conversation for the rest.`}`
    : `Section ${section}'s scenes are all built: look through them yourself against the chapter's standard (look_at_standard), check_section for what is broken, then ask its stop.`)

/** Whether the agent in the chapter's terminal has ended its turn (nothing drawn for `still` ms) and is not asking the
 *  owner something: a message typed now would choose an answer for them. */
export function agentIdle(chapter: string, still: number) {
  const t = running(chapter)
  if (!t || Date.now() - t.last < still) return false
  return !asking(chapter) && agentInside(t)
}

/** The screen's last words, without spaces (an agent draws with cursor moves, not spaces). */
const lately = (chapter: string, most = 2500) => (screens.get(chapter) ?? "").slice(-most).replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\s/g, "")
/** The agent shows the owner a question to choose from: a message typed now would choose for them. */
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
  /** The agent open in the chapter's terminal, if one is. */
  name?: string
  /** It is drawing (working), shows the owner a question, or stopped at its plan's usage limit (until when). */
  working?: boolean
  asking?: boolean
  limit?: string
  /** Messages waiting for an agent to be open. */
  waiting?: number
  /** Minutes it has done nothing (shown from 15: 27 Nov, chapter 9 stood still five hours unseen). */
  quiet?: number
}

/** The plan's usage limit on its screen: when it ends, as it is written there ("11:10pm"). */
const limitOn = (chapter: string) => /hityour[\w-]*limit.{0,3}resets([\d:]+[ap]m)/i.exec(lately(chapter, 3000))?.[1]

/** When "11:10pm" comes; past, if it is further away than a limit lasts. */
export function limitEnds(said: string, now = new Date()): number {
  const [, h, m = "0", half] = /^(\d+)(?::(\d+))?([ap]m)$/i.exec(said) ?? []
  if (!h) return Infinity
  const d = new Date(now)
  d.setHours((Number(h) % 12) + (half!.toLowerCase() === "pm" ? 12 : 0), Number(m), 0, 0)
  if (d < now) d.setDate(d.getDate() + 1)
  return d.getTime() - now.getTime() > 5.5 * 3600_000 ? d.getTime() - 24 * 3600_000 : d.getTime()
}

// a usage limit that ended: the agent goes on, if the owner wants it (its switch, in the Director's page) (25 Nov: chapter 9 stood still until somebody typed "continue")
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
    // it has drawn for a while since: it goes on already, the words are only still on its screen
    l.busy = Date.now() - t.last < 12_000 ? l.busy + 1 : 0
    if (l.busy >= 3 && Date.now() > l.until) l.over = true
  }
}, 10_000).unref()

/** What is open in the chapter's terminal. Looked up at most every 15 s, and in the background: the pages ask often. */
export function agentState(chapter: string): AgentState {
  const waiting = outbox(chapter).length
  const t = running(chapter)
  if (!t) return waiting ? { waiting } : {}
  const seen = t.seen
  if (!seen || (!seen.looking && Date.now() - seen.at > 15_000)) {
    t.seen = { at: seen?.at ?? 0, lines: seen?.lines ?? [], looking: true }
    // a lookup that failed (a busy machine) says nothing: what was known stays
    childrenLater(t.p.pid, (lines) => (t.seen = { at: Date.now(), lines: lines ?? seen?.lines ?? [] }))
  }
  const line = (t.seen?.lines ?? []).join(" ")
  if (!line) return waiting ? { waiting } : {}
  const name = AGENTS.find(([re]) => re.test(line))?.[1] ?? line.split(" ")[0] ?? "an agent"
  const limit = t.limit?.over ? undefined : limitOn(chapter)
  const still = Math.floor((Date.now() - t.last) / 60_000)
  return { name, working: Date.now() - t.last < 12_000, ...(still >= 15 ? { quiet: still } : {}), ...(asking(chapter) ? { asking: true } : {}), ...(limit ? { limit } : {}), ...(waiting ? { waiting } : {}) }
}

/* messages for an agent that is not open, or is asking the owner something: kept, and given when it can read them
   (24 Nov: an approval, and videos made, reached nobody) */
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

/** Tells the Director what the owner decided or the app did: typed in as a message while an agent runs in the terminal;
 *  else kept until one does (and shown there as a note, never run as a command). Says whether it was given now. */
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

/* Directors opened again after the app restarted (25 Nov, the owner): which agent is open in each chapter, and whether it
   works, is kept on disk. One that was working is opened again at once and told to go on; one that was waiting, when the app
   has something to tell it (a video finished). One the owner closed stays closed. */
interface Open {
  agent: string
  working: boolean
  at: string
}
const openFile = (chapter: string) => path.join(chapter, ".director", "open.json")
const left = new Map<string, string>()
/** The agent that was open in this chapter when the app closed, if it is not open again yet. */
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
  // the owner is shown that the app, not they, opened it (30 Nov: a Director came back when the app was started, and
  // nothing said so)
  try {
    saveText(reopenedFile(chapter), JSON.stringify({ at: new Date().toISOString(), agent }) + "\n")
  } catch {}
  void runAgent(chapter, commandFor(d, chapter)).catch((e: Error) => console.error(`${chapter}: ${e.message}`))
}
const reopenedFile = (chapter: string) => path.join(chapter, ".director", "reopened.json")
/** The Director the app opened again by itself after it restarted, until the owner has seen it (or closed it). */
export function reopened(chapter: string): { at: string; agent: string } | undefined {
  try {
    return JSON.parse(fs.readFileSync(reopenedFile(chapter), "utf8")) as { at: string; agent: string }
  } catch {
    return undefined
  }
}
export const reopenedSeen = (chapter: string) => fs.rmSync(reopenedFile(chapter), { force: true })

/** Run when the app starts, with every chapter. */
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
      if (outbox(chapter).length) reopen(chapter, was.agent) // something was already waiting for it
      continue
    }
    tellDirector(chapter, "The app was closed and opened again while you worked. Go on from where you were (look at your files first: your last step may be half done). If you were asking the owner something, ask it again.")
    await sleep(8000) // one at a time: each is a program starting
  }
}

/** Opens an agent in the chapter's terminal: its command typed at the prompt, as the owner would. Refused while an
 *  agent already runs there (the command would arrive as a message to it). */
/** Closes the agent running in the chapter's terminal, if one is (Ctrl+C twice ends every one of them; its
 *  conversation stays in its own history). */
export async function closeAgent(chapter: string) {
  reopenedSeen(chapter)
  const t = running(chapter) // no terminal open: no agent to close (none is opened just to look)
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
    await closeAgent(chapter) // a fresh start closes the one that runs
  }
  // typed only once the shell has drawn its prompt and gone quiet (21 Nov: typed at once, PowerShell took it as a
  // continuation line, ">>", and ran nothing); Enter a moment after the words, as a person types
  await quiet(t, 800, 15_000)
  if (fresh) {
    t.p.write(clearScreen) // a clean screen for a new conversation
    await quiet(t, 600, 5000)
  }
  t.opened = Date.now()
  t.seen = undefined
  t.p.write(command)
  await sleep(150)
  t.p.write("\r")
  // a new conversation knows nothing yet: once the agent has opened and settled, it is told its job; a continued one
  // is told only what the owner wrote when starting it (their intention), if anything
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

/** Esc: stops what the agent in the terminal is doing now (as in its own screen); its conversation goes on. */
export function escape(chapter: string) {
  running(chapter)?.p.write("\x1b")
  return { sent: true }
}

/** Closes the chapter's terminal altogether (its folder is being deleted). */
export function dropTerminal(chapter: string) {
  const t = running(chapter)
  if (t) t.p.kill()
  terms.delete(chapter)
  screens.delete(chapter)
}

/** Forgets what the chapter's terminal drew (its work was cleared): an open page's screen is wiped too. */
export function forgetScreen(chapter: string) {
  screens.delete(chapter)
  for (const w of watchers.get(chapter) ?? []) w("\x1b[2J\x1b[3J\x1b[H")
  note(chapter, "This chapter's past work was deleted: a clean board. The next agent opened here starts a new conversation.")
}

/** The owner's keys, straight into the terminal. */
export function typeKeys(chapter: string, data: string) {
  running(chapter)?.p.write(data)
}

export function resizeTerminal(chapter: string, cols: number, rows: number) {
  if (cols > 10 && rows > 4) running(chapter)?.p.resize(Math.floor(cols), Math.floor(rows))
}

/** Follows the chapter's terminal: what it drew lately, then everything it draws. */
export function watchTerminal(chapter: string, each: (data: string) => void) {
  const set = watchers.get(chapter) ?? new Set()
  watchers.set(chapter, set)
  const lately = screens.get(chapter)
  if (lately) each(lately)
  set.add(each)
  return () => set.delete(each)
}

// the terminals close with the app
process.on("exit", () => {
  for (const t of terms.values()) if (t.alive) t.p.kill()
})
