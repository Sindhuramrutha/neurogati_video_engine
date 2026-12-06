// The long jobs the app starts (renders through the HyperFrames gate, each scene's voice in Electron): each is ended
// with everything it started. Killing a process leaves its children running (21 Nov: a render's Chrome
// kept the graphics card after its job was gone, and renders outlived the app), so a job is ended as a tree.
import type { ChildProcess } from "node:child_process"
import { endTree } from "./platform.ts"

const running = new Set<ChildProcess>()

/** Ends a process and every process it started. */
/** The app is closing, and ends what it started: work cut off so has not failed, and goes on when it opens again. */
let ending = false
export const closing = () => ending
/** Closes the app: what it runs is ended, and goes on at its next start. */
export function closeApp(reason = "asked to close (start.ps1 -Stop, a restart, or the app's own close)") {
  ending = true
  // the desktop window writes it in the app's log as the process ends (main.cjs)
  ;(globalThis as { explainerClosing?: string }).explainerClosing = reason
  setTimeout(() => process.exit(0), 200)
}

export function killTree(pid: number | undefined) {
  if (pid) endTree(pid)
}

/** Keeps a job's process, to be ended with the app; given a time limit, ended (as a tree) when it passes. */
export function track(child: ChildProcess, limit?: number) {
  running.add(child)
  const timer = limit ? setTimeout(() => killTree(child.pid), limit) : undefined
  child.once("exit", () => {
    if (timer) clearTimeout(timer)
    running.delete(child)
  })
  return child
}

// the jobs end with the app (a render or a voice must not outlive it)
process.once("exit", () => {
  ending = true
  for (const child of running) killTree(child.pid)
})
