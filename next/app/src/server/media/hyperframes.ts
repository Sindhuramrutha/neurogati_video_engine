import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { repo } from "../../../../engine/src/places.ts"
import { programs } from "../../../../engine/src/platform.ts"
import { killTree, track } from "../../../../engine/src/processes.ts"

const node = programs.node
const gate = path.join(repo, "next", "tools", "hyperframes-gate.mjs")

export function hyperframes(args: string[], cwd: string, timeout = 15 * 60_000, onTurn?: (now: boolean) => void, onChild?: (pid: number) => void, onProgress?: (pct: number) => void) {
  return new Promise<string>((resolve, reject) => {
    let out = ""
    let err = ""
    const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" }
    delete env.ELECTRON_RUN_AS_NODE
    const child = track(spawn(node, [gate, ...args], { cwd, windowsHide: true, env }))
    if (child.pid) onChild?.(child.pid)
    let late = false
    const limit = () => setTimeout(() => ((late = true), killTree(child.pid)), timeout)
    let timer = limit()
    child.stdout!.on("data", (d: Buffer) => {
      const said = d.toString()
      out += said
      if (out.length > 2_000_000) out = out.slice(-1_000_000)
      if (onProgress)
        for (const m of said.matchAll(/"pct":(\d+)|\s(\d{1,3})%\s/g)) {
          const pct = Number(m[1] ?? m[2])
          if (pct >= 0 && pct <= 100) onProgress(pct)
        }
    })
    child.stderr!.on("data", (d: Buffer) => {
      const said = d.toString()
      err += said
      if (said.includes("waiting for a free slot")) {
        clearTimeout(timer)
        onTurn?.(false)
      }
      if (said.includes("its turn")) {
        timer = limit()
        onTurn?.(true)
      }
    })
    child.on("error", reject)
    child.on("exit", (code) => {
      clearTimeout(timer)
      if (late) return reject(new Error(`hyperframes ${args[0]}: not done in ${Math.round(timeout / 60_000)} minutes, so the app ended it`))
      if (code === 0) resolve(out)
      else {
        keepFailure(args, cwd, code, out, err)
        reject(new Error(`hyperframes ${args[0]}: ${whatWentWrong(`${out}\n${err}`) || `exit ${code}`}`))
      }
    })
  })
}

const NOISE = /^\s*(\[Browser:(WARN|LOG|INFO|DEBUG)\]|\[motion-blur\]|\[hyperframes\] (\.env:|waiting for a free slot|its turn)|.*GL Driver Message|.*GPU stall due to ReadPixels)/
export function whatWentWrong(text: string, most = 700) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim() && !NOISE.test(l))
  const errors = lines.filter((l) => /error|fail|cannot|can't|could not|not found|exception|refused|denied|invalid|✗|ENOENT|EACCES|timed? ?out/i.test(l))
  const told = [...new Set([...errors.slice(0, 6), ...lines.slice(-3)])].join("\n")
  return told.length > most ? `${told.slice(0, most)}…` : told
}

function keepFailure(args: string[], cwd: string, code: number | null, out: string, err: string) {
  try {
    const file = path.join(repo, ".rt", "logs", "hyperframes-failures.log")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (fs.existsSync(file) && fs.statSync(file).size > 5 * 2 ** 20) fs.renameSync(file, `${file}.old`)
    fs.appendFileSync(file, `\n===== ${new Date().toISOString()} hyperframes ${args.join(" ")} (in ${cwd}) exit ${code}\n${out.slice(-20_000)}\n--- stderr ---\n${err.slice(-40_000)}\n`)
  } catch {
  }
}

export function lastJson<T>(text: string): T {
  const start = text.indexOf("{")
  if (start < 0) throw new Error(`no JSON in: ${text.slice(-300)}`)
  return JSON.parse(text.slice(start)) as T
}

export interface Block {
  name: string
  kind: "block" | "component"
  title: string
  description: string
  tags: string[]
  seconds?: number
  params: { key: string; label: string; type: string; default?: string }[]
}

export function registryBlocks(): Block[] {
  const root = path.join(repo, "next", "vendor", "hyperframes", "registry")
  const out: Block[] = []
  for (const kind of ["blocks", "components"] as const) {
    const dir = path.join(root, kind)
    if (!fs.existsSync(dir)) continue
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name, "registry-item.json")
      if (!fs.existsSync(file)) continue
      const item = JSON.parse(fs.readFileSync(file, "utf8")) as { name: string; title?: string; description?: string; tags?: string[]; duration?: number; params?: Block["params"] }
      const words = `${item.name} ${(item.tags ?? []).join(" ")}`.toLowerCase()
      if (/\b(yt|youtube|spotify|chatgpt|claude|heygen|apple|tiktok|instagram|product-demo|mock-ui|cursor)\b/.test(words)) continue
      out.push({
        name: item.name,
        kind: kind === "blocks" ? "block" : "component",
        title: item.title ?? item.name,
        description: item.description ?? "",
        tags: item.tags ?? [],
        ...(item.duration ? { seconds: item.duration } : {}),
        params: item.params ?? [],
      })
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export function searchBlocks(query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return registryBlocks().filter((b) => {
    const hay = `${b.name} ${b.title} ${b.tags.join(" ")} ${b.description}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

export function blockVars(block: Block, tokens: Record<string, string>) {
  const pick = (k: string) => {
    const key = k.toLowerCase()
    if (/font/.test(key)) return /body|text/.test(key) ? tokens["--font-body"] : tokens["--font-display"]
    if (/bg|background/.test(key)) return tokens["--bg"]
    if (/accent-?2|secondary/.test(key)) return tokens["--accent-2"]
    if (/accent|highlight/.test(key)) return tokens["--accent"]
    if (/brand|primary/.test(key)) return tokens["--brand"]
    if (/surface|card|panel/.test(key)) return tokens["--surface"]
    if (/border|line|stroke/.test(key)) return tokens["--border"]
    if (/muted|sub/.test(key)) return tokens["--muted"]
    if (/text|fg|fore|ink|color/.test(key)) return tokens["--fg"]
    return undefined
  }
  return Object.fromEntries(block.params.flatMap((p) => (p.type === "color" || /font/i.test(p.key) ? [[p.key, pick(p.key) ?? p.default]] : [])).filter(([, v]) => v))
}
