// The app's MCP server (plan item 27): the tools the Director uses. Agents reach it through
// next/tools/mcp-bridge.mjs (one chapter per connection) as JSON-RPC 2.0 posted to /mcp?chapter=<id>.
// Every call is written to the chapter's activity log (<chapter>/.director/activity.jsonl), which the app shows live.
import fs from "node:fs"
import type http from "node:http"
import path from "node:path"
import { chapterPath } from "./chapters.ts"
import { tools, type Tool } from "./tools/index.ts"

interface Request {
  jsonrpc: "2.0"
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

const instructions =
  "The Explainer app's tools for one chapter of a teaching video. Start with chapter_status. " +
  "Read DIRECTOR.md in the chapter folder for your job."

const log = (chapter: string, entry: Record<string, unknown>) => {
  const dir = path.join(chapter, ".director")
  fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(path.join(dir, ".gitignore"))) fs.writeFileSync(path.join(dir, ".gitignore"), "*\n")
  fs.appendFileSync(path.join(dir, "activity.jsonl"), JSON.stringify({ time: new Date().toISOString(), ...entry }) + "\n")
}

/** A short, safe summary of a tool's arguments for the activity log (long texts cut). */
const brief = (args: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === "string" ? (v.length > 80 ? v.slice(0, 80) + "…" : v) : Array.isArray(v) ? `[${v.length}]` : v]))

async function call(chapter: string, tool: Tool, args: Record<string, unknown>) {
  const t0 = Date.now()
  try {
    const result = await tool.run(chapter, args)
    log(chapter, { tool: tool.name, args: brief(args), ok: true, ms: Date.now() - t0 })
    const content = typeof result === "string" ? [{ type: "text", text: result }] : result
    return { content }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log(chapter, { tool: tool.name, args: brief(args), ok: false, error: message.slice(0, 300), ms: Date.now() - t0 })
    return { content: [{ type: "text", text: message }], isError: true }
  }
}

async function answer(chapter: string, r: Request) {
  switch (r.method) {
    case "initialize":
      return {
        protocolVersion: (r.params?.protocolVersion as string) ?? "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "explainer", version: "1.0.0" },
        instructions,
      }
    case "ping":
      return {}
    case "tools/list":
      return {
        tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input, annotations: t.annotations })),
      }
    case "tools/call": {
      const name = String(r.params?.name ?? "")
      const tool = tools.find((t) => t.name === name)
      if (!tool) throw Object.assign(new Error(`no such tool: ${name}`), { code: -32602 })
      return call(chapter, tool, (r.params?.arguments as Record<string, unknown>) ?? {})
    }
    default:
      throw Object.assign(new Error(`not supported: ${r.method}`), { code: -32601 })
  }
}

async function one(chapter: string, r: Request) {
  if (r.id === undefined || r.id === null) return undefined // a notification (initialized, cancelled): nothing back
  try {
    return { jsonrpc: "2.0", id: r.id, result: await answer(chapter, r) }
  } catch (error) {
    const e = error as Error & { code?: number }
    return { jsonrpc: "2.0", id: r.id, error: { code: e.code ?? -32603, message: e.message } }
  }
}

/** POST /mcp?chapter=<id>: one message or a batch. */
export async function mcp(req: http.IncomingMessage, res: http.ServerResponse, chapterId: string) {
  const parts: Buffer[] = []
  for await (const part of req) parts.push(part as Buffer)
  const body = JSON.parse(Buffer.concat(parts).toString("utf8") || "null") as Request | Request[]
  const chapter = chapterPath(chapterId)
  const replies = (await Promise.all((Array.isArray(body) ? body : [body]).map((r) => one(chapter, r)))).filter(Boolean)
  if (!replies.length) {
    res.writeHead(202).end()
    return
  }
  res.writeHead(200, { "content-type": "application/json" })
  res.end(JSON.stringify(Array.isArray(body) ? replies : replies[0]))
}
