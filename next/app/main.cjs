// The desktop window: starts the app's local server (next/build/app/server.js) and opens it in an Electron window.
//   .\next\start.ps1     (the Explainer shortcut; the same pages in a browser: .\next\tools\app.ps1 web)
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, dialog, shell } = require("electron");

const repo = path.join(__dirname, "..", "..");
const rt = path.join(repo, ".rt");

// one window: a second start brings the first to the front (and writes nothing to the log: it is not a run of its own)
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

// the project's own programs come first, however the app was opened (its Node for the renderer, its ffmpeg, the
// `hyperframes` command in the Director's terminal)
const windows = process.platform === "win32";
const own = ["node", "bun", "bin"].map((d) => path.join(rt, d, d === "node" && !windows ? "bin" : ""));
process.env.PATH = [...own, ...(process.env.PATH || "").split(path.delimiter).filter((p) => p && !own.includes(p))].join(path.delimiter);

// no Vulkan layer of a graphics card's maker in this window or anything opened from it: NVIDIA's woke the card at every
// start (23 Nov: tools/hyperframes-gate.mjs)
process.env.VK_LOADER_LAYERS_DISABLE = "~implicit~";
process.env.DISABLE_LAYER_NV_OPTIMUS_1 = "1";
// nor Chrome's look at every graphics card two minutes after it opens, which loaded NVIDIA's driver (tools/speak.cjs)
app.commandLine.appendSwitch("disable-gpu-process-for-dx12-info-collection");
// on a laptop with two graphics chips the app's window, and a scene watched live in it, use the one that saves power (the voice
// runs there since 23 Nov with no crash)
app.commandLine.appendSwitch("force_low_power_gpu");

// the app's log, beside the project's other logs (the window has no console to read)
const logFile = path.join(rt, "logs", "explainer.log");
fs.mkdirSync(path.dirname(logFile), { recursive: true });
try {
  if (fs.statSync(logFile).size > 5 * 2 ** 20) fs.renameSync(logFile, logFile + ".old"); // kept short
} catch {}
const log = (kind) => (...args) => fs.appendFileSync(logFile, `${new Date().toISOString()} ${kind} ${args.map((a) => (a instanceof Error ? a.stack : typeof a === "string" ? a : JSON.stringify(a))).join(" ")}\n`);
console.log = log("info");
console.error = log("error");
process.on("uncaughtException", (e) => console.error("uncaught:", e));
process.on("unhandledRejection", (e) => console.error("unhandled:", e));
// why the app closes, written as it closes (30 Nov: it was found closed three times, and nothing said why). A run that
// could not write it (ended from outside, a crash, the power gone) left its mark behind, and the next start says so.
const runMark = path.join(rt, "logs", "running.json");
try {
  const was = JSON.parse(fs.readFileSync(runMark, "utf8"));
  console.error(`the last run (opened ${was.at}) ended without closing: stopped from outside (Task Manager, taskkill), crashed, or the computer lost power or was shut down hard`);
} catch {}
console.log(`the app opens (Electron ${process.versions.electron})`);
fs.writeFileSync(runMark, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
let why;
app.on("before-quit", () => (why ??= "the app was asked to quit"));
app.on("child-process-gone", (_e, d) => d.reason !== "clean-exit" && console.error(`a ${d.type} process of the app stopped: ${d.reason} (exit code ${d.exitCode})`));
process.on("exit", (code) => {
  console.log(`the app closes (exit code ${code}): ${globalThis.explainerClosing ?? why ?? "no reason given"}`);
  try {
    fs.rmSync(runMark, { force: true });
  } catch {}
});

let window;
app.on("second-instance", () => {
  if (window) {
    if (window.isMinimized()) window.restore();
    window.focus();
  }
});

app.whenReady().then(async () => {
  let server;
  try {
    server = await import(pathToFileURL(path.join(__dirname, "..", "build", "app", "server.js")).href);
    await server.startServer();
  } catch (e) {
    // said, never a window that silently does not come (21 Nov: a start with the port taken showed nothing at all)
    const taken = e && e.code === "EADDRINUSE";
    dialog.showErrorBox(
      "Explainer could not start",
      taken ? "Another copy of the app (or its browser version) is already using port 20130. Close it, then open the app again." : String((e && e.stack) || e),
    );
    app.exit(1);
    return;
  }
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    title: "Explainer",
    backgroundColor: "#faf8f4",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  window.on("close", () => (why ??= "its window was closed"));
  window.on("session-end", () => (why = "Windows was shutting down or signing out"));
  window.webContents.on("render-process-gone", (_e, d) => console.error(`the window's page stopped: ${d.reason} (exit code ${d.exitCode})`));
  const { powerMonitor } = require("electron");
  powerMonitor.on("suspend", () => console.log("the computer goes to sleep"));
  powerMonitor.on("resume", () => console.log("the computer woke"));
  // links to other sites open in the browser, never in the app's window
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  await window.loadURL(`http://127.0.0.1:${server.port}`);
});

app.on("window-all-closed", () => app.quit());
