// Which version of the app this is, and whether a newer release is out (30 Nov: teammates use the app every day; they get
// tested releases only, from the "stable" branch, through next/update.ps1 or Settings > Update).
import { execFile, spawn } from "node:child_process"
import path from "node:path"
import { repo } from "../../../engine/src/places.ts"
import { windows } from "../../../engine/src/platform.ts"

const git = (...args: string[]) =>
  new Promise<string>((resolve) => execFile("git", ["-C", repo, ...args], { windowsHide: true, timeout: 60_000 }, (e, out) => resolve(e ? "" : String(out).trim())))

export interface Version {
  /** the release this copy is ("v2026.11.30"), or none */
  version: string
  /** the branch it follows: "stable" for teammates, "main" for work in progress */
  branch: string
  commit: string
  /** the latest release published, when it could be asked */
  latest?: string
  newer: boolean
  checked?: string
}
let known: Version | undefined
let asking: Promise<Version> | undefined

/** This copy's version, and the latest release (asked of GitHub at most every three hours, or when `fresh`). */
export function versionInfo(fresh = false): Promise<Version> {
  if (known && !fresh && Date.now() - Date.parse(known.checked ?? "0") < 3 * 3600_000) return Promise.resolve(known)
  asking ??= (async () => {
    await git("fetch", "-q", "--tags", "origin", "stable")
    const [version, branch, commit, latestCommit] = await Promise.all([git("describe", "--tags", "--abbrev=0", "--match", "v*", "HEAD"), git("branch", "--show-current"), git("rev-parse", "--short", "HEAD"), git("rev-parse", "--short", "origin/stable")])
    const latest = latestCommit ? await git("describe", "--tags", "--abbrev=0", "--match", "v*", "origin/stable") : ""
    // newer: the published release is not in this copy's history (a copy on main is ahead of every release, never behind)
    const behind = latestCommit ? Number(await git("rev-list", "--count", `HEAD..origin/stable`)) : 0
    known = { version, branch, commit, ...(latest ? { latest } : {}), newer: behind > 0, checked: new Date().toISOString() }
    return known
  })().finally(() => (asking = undefined))
  return asking
}

/** Updates to the latest release: next/update.ps1, started outside the app (it closes the app, updates, opens it again). */
export function startUpdate() {
  if (!windows) throw new Error("on this system, update from a terminal: git pull, then ./next/install.sh")
  const script = path.join(repo, "next", "update.ps1")
  // started by Windows itself, not as the app's child: closing the app ends the app's whole process tree
  const inner = `conhost.exe --headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${script}"`
  spawn("powershell.exe", ["-NoProfile", "-Command", `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${inner}' } | Out-Null`], { windowsHide: true, detached: true, stdio: "ignore" }).unref()
  return { updating: true }
}
