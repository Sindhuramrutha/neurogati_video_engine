// The voices' window: one hidden window of the app runs every voice model (voice-engine/),
// on the GPU through WebGPU. It is opened the first time a voice is asked for and kept;
// jobs go to it one at a time (one GPU), each with a generous limit, the window remade if
// its page dies. It answers only its own page, the ONNX runtime and Transformers.js from
// node_modules, and the model files in .rt/m -- every other request is refused.
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const { MODELS } = require("./model-files");

const SCHEME = "voice";
const HOST = `${SCHEME}://voice.local`;
const PAGE = path.join(__dirname, "voice-engine");
const MODULES = path.join(__dirname, "node_modules");
const SERVED_PACKAGES = ["onnxruntime-web/dist/", "onnxruntime-common/dist/", "@huggingface/transformers/dist/"];
const JOB_LIMIT_MS = 20 * 60 * 1000;       // the first job of a model also loads it
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".json": "application/json", ".wasm": "application/wasm" };
const SCHEMES = [{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }];

const pending = new Map();                  // job id -> { input, outputs }
let window = null, opening = null, line = Promise.resolve();

function electron() {
  try { const found = require("electron"); return typeof found === "object" && found.BrowserWindow ? found : null; } catch { return null; }
}

/** Voices run only inside the app (they need its window). */
const isAvailable = () => Boolean(electron());

const inside = (base, relative) => {
  const target = path.resolve(base, relative);
  return target.startsWith(path.resolve(base) + path.sep) ? target : null;
};

function fileFor(pathname) {
  if (pathname === "/" || pathname === "/index.html") return path.join(PAGE, "index.html");
  if (pathname === "/engine.js") return path.join(PAGE, "engine.js");
  if (pathname.startsWith("/m/")) return inside(MODELS, pathname.slice(3));
  if (pathname.startsWith("/nm/")) {
    const relative = pathname.slice(4);
    return SERVED_PACKAGES.some(p => relative.startsWith(p)) ? inside(MODULES, relative) : null;
  }
  return null;
}

async function answer(request) {
  const url = new URL(request.url);
  const pathname = decodeURIComponent(url.pathname);
  const [, kind, id, name] = pathname.split("/");
  if (url.host !== "voice.local") return new Response("", { status: 404 });
  if (kind === "job" && pending.has(id)) return new Response(pending.get(id).input, { status: 200 });
  if (kind === "out" && request.method === "POST" && pending.has(id)) {
    pending.get(id).outputs[name] = Buffer.from(await request.arrayBuffer());
    return new Response("", { status: 200 });
  }
  const file = fileFor(pathname);
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response("", { status: 404 });
  const headers = { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "content-length": String(fs.statSync(file).size) };
  return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers });
}

async function open() {
  const { BrowserWindow, session } = electron();
  const ses = session.fromPartition("voices", { cache: false });
  if (!ses.__voiceHandled) {
    ses.protocol.handle(SCHEME, answer);
    ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith(`${SCHEME}:`) && !details.url.startsWith("devtools:") && !details.url.startsWith("blob:") && !details.url.startsWith("data:") }));
    ses.__voiceHandled = true;
  }
  const made = new BrowserWindow({ show: false, width: 320, height: 240,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  made.webContents.on("render-process-gone", () => { if (window === made) window = null; });
  made.webContents.on("console-message", event => { if (event.level === "error" || event.level === 3) console.error(`voice window: ${event.message}`); });
  await made.loadURL(`${HOST}/index.html${process.env.VOICE_CPU ? "?cpu" : ""}`); // VOICE_CPU: the processor only
  const deadline = Date.now() + 60000;
  while (!(await made.webContents.executeJavaScript("window.__voiceReady === true"))) {
    if (Date.now() > deadline) { made.destroy(); throw new Error("the voices' window did not start"); }
    await new Promise(done => setTimeout(done, 100));
  }
  return made;
}

async function ready() {
  if (window && !window.isDestroyed()) return window;
  if (!opening) opening = open().then(made => { window = made; return made; }).finally(() => { opening = null; });
  return opening;
}

/**
 * One job in the voices' window: `job` (small, JSON) and an optional `input` buffer the
 * page fetches. Resolves to { ...answer, outputs: { name: Buffer } }.
 */
function run(job, input = null) {
  if (!isAvailable()) return Promise.reject(new Error("the voices run in the app's window: open the app"));
  const turn = line.then(async () => {
    const page = await ready();
    const id = crypto.randomUUID();
    pending.set(id, { input: input || Buffer.alloc(0), outputs: {} });
    let timer;
    try {
      const answered = await Promise.race([
        page.webContents.executeJavaScript(`window.__voice.run(${JSON.stringify({ ...job, id })})`),
        new Promise((_, refuse) => { timer = setTimeout(() => refuse(new Error(`the ${job.kind} voice took longer than ${JOB_LIMIT_MS / 60000} minutes`)), JOB_LIMIT_MS); }),
      ]);
      if (!answered || !answered.ok) throw new Error(`the ${job.kind} voice failed: ${(answered && answered.error) || "no answer"}`);
      return { ...answered, outputs: pending.get(id).outputs };
    } catch (error) {
      if (/took longer/.test(error.message) && window) { window.destroy(); window = null; }
      throw error;
    } finally { clearTimeout(timer); pending.delete(id); }
  });
  line = turn.catch(() => {});
  return turn;
}

/** What the window runs on: "webgpu" or "wasm" (the CPU). */
async function device() {
  const page = await ready();
  return page.webContents.executeJavaScript("window.__voice.device");
}

module.exports = { SCHEMES, isAvailable, run, device };
