import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

let text = ""
for await (const part of process.stdin) text += part
let call = {}
try {
  call = JSON.parse(text)
} catch {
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
const mine = (p) => [chapter, path.join(repo, ".rt", "tmp"), os.tmpdir(), path.join(os.homedir(), ".claude")].some((d) => inside(p, d))
const abs = (p) => (path.isAbsolute(p) ? p : path.resolve(call.cwd || chapter, p))

const KEYS = /runtime-data[\\/]+app[\\/]+keys\.json/i
const CUT = /(^|[\\/])source[\\/]+original\.md$/i

const file = typeof input.file_path === "string" ? abs(input.file_path) : typeof input.path === "string" ? abs(input.path) : ""
if (/^(Read|Grep|Glob)$/.test(tool) && file) {
  if (KEYS.test(file)) refuse("the owner's keys are not yours to read. The app uses them for you, through its tools.")
  if (/^Read$/.test(tool) && CUT.test(file) && inside(file, chapter)) refuse("source/original.md is the text before the owner's edits. source/content.md is the only source.")
}
if (/^(Write|Edit|NotebookEdit)$/.test(tool) && file && !mine(file))
  refuse(`${file} is outside this chapter. A Director changes only its own chapter's folder (you may read elsewhere). To share a rig with other chapters: keep_rig. If the app itself is at fault: report_problem.`)

const shell = typeof input.command === "string"
const script = !shell && /\.(m?js|cjs|ts|py|sh|ps1|bat|cmd)$/i.test(input.file_path ?? "") && !/[\\/]compositions[\\/]/.test(input.file_path ?? "")
const said = shell ? input.command : script ? `${input.content ?? ""}${input.new_string ?? ""}` : ""

const browsers = /(require|import|from)\s*\(?\s*['"](puppeteer|playwright|selenium)|(puppeteer|playwright)-core|ms-playwright|(npx|bunx|npm|pip)\b.*\b(playwright|puppeteer|selenium)|(chromium|puppeteer)\s*\.\s*launch|chrome-headless|headless[-_]shell|\b(chrome|msedge)\.exe\b|--headless|--remote-debugging|\bhyperframes\s+(render|preview|dev|snapshot|check)\b/i
if (browsers.test(said))
  refuse("no browser, profiler or renderer of your own. look_at_scene shows any moment of a scene and says what is broken in it; check_section does the same for a whole section; how fast a scene draws does not matter. (If this command also wrote a file, write the file again by itself.)")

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
