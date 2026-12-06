// Writes next/docs/TOOLS.md from the app's MCP server itself: every tool the Director has, its description and its
// arguments, read from the code (app/src/server/tools/), so the page can never drift from what the agent is given.
//   bun next/tools/docs-tools.ts
import fs from "node:fs"
import path from "node:path"
import { tools } from "../app/src/server/tools/index.ts"

const out = path.join(import.meta.dir, "..", "docs", "TOOLS.md")
const arg = (name: string, s: Record<string, unknown>, required: boolean) => {
  const type = Array.isArray(s.enum) ? (s.enum as string[]).map((v) => `"${v}"`).join(" \\| ") : String(s.type ?? "any")
  return `\`${name}\` ${type}${required ? "" : " (optional)"}${s.description ? `: ${String(s.description)}` : ""}`
}
const lines = [
  "# The Director's tools",
  "",
  "Written by `next/tools/docs-tools.ts` from the app's MCP server (`next/app/src/server/tools/`): do not edit by hand.",
  `${tools.length} tools, in the order a chapter is made. A Director reaches them through \`next/tools/mcp-bridge.mjs\`;`,
  "every call is logged in the chapter's `.director/activity.jsonl` (its tool, arguments, time taken, and any error).",
  "",
  "| Tool | Reads only | What it does | Arguments |",
  "| --- | --- | --- | --- |",
]
for (const t of tools) {
  const props = (t.input.properties ?? {}) as Record<string, Record<string, unknown>>
  const required = new Set((t.input.required ?? []) as string[])
  const args = Object.entries(props).map(([k, s]) => arg(k, s, required.has(k)))
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ")
  lines.push(`| \`${t.name}\` | ${t.annotations?.readOnlyHint ? "yes" : ""} | ${cell(t.description)} | ${args.length ? cell(args.join("; ")) : "none"} |`)
}
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, lines.join("\n") + "\n")
console.log(`wrote ${path.relative(path.join(import.meta.dir, "..", ".."), out)}: ${tools.length} tools`)
