import { execFile, spawn } from "node:child_process"
import path from "node:path"
import { repo } from "../../../engine/src/places.ts"
import { windows } from "../../../engine/src/platform.ts"

const git = (...args: string[]) =>
  new Promise<string>((resolve) => execFile("git", ["-C", repo, ...args], { windowsHide: true, timeout: 60_000 }, (e, out) => resolve(e ? "" : String(out).trim())))

export interface Version {
  version: string
  branch: string
  commit: string
  latest?: string
  newer: boolean
  checked?: string
}
let known: Version | undefined
let asking: Promise<Version> | undefined

export function versionInfo(fresh = false): Promise<Version> {
  if (known && !fresh && Date.now() - Date.parse(known.checked ?? "0") < 3 * 3600_000) return Promise.resolve(known)
  asking ??= (async () => {
    await git("fetch", "-q", "--tags", "origin", "stable")
    const [version, branch, commit, latestCommit] = await Promise.all([git("describe", "--tags", "--abbrev=0", "--match", "v*", "HEAD"), git("branch", "--show-current"), git("rev-parse", "--short", "HEAD"), git("rev-parse", "--short", "origin/stable")])
    const latest = latestCommit ? await git("describe", "--tags", "--abbrev=0", "--match", "v*", "origin/stable") : ""
    const behind = latestCommit ? Number(await git("rev-list", "--count", `HEAD..origin/stable`)) : 0
    known = { version, branch, commit, ...(latest ? { latest } : {}), newer: behind > 0, checked: new Date().toISOString() }
    return known
  })().finally(() => (asking = undefined))
  return asking
}

export function startUpdate() {
  if (!windows) throw new Error("on this system, update from a terminal: git pull, then ./next/install.sh")
  const script = path.join(repo, "next", "update.ps1")
  const inner = `conhost.exe --headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${script}"`
  spawn("powershell.exe", ["-NoProfile", "-Command", `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${inner}' } | Out-Null`], { windowsHide: true, detached: true, stdio: "ignore" }).unref()
  return { updating: true }
}
