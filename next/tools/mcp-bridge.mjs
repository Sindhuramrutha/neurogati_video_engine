import http from "node:http"
import readline from "node:readline"

const at = process.argv.indexOf("--chapter")
const chapter = at > 0 ? process.argv[at + 1] : undefined
const port = Number(process.env.APP_PORT ?? "20130")
const route = `/mcp?chapter=${encodeURIComponent(chapter ?? "")}`

const out = (message) => process.stdout.write(JSON.stringify(message) + "\n")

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
    if (reply.status === 202) return
    if (reply.text.trim()) process.stdout.write(reply.text.trim() + "\n")
  } catch (error) {
    if (message.id === undefined || message.id === null) return
    const closed = error?.code === "ECONNREFUSED"
    out({
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32000, message: closed ? "The Explainer app is not open. Ask the owner to open it, then try again." : `The call to the app failed: ${error?.message ?? error}` },
    })
  }
}

readline.createInterface({ input: process.stdin }).on("line", (raw) => {
  const line = raw.replace(/^﻿/, "")
  if (line.trim()) void pass(line)
})
