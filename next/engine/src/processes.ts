import type { ChildProcess } from "node:child_process"
import { endTree } from "./platform.ts"

const running = new Set<ChildProcess>()

let ending = false
export const closing = () => ending
export function closeApp(reason = "asked to close (start.ps1 -Stop, a restart, or the app's own close)") {
  ending = true
  ;(globalThis as { explainerClosing?: string }).explainerClosing = reason
  setTimeout(() => process.exit(0), 200)
}

export function killTree(pid: number | undefined) {
  if (pid) endTree(pid)
}

export function track(child: ChildProcess, limit?: number) {
  running.add(child)
  const timer = limit ? setTimeout(() => killTree(child.pid), limit) : undefined
  child.once("exit", () => {
    if (timer) clearTimeout(timer)
    running.delete(child)
  })
  return child
}

process.once("exit", () => {
  ending = true
  for (const child of running) killTree(child.pid)
})
