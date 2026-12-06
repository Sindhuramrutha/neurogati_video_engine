// The bridge between a coding agent and the Explainer app (plan item 27). Agents start MCP servers as programs that
// talk JSON-RPC on stdin/stdout, one message a line; the app's tools live in the running app
// (http://127.0.0.1:20130/mcp). This passes each message to the app for one chapter and writes back its answer. The
// app is the prime of everything: when it is not open, every call says so.
//   node next/tools/mcp-bridge.mjs --chapter <id>       (written into each chapter's agent settings by the app)
import http from "node:http"
import readline from "node:readline"

const at = process.argv.indexOf("--chapter")
const chapter = at > 0 ? process.argv[at + 1] : undefined
const port = Number(process.env.APP_PORT ?? "20130")
const route = `/mcp?chapter=${encodeURIComponent(chapter ?? "")}`

const out = (message) => process.stdout.write(JSON.stringify(message) + "\n")

/** One message to the app and its answer. No time limit: a tool may work for many minutes (watching a scene renders
 *  a draft first); Node's fetch gave up after five (21 Nov), and the agent was told the app was not open. */
const post = (body) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: route, method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) } }, (res) => {
      let text = ""
      res.setEncoding("utf8")
      res.on("data", (d) => (text += d))
      res.on("end", () => resolve({ status: res.statusCode, text }))
      res.on("error", reject)
    })
    req.setTimeout(0)
    req.on("error", reject)
    req.end(body)
  })

async function pass(line) {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return out({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } })
  }
  try {
    const reply = await post(line)
    if (reply.status === 202) return // a notification: nothing comes back
    if (reply.text.trim()) process.stdout.write(reply.text.trim() + "\n")
  } catch (error) {
    if (message.id === undefined || message.id === null) return
    // the app not running is one thing; anything else is said as it is
    const closed = error?.code === "ECONNREFUSED"
    out({
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32000, message: closed ? "The Explainer app is not open. Ask the owner to open it, then try again." : `The call to the app failed: ${error?.message ?? error}` },
    })
  }
}

// side by side: answers carry their request's id, so a slow tool (looking at a scene) never holds up the others
readline.createInterface({ input: process.stdin }).on("line", (raw) => {
  const line = raw.replace(/^﻿/, "") // a byte-order mark some shells put before the first line
  if (line.trim()) void pass(line)
})
