// DeepSeek Harness as a chapter's Director, in the chapter's terminal (the owner, 22 Nov). dsh ships no terminal chat
// (only a web app, one-shot runs and ACP, the Agent Client Protocol), so this is the chat: it starts `dsh --profile
// acp` in the chapter's folder with the app's settings for a Director (next/config/dsh.patch.yml: the app's tools in, its
// own goals and sub-agents out), opens (or resumes) a session there, and talks to it: your lines go in, its answer
// streams out, each tool it uses is shown as a line. It acts without asking (as the other Directors do: the chapter is
// its workshop). After each step it says what the step took from the DeepSeek account (also .director/dsh-cost.jsonl).
// Esc stops what it is doing; Ctrl+C twice, or /exit, closes.
//   node next/tools/dsh-chat.mjs [--continue]          (from the chapter's folder; the app types it, agents.ts)
// Its data (sessions, settings) stays in the project: .rt/dsh/. The DeepSeek key comes in DEEPSEEK_API_KEY.
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import readline from "node:readline"
import { Readable, Writable } from "node:stream"
import { fileURLToPath, pathToFileURL } from "node:url"

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")
const modules = path.join(repo, ".rt", "agents", "node_modules")
const dshBin = path.join(modules, "@deepseek-ai", "dsh", "lib", "bin.js")
const acp = await import(pathToFileURL(path.join(modules, "@agentclientprotocol", "sdk", "dist", "acp.js")).href)

const chapter = process.cwd()
const resume = process.argv.includes("--continue")
const work = path.join(chapter, ".director")
fs.mkdirSync(work, { recursive: true })
const sessionFile = path.join(work, "dsh-session.json")
const logFile = path.join(work, "dsh.log")
const costFile = path.join(work, "dsh-cost.jsonl")

const dim = (s) => `\x1b[2m${s}\x1b[22m`
const bold = (s) => `\x1b[1m${s}\x1b[22m`
const red = (s) => `\x1b[31m${s}\x1b[39m`
const out = (s) => process.stdout.write(s)

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return undefined
  }
}
const has = (...p) => fs.existsSync(path.join(chapter, ...p))

// the app's tools for this chapter, from the .mcp.json the app keeps in its folder
const tools = readJson(path.join(chapter, ".mcp.json"))?.mcpServers?.explainer

if (!fs.existsSync(dshBin)) {
  console.error(red("DeepSeek Harness is not installed: install it from Settings > Agents."))
  process.exit(1)
}
if (!tools) {
  console.error(red("The app's tools for this chapter were not found (.mcp.json): open the chapter from the app."))
  process.exit(1)
}
// the key the owner saved in Settings > Agents, read from the app's key store when the terminal did not get it (23 Nov:
// a terminal opened before the key was saved had none, and DeepSeek answered 401); never printed, never written here
if (!process.env.DEEPSEEK_API_KEY) {
  const keys = readJson(path.join(chapter, "..", "..", "..", "runtime-data", "app", "keys.json"))
  if (keys?.["agent:deepseek"]) process.env.DEEPSEEK_API_KEY = keys["agent:deepseek"]
}
if (!process.env.DEEPSEEK_API_KEY) out(dim("No DeepSeek API key is set (Settings > Agents): it will answer only if dsh has one of its own.\n"))

// the model follows the work (the owner, 23 Nov: "a high model for the Director, a low one for the scenes"), and what
// each can do: DeepSeek's Pro is the stronger but text-only, its Flash sees pictures.
//   see     Flash looks at the source's pictures once, in a conversation of its own, and writes plan/pictures.md (Pro
//           cannot look at them, nor go on with a conversation that holds pictures)
//   think   Pro plans and writes the scripts
//   build   once the scripts are approved, Flash builds the scenes and looks at its own frames; it stays, whatever is
//           approved later, because from then on the conversation holds pictures
const stage = () => {
  if (session?.sees || readJson(path.join(chapter, "plan", "stops.json"))?.scripts?.state === "approved") return "build"
  return !has("plan", "pictures.md") && !has("plan", "plan.json") && has("source", "pictures") ? "see" : "think"
}
const LOOK =
  "You are only looking at this chapter's pictures now; do not plan or write anything else. Call the app's list_pictures (explainer), then look at every picture it lists with read_image, and write plan/pictures.md: for each picture its file name, what it shows exactly, every word, label, number and symbol in it, and whether it is evidence to teach from (a diagram, graph, equation, photograph, engraving) or decoration. The planner cannot see pictures and has only your notes, so be exact, and say where you are unsure. Then end your turn with one line."
const SEEN =
  "\n\n(You cannot see pictures on this model. plan/pictures.md holds exact notes on every one of the source's pictures, made by a model that can: read it whole before you plan. Once the scripts are approved the app moves you to a model that sees, to build the scenes.)"

/** The DeepSeek account's balance in USD, so every step says what it cost. */
async function balance() {
  try {
    const r = await fetch("https://api.deepseek.com/user/balance", {
      headers: { authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}` },
      signal: AbortSignal.timeout(15000),
    })
    const n = Number((await r.json())?.balance_infos?.find((b) => b.currency === "USD")?.total_balance)
    return Number.isFinite(n) ? n : undefined
  } catch {
    return undefined
  }
}
const usd = (n) => `$${n.toFixed(2)}`

const log = fs.createWriteStream(logFile, { flags: "a" })
const dsh = spawn(process.execPath, [dshBin, "--profile", "acp", "--patch", path.join(repo, "next", "config", "dsh.patch.yml")], {
  cwd: chapter,
  stdio: ["pipe", "pipe", "pipe"],
  windowsHide: true,
  env: {
    ...process.env,
    DSH_HOME: process.env.DSH_HOME || path.join(repo, ".rt", "dsh"), // its sessions and settings in the project
    DSH_TELEMETRY_DISABLED: "1",
    // the chapter is its workshop, as for every Director: it writes, runs and checks without asking
    DSH_PERMISSION_MODE: process.env.DSH_PERMISSION_MODE || "danger-full-access",
    EXPLAINER_TOOLS_COMMAND: tools.command, // read by dsh.patch.yml
    EXPLAINER_TOOLS_ARGS: JSON.stringify(tools.args ?? []),
  },
})
dsh.stderr.pipe(log)

let session
let busy = false
let looking = false
let thinking = false
let atLineStart = true
let turnStart = Date.now()
let heard = Date.now()
const write = (s) => {
  heard = Date.now()
  out(s)
  atLineStart = s.endsWith("\n")
}
const line = (s) => write(`${atLineStart ? "" : "\n"}${s}\n`)

const client = {
  // it asks before acting: the Director always may (the first "allow" option, "always" if there is one)
  async requestPermission(params) {
    const options = params.options ?? []
    const pick = options.find((o) => o.kind === "allow_always") ?? options.find((o) => o.kind === "allow_once") ?? options[0]
    return pick ? { outcome: { outcome: "selected", optionId: pick.optionId } } : { outcome: { outcome: "cancelled" } }
  },
  async sessionUpdate({ update }) {
    switch (update.sessionUpdate) {
      case "agent_message_chunk":
        if (thinking) thinking = false
        if (update.content?.type === "text") write(update.content.text)
        break
      case "agent_thought_chunk":
        if (!thinking) {
          thinking = true
          line(dim("… thinking"))
        }
        break
      case "tool_call":
        thinking = false
        line(dim(`⚙ ${update.title ?? update.kind ?? "a tool"}`))
        break
      case "tool_call_update":
        if (update.status === "failed") line(red(`  ✗ ${update.title ?? "the tool"} failed`))
        break
      case "plan":
        line(dim((update.entries ?? []).map((e) => `${e.status === "completed" ? "✓" : "·"} ${e.content}`).join("\n")))
        break
      default:
        break
    }
  },
}

const stream = acp.ndJsonStream(Writable.toWeb(dsh.stdin), Readable.toWeb(dsh.stdout))
const connection = new acp.ClientSideConnection(() => client, stream)

let closing = false
dsh.on("exit", (code) => {
  if (closing) return
  line(red(`DeepSeek Harness stopped (exit ${code}). Its log: ${path.relative(chapter, logFile)}`))
  process.exit(code ?? 1)
})

// the app's tools are in dsh.patch.yml and not in the session's own list, where each call is cut at 60 seconds
const keep = () => fs.writeFileSync(sessionFile, JSON.stringify({ sessionId: session.sessionId, sees: session.sees, started: new Date().toISOString() }, null, 2))
async function fresh() {
  const r = await connection.newSession({ cwd: chapter, mcpServers: [] })
  session = { sessionId: r.sessionId, configOptions: r.configOptions, resumed: false, sees: false }
  keep()
}
async function open() {
  await connection.initialize({ protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } })
  const saved = resume ? readJson(sessionFile) : undefined
  if (saved?.sessionId) {
    try {
      const r = await connection.resumeSession({ sessionId: saved.sessionId, cwd: chapter, mcpServers: [] })
      session = { sessionId: saved.sessionId, configOptions: r?.configOptions, resumed: true, sees: !!saved.sees }
      return
    } catch (e) {
      line(dim(`(the last conversation could not be resumed: ${e?.message ?? e}; starting a new one)`))
    }
  }
  await fresh()
}

try {
  await open()
} catch (e) {
  line(red(`DeepSeek Harness would not open: ${e?.message ?? e}`))
  closing = true
  dsh.kill()
  process.exit(1)
}

// the session's settings (dsh 0.2: "model", offered in groups by provider, and "reasoning_effort"): each a list of
// choices, by name; a model's value is its [provider, model] pair as text
const setting = (category) => (session.configOptions ?? []).find((o) => o.category === category || o.id === category)
const choices = (o) => (o?.options ?? []).flatMap((c) => (Array.isArray(c.options) ? c.options : [c]))
const nameOf = (o) => choices(o).find((c) => c.value === o?.currentValue)?.name ?? o?.currentValue
let model = setting("model")
let effort = setting("thought_level") ?? setting("reasoning_effort")

// the model for where the chapter stands (stage, above), unless the owner chose one with /model; looked at again every
// half minute, also while it works, so approving the scripts moves it to the builder by itself
let chosenByOwner = false
const WHY = { see: "it can look at the pictures", think: "it plans and writes the scripts", build: "it builds the scenes and looks at them" }
async function follow(say) {
  if (!model || chosenByOwner || looking) return
  const at = stage()
  const kind = at === "think" ? "pro" : "flash"
  // the newest of that kind: the account's list comes after the built-in fallback (deepseek-v4-flash, then DeepSeek-V4.1-Flash)
  const pick = choices(model).findLast((c) => c.name.toLowerCase().includes(kind))
  if (!pick) return
  if (pick.value !== model.currentValue) {
    try {
      await connection.setSessionConfigOption({ sessionId: session.sessionId, configId: model.id, value: pick.value })
      model.currentValue = pick.value
      if (say) line(dim(`(now on ${pick.name}: ${WHY[at]})`))
    } catch (e) {
      if (!busy) line(red(`The model could not be set to ${pick.name}: ${e?.message ?? e}`))
      return
    }
  }
  if (at === "build" && !session.sees) {
    session.sees = true
    keep()
    moved = say
  }
}
// approved while it waits: the builder is told to go on (23 Nov: it was moved to Flash and then waited for a word)
let moved = false
const GO_ON = "The app moved you to the model that sees pictures: the scripts are approved and the voice is being made. Call chapter_status and carry on: build the scenes, each when its voice is ready (wait in long waits, never polling every few seconds)."
await follow(false)
setInterval(async () => {
  await follow(true)
  if (!moved || busy) return
  moved = false
  void send(GO_ON)
}, 30_000).unref()
setInterval(() => {
  if (busy && Date.now() - heard > 8_000) line(dim(`… still working (${Math.round((Date.now() - turnStart) / 1000)} s; Esc stops it)`))
}, 10_000).unref()

line(`${bold("DeepSeek Harness")} ${dim(`· ${session.resumed ? "the last conversation, resumed" : "a new conversation"}${model ? ` · ${nameOf(model)}` : ""}${effort ? `, effort ${nameOf(effort)}` : ""} · the app's tools: connected`)}`)
// What it costs. DeepSeek takes a step's price from the account some minutes late (23 Nov: the plan's $0.29 showed as
// $0.11 at its end), so the balance is looked at each minute too, and a charge is told when it comes.
const opened = await balance()
let account = opened
async function charge(seconds) {
  const now = await balance()
  if (now === undefined) return
  account ??= now
  const taken = Math.max(0, Math.round((account - now) * 100) / 100)
  account = now
  if (seconds === undefined && !taken) return
  const spent = Math.max(0, (opened ?? now) - now)
  fs.appendFileSync(costFile, JSON.stringify({ time: new Date().toISOString(), model: nameOf(model), ...(seconds === undefined ? {} : { seconds }), charged: taken, balance: now }) + "\n")
  const step = seconds === undefined ? `charged ${usd(taken)}` : `step done in ${seconds} s on ${nameOf(model)}${taken ? `, charged ${usd(taken)} so far` : ""}; DeepSeek charges a few minutes late`
  line(dim(`(${step} · ${usd(spent)} since this chat opened · DeepSeek balance ${usd(now)})`))
  if (!busy) rl.prompt(true)
}
setInterval(() => void charge(), 60_000).unref()
if (opened !== undefined) line(dim(`DeepSeek balance ${usd(opened)}`))
line(dim("Esc stops what it is doing · /model and /effort show or change them · /exit (or Ctrl+C twice) closes"))
// A resumed chat says where the chapter stands: its earlier words are gone from the screen (23 Nov: after a restart the
// owner saw an empty chat and did not know it waited for them).
if (session.resumed) {
  const waiting = Object.entries(readJson(path.join(chapter, "plan", "stops.json")) ?? {}).filter(([, s]) => s.state === "waiting")
  const title = (id) => (id.startsWith("section-") ? `section ${id.slice(8)}'s video` : `the ${id}`)
  for (const [id, s] of waiting) {
    line("")
    line(bold(`Waiting for you: ${title(id)}`))
    if (s.note) line(s.note)
  }
  line("")
  line(bold(waiting.length ? "Type approve and press Enter to go on, or say what to change." : "Type continue and press Enter to go on."))
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "› " })
readline.emitKeypressEvents(process.stdin, rl)
const queue = []

/** One step, with what it took from the account. */
async function turn(text) {
  turnStart = heard = Date.now()
  let stopped = false
  try {
    const r = await connection.prompt({ sessionId: session.sessionId, prompt: [{ type: "text", text }] })
    stopped = r?.stopReason !== "end_turn"
    if (r?.stopReason && stopped) line(dim(`(${r.stopReason === "cancelled" ? "stopped" : r.stopReason})`))
  } catch (e) {
    stopped = true
    line(red(`It could not answer: ${e?.message ?? e}`))
  }
  await charge(Math.round((Date.now() - turnStart) / 1000))
  return !stopped
}

async function send(text) {
  busy = true
  thinking = false
  line(dim("(sent: DeepSeek is on it; its first words can take half a minute)"))
  await follow(false)
  if (stage() === "see" && !chosenByOwner) {
    line(dim(`(first ${nameOf(model)} looks at the source's pictures, which the planning model cannot see)`))
    looking = true
    await turn(LOOK)
    looking = false
    if (has("plan", "pictures.md")) {
      await fresh() // the planner's own conversation, without the pictures it cannot read
      model = setting("model")
      effort = setting("thought_level") ?? setting("reasoning_effort")
      await follow(true)
      text += SEEN
    } else {
      line(red("The pictures were not looked at; send your message again to go on."))
      text = undefined
    }
  }
  if (text !== undefined) await turn(text)
  busy = false
  if (!atLineStart) write("\n")
  const next = queue.shift()
  if (next !== undefined) void send(next)
  else rl.prompt()
}

async function command(text) {
  const [name, ...rest] = text.slice(1).split(/\s+/)
  if (name === "exit" || name === "quit") return quit()
  if (name === "model" || name === "effort") {
    const o = name === "model" ? model : effort
    if (!o) return line(dim(`This build offers no ${name} choice here.`))
    const list = choices(o)
    if (!rest[0]) return line(dim(`The ${name}: ${nameOf(o)}. Choices: ${list.map((c) => c.name).join(", ")}`))
    const want = rest.join(" ").toLowerCase()
    const pick = list.find((c) => c.name.toLowerCase() === want) ?? list.find((c) => c.name.toLowerCase().includes(want))
    if (!pick) return line(red(`No ${name} "${rest.join(" ")}": ${list.map((c) => c.name).join(", ")}`))
    try {
      await connection.setSessionConfigOption({ sessionId: session.sessionId, configId: o.id, value: pick.value })
      o.currentValue = pick.value
      if (name === "model") chosenByOwner = true // the owner's choice holds; the app no longer moves it
      line(dim(`The ${name} is now ${pick.name}.`))
    } catch (e) {
      line(red(`The ${name} was not changed: ${e?.message ?? e}`))
    }
    return
  }
  line(dim(`No command /${name}.`))
}

function quit() {
  closing = true
  rl.close()
  dsh.kill()
  process.exit(0)
}

function said(text) {
  if (!text) return busy ? undefined : rl.prompt()
  if (text.startsWith("/")) return void command(text).then(() => !busy && rl.prompt())
  if (busy) {
    queue.push(text)
    return line(dim("(it reads this when the step it is on ends; press Esc to stop that step and have it read now)"))
  }
  void send(text)
}

// a message of several lines, pasted or sent by the app (between bracketed-paste marks), arrives as lines a moment
// apart: it is one message
let lines = []
let pending
rl.on("line", (raw) => {
  lines.push(raw.replace(/\x1b\[20[01]~/g, ""))
  clearTimeout(pending)
  pending = setTimeout(() => {
    const text = lines.join("\n").trim()
    lines = []
    said(text)
  }, 150)
})

process.stdin.on("keypress", (_s, key) => {
  if (key?.name === "escape" && busy) void connection.cancel({ sessionId: session.sessionId })
})

let lastInterrupt = 0
rl.on("SIGINT", () => {
  const now = Date.now()
  if (now - lastInterrupt < 2000) return quit()
  lastInterrupt = now
  if (busy) void connection.cancel({ sessionId: session.sessionId })
  line(dim("(Ctrl+C again to close)"))
  if (!busy) rl.prompt()
})

rl.prompt()
