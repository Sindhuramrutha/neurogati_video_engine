// What differs between Windows, macOS and Linux, in one place (25 Nov: the team works on all three): where the project's
// own programs are, how a program's children are found and ended, and which shell the Director's terminal opens.
import { execFileSync, execFile } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { repo } from "./places.ts"

export const windows = process.platform === "win32"
const mac = process.platform === "darwin"
const rt = path.join(repo, ".rt")
const exe = (name: string) => (windows ? `${name}.exe` : name)

/** The project's own programs (.rt/), put there by the installer (next/tools/install.mjs). */
export const programs = {
  node: windows ? path.join(rt, "node", "node.exe") : path.join(rt, "node", "bin", "node"),
  npm: windows ? path.join(rt, "node", "npm.cmd") : path.join(rt, "node", "bin", "npm"),
  electron: mac ? path.join(rt, "electron", "Electron.app", "Contents", "MacOS", "Electron") : path.join(rt, "electron", exe("electron")),
  ffmpeg: path.join(rt, "bin", exe("ffmpeg")),
}

/** A program npm put in a folder's node_modules/.bin. */
export const npmBin = (folder: string, name: string) => path.join(folder, "node_modules", ".bin", windows ? `${name}.cmd` : name)

/** The newest browser of a kind under a cache folder: <root>/<version>/<kind>-<system>/<program>. */
function browser(root: string, name: "chrome-headless-shell" | "chrome") {
  for (const version of fs.existsSync(root) ? fs.readdirSync(root).sort().reverse() : []) {
    const dir = path.join(root, version)
    if (!fs.statSync(dir).isDirectory()) continue
    for (const system of fs.readdirSync(dir).filter((d) => d.startsWith(`${name}-`))) {
      const file = mac && name === "chrome" ? path.join(dir, system, "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing") : path.join(dir, system, exe(name))
      if (fs.existsSync(file)) return file
    }
  }
  return undefined
}
/** The renderer's own browser, with no window. */
export const headlessChrome = () => browser(path.join(rt, "cache", "hyperframes", "chrome", "chrome-headless-shell"), "chrome-headless-shell") ?? browser(path.join(rt, "cache", "puppeteer", "chrome-headless-shell"), "chrome-headless-shell")
/** A full Chrome, where one came with the renderer; else the one without a window. */
export const anyChrome = () => browser(path.join(rt, "cache", "puppeteer", "chrome"), "chrome") ?? headlessChrome()

/* ---- processes ---------------------------------------------------------------------------------------------------- */

/** Every process as [its own number, its parent's, its command line] (macOS, Linux). */
const listed = (out: string) =>
  out.split("\n").flatMap((l) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)
    return m ? [{ pid: Number(m[1]), parent: Number(m[2]), line: m[3]! }] : []
  })
const PS = ["-A", "-o", "pid=,ppid=,command="]

/** Ends a process and everything it started (killing a process alone leaves its children running). */
export function endTree(pid: number) {
  try {
    if (windows) return void execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
    const all = listed(execFileSync("ps", PS, { encoding: "utf8", maxBuffer: 2 ** 25 }))
    const tree = [pid]
    for (let i = 0; i < tree.length; i++) for (const p of all) if (p.parent === tree[i]) tree.push(p.pid)
    for (const p of tree.reverse())
      try {
        process.kill(p, "SIGKILL")
      } catch {
        /* gone already */
      }
  } catch {
    /* already gone */
  }
}

// the shell's own console helpers are not programs the owner opened
const CHILDREN = (pid: number) =>
  ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | Where-Object { $_.Name -notmatch '^(conhost|OpenConsole)\\.exe$' } | ForEach-Object { $_.Name + ' ' + $_.CommandLine }`]
const childLines = (pid: number, out: string) => (windows ? out.split(/\r?\n/).filter((l) => l.trim()) : listed(out).filter((p) => p.parent === pid).map((p) => p.line))

/** The programs a process is running now, as their command lines. */
export function childrenOf(pid: number): string[] {
  try {
    const out = windows ? execFileSync("powershell.exe", CHILDREN(pid), { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }) : execFileSync("ps", PS, { encoding: "utf8", maxBuffer: 2 ** 25 })
    return childLines(pid, out)
  } catch {
    return []
  }
}
/** The same, without making anything wait; undefined when it could not be looked up (a busy machine). */
export function childrenLater(pid: number, done: (lines: string[] | undefined) => void) {
  execFile(windows ? "powershell.exe" : "ps", windows ? CHILDREN(pid) : PS, { encoding: "utf8", windowsHide: true, timeout: 20_000, maxBuffer: 2 ** 25 }, (e, out) => done(e ? undefined : childLines(pid, String(out ?? ""))))
}

/* ---- the terminal and what is run in it --------------------------------------------------------------------------- */

/** The owner's shell. macOS and Linux: as a login shell, so it knows their programs (an app opened from its icon does not). */
export const shell = () => (windows ? { file: "powershell.exe", args: ["-NoLogo"] } : { file: process.env.SHELL || (mac ? "/bin/zsh" : "/bin/bash"), args: ["-l"] })
export const shellName = windows ? "PowerShell" : path.basename(process.env.SHELL || (mac ? "zsh" : "bash"))
/** Clears the shell's screen. */
export const clearScreen = windows ? "cls\r" : "clear\r"
/** A program with its arguments, as a line of that shell. */
export const runLine = (program: string, ...args: string[]) => `${windows ? "& " : ""}${[program, ...args].map((a) => (/^[\w./:\\=-]+$/.test(a) && a !== program ? a : `"${a}"`)).join(" ")}`

/** Where a program of this name is on this machine. */
export function which(names: string[]): string | undefined {
  for (const name of names) {
    try {
      const quiet = { encoding: "utf8" as const, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] as ["ignore", "pipe", "ignore"], timeout: 15_000 }
      if (!windows) {
        const s = shell()
        const found = execFileSync(s.file, [...s.args, "-c", `command -v ${name}`], quiet).split("\n").map((l) => l.trim()).filter((l) => l.startsWith("/")).at(-1)
        if (found) return found
        continue
      }
      // npm puts a shell script without an extension beside the .cmd that Windows can run: take the runnable one
      // (21 Nov: Gemini CLI failed with "error code 193", Windows' "not a program")
      const found = execFileSync("where.exe", [name], quiet).split(/\r?\n/).map((l) => l.trim()).find((l) => /\.(exe|cmd|bat|com)$/i.test(l))
      if (found) return found
    } catch {
      /* not here: an answer, not something to print */
    }
  }
  return undefined
}
