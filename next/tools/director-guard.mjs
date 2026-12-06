// What a Director may not do, asked by Claude Code before every command it runs and every file it reads or writes
// (engine/src/director.ts sets it as a PreToolUse hook; exit 2 refuses, and what is written here is told to the agent).
//   node director-guard.mjs <the chapter's folder>
// It is a guard, not a wall: a Director runs with its agent's permissions off so that it never stops to ask, and a shell
// line can always be written that this does not see. It stops the mistakes that have happened or would cost most:
//   1. a browser, profiler or renderer of its own (25 Nov: one found a browser on the disk and drove it itself, past the
//      app's guard of the graphics card)
//   2. changing or deleting anything outside its own chapter (27 Nov, the owner: a Director stays in its chapter; it may
//      read another when asked). Its own places besides: the app's temp folder, the system's, and the agent's own memory
//   3. the owner's keys, and the text the owner cut
//   4. commands that harm the machine or the app's repository
// A refusal always says that nothing was run, and what to do instead.
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

let text = ""
for await (const part of process.stdin) text += part
let call = {}
try {
  call = JSON.parse(text)
} catch {
  /* nothing to judge */
}
const input = call.tool_input ?? {}
const tool = String(call.tool_name ?? "")
const chapter = path.resolve(process.argv[2] || call.cwd || process.cwd())
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

const refuse = (why) => {
  process.stderr.write(`Refused by the app, and nothing was run or written: ${why}\n`)
  process.exit(2)
}
const norm = (p) => path.resolve(String(p)).split("\\").join("/").toLowerCase()
const inside = (p, dir) => norm(p) === norm(dir) || norm(p).startsWith(norm(dir) + "/")
/** A Director's own places to write. */
const mine = (p) => [chapter, path.join(repo, ".rt", "tmp"), os.tmpdir(), path.join(os.homedir(), ".claude")].some((d) => inside(p, d))
const abs = (p) => (path.isAbsolute(p) ? p : path.resolve(call.cwd || chapter, p))

const KEYS = /runtime-data[\\/]+app[\\/]+keys\.json/i
const CUT = /(^|[\\/])source[\\/]+original\.md$/i

// ---- files -----------------------------------------------------------------------------------------------------
const file = typeof input.file_path === "string" ? abs(input.file_path) : typeof input.path === "string" ? abs(input.path) : ""
if (/^(Read|Grep|Glob)$/.test(tool) && file) {
  if (KEYS.test(file)) refuse("the owner's keys are not yours to read. The app uses them for you, through its tools.")
  if (/^Read$/.test(tool) && CUT.test(file) && inside(file, chapter)) refuse("source/original.md is the text before the owner's edits. source/content.md is the only source.")
}
if (/^(Write|Edit|NotebookEdit)$/.test(tool) && file && !mine(file))
  refuse(`${file} is outside this chapter. A Director changes only its own chapter's folder (you may read elsewhere). To share a rig with other chapters: keep_rig. If the app itself is at fault: report_problem.`)

// ---- commands and scripts --------------------------------------------------------------------------------------
const shell = typeof input.command === "string"
// a scene's own files are free: they run in the app's browser
const script = !shell && /\.(m?js|cjs|ts|py|sh|ps1|bat|cmd)$/i.test(input.file_path ?? "") && !/[\\/]compositions[\\/]/.test(input.file_path ?? "")
const said = shell ? input.command : script ? `${input.content ?? ""}${input.new_string ?? ""}` : ""

// ways of starting a browser, not the words: a lesson may speak of a puppeteer. `hyperframes lint` starts none and is free
const browsers = /(require|import|from)\s*\(?\s*['"](puppeteer|playwright|selenium)|(puppeteer|playwright)-core|ms-playwright|(npx|bunx|npm|pip)\b.*\b(playwright|puppeteer|selenium)|(chromium|puppeteer)\s*\.\s*launch|chrome-headless|headless[-_]shell|\b(chrome|msedge)\.exe\b|--headless|--remote-debugging|\bhyperframes\s+(render|preview|dev|snapshot|check)\b/i
if (browsers.test(said))
  refuse("no browser, profiler or renderer of your own. look_at_scene shows any moment of a scene and says what is broken in it; check_section does the same for a whole section; how fast a scene draws does not matter. (If this command also wrote a file, write the file again by itself.)")

// a file at the top of a drive ("/whole.jpg", "D:/x.png"): on Windows "/name" is the drive's root, not the chapter
// (6 Dec: the promo's Director left its work pictures in D:\ for the owner to find). Work files go in the chapter.
const atRoot = /(?:^|[\s"'=(>,])((?:[A-Za-z]:)?[\\/][\w.-]+\.[A-Za-z0-9]{2,5})(?=["'\s),;]|$)/m.exec(said)
if (atRoot)
  refuse(`${atRoot[1]} is the top of a drive, not this chapter: a path that starts with "/" or a drive letter and one name lands there. Put work files in this chapter, in .director/work/ (relative paths from the chapter's folder), and delete them there when done.`)

if (shell) {
  const cmd = input.command
  if (KEYS.test(cmd)) refuse("the owner's keys are not yours to read or change.")
  if (/\bnvidia-smi\b/i.test(cmd)) refuse("nvidia-smi wakes a graphics card whose driver crashes this machine.")
  if (/\bgit\s+(push|reset|clean|checkout|restore|rebase|commit|add|rm|stash|merge|pull)\b/i.test(cmd)) refuse("git is not a Director's tool: a chapter is not a repository, and the app's own is not yours to change. keep_copy keeps a safety copy of your work.")
  if (/\b(shutdown|Restart-Computer|Stop-Computer|diskpart|bcdedit|Set-ExecutionPolicy|Format-Volume|Clear-Disk)\b|\bformat\s+[a-z]:|\breg(\.exe)?\s+(add|delete)\b|\bschtasks\b.*\/create|\bnet\s+(user|localgroup)\b|\bsc(\.exe)?\s+(delete|stop|config)\b/i.test(cmd))
    refuse("that command changes the machine, not the chapter.")
  // deleting, moving or redirecting to a place that is not its own: every absolute path (or a path that climbs out) on a
  // line that removes, moves or overwrites must be one of its own places
  // (a program's name counts only where a command starts: "move" and "del" are also words in a script's text)
  const destroys = /(?:^|[;&|\n(]\s*)(?:sudo\s+)?(?:rm\s+-[a-z]*[rf]|rmdir\s|rd\s+\/s|del\s|erase\s|mv\s|move\s|truncate\s|cp\s+-[a-z]*f)|\bRemove-Item\b|\bMove-Item\b|\bClear-Content\b|\bSet-Content\b|\bOut-File\b|>\s*["']?(?:[A-Za-z]:[\\/]|\/[a-z]\/|~|\$HOME|\$env:)/i
  if (destroys.test(cmd)) {
    const paths = [...cmd.matchAll(/(?:^|[\s"'=(>])((?:[A-Za-z]:[\\/]|\/[a-z]\/)[^\s"'|;&<>)]*)/g)].map((m) => m[1].replace(/^\/([a-z])\//i, "$1:/"))
    const out = paths.find((p) => !mine(p) && !/^[a-z]:[\\/]?(dev[\\/]null)?$/i.test(p))
    const climbs = /(?:^|[\s"'=(>])(?:\.\.[\\/]){1,}[^\s"']*/.exec(cmd)?.[0]?.trim()
    const home = /(?:^|[\s"'=(>])(~[\\/]|\$HOME\b|\$env:USERPROFILE\b|%USERPROFILE%)(?![\\/]\.claude)/i.test(cmd)
    if (out || home || (climbs && !mine(abs(climbs.replace(/^["'=(>]/, "")))))
      refuse(`this would delete, move or overwrite outside this chapter (${out ?? climbs ?? "your home folder"}). A Director changes only its own chapter's folder. Do the part inside the chapter by itself.`)
  }
}
