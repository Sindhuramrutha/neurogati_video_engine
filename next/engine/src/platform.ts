import { execFileSync, execFile } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { repo } from "./places.ts"

export const windows = process.platform === "win32"
const mac = process.platform === "darwin"
const rt = path.join(repo, ".rt")
const exe = (name: string) => (windows ? `${name}.exe` : name)

export const programs = {
  node: windows ? path.join(rt, "node", "node.exe") : path.join(rt, "node", "bin", "node"),
  npm: windows ? path.join(rt, "node", "npm.cmd") : path.join(rt, "node", "bin", "npm"),
  electron: mac ? path.join(rt, "electron", "Electron.app", "Contents", "MacOS", "Electron") : path.join(rt, "electron", exe("electron")),
  ffmpeg: path.join(rt, "bin", exe("ffmpeg")),
}

export const npmBin = (folder: string, name: string) => path.join(folder, "node_modules", ".bin", windows ? `${name}.cmd` : name)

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
export const headlessChrome = () => browser(path.join(rt, "cache", "hyperframes", "chrome", "chrome-headless-shell"), "chrome-headless-shell") ?? browser(path.join(rt, "cache", "puppeteer", "chrome-headless-shell"), "chrome-headless-shell")
export const anyChrome = () => browser(path.join(rt, "cache", "puppeteer", "chrome"), "chrome") ?? headlessChrome()

const listed = (out: string) =>
  out.split("\n").flatMap((l) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)
    return m ? [{ pid: Number(m[1]), parent: Number(m[2]), line: m[3]! }] : []
  })
const PS = ["-A", "-o", "pid=,ppid=,command="]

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
      }
  } catch {
  }
}

const CHILDREN = (pid: number) =>
  ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | Where-Object { $_.Name -notmatch '^(conhost|OpenConsole)\\.exe$' } | ForEach-Object { $_.Name + ' ' + $_.CommandLine }`]
const childLines = (pid: number, out: string) => (windows ? out.split(/\r?\n/).filter((l) => l.trim()) : listed(out).filter((p) => p.parent === pid).map((p) => p.line))

export function childrenOf(pid: number): string[] {
  try {
    const out = windows ? execFileSync("powershell.exe", CHILDREN(pid), { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }) : execFileSync("ps", PS, { encoding: "utf8", maxBuffer: 2 ** 25 })
    return childLines(pid, out)
  } catch {
    return []
  }
}
export function childrenLater(pid: number, done: (lines: string[] | undefined) => void) {
  execFile(windows ? "powershell.exe" : "ps", windows ? CHILDREN(pid) : PS, { encoding: "utf8", windowsHide: true, timeout: 20_000, maxBuffer: 2 ** 25 }, (e, out) => done(e ? undefined : childLines(pid, String(out ?? ""))))
}

export const shell = () => (windows ? { file: "powershell.exe", args: ["-NoLogo"] } : { file: process.env.SHELL || (mac ? "/bin/zsh" : "/bin/bash"), args: ["-l"] })
export const shellName = windows ? "PowerShell" : path.basename(process.env.SHELL || (mac ? "zsh" : "bash"))
export const clearScreen = windows ? "cls\r" : "clear\r"
export const runLine = (program: string, ...args: string[]) => `${windows ? "& " : ""}${[program, ...args].map((a) => (/^[\w./:\\=-]+$/.test(a) && a !== program ? a : `"${a}"`)).join(" ")}`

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
      const found = execFileSync("where.exe", [name], quiet).split(/\r?\n/).map((l) => l.trim()).find((l) => /\.(exe|cmd|bat|com)$/i.test(l))
      if (found) return found
    } catch {
    }
  }
  return undefined
}
