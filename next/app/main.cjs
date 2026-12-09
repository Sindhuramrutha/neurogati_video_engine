"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, dialog, shell } = require("electron");

const repo = path.join(__dirname, "..", "..");
const rt = path.join(repo, ".rt");

if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

const windows = process.platform === "win32";
const own = ["node", "bun", "bin"].map((d) => path.join(rt, d, d === "node" && !windows ? "bin" : ""));
process.env.PATH = [...own, ...(process.env.PATH || "").split(path.delimiter).filter((p) => p && !own.includes(p))].join(path.delimiter);

process.env.VK_LOADER_LAYERS_DISABLE = "~implicit~";
process.env.DISABLE_LAYER_NV_OPTIMUS_1 = "1";
app.commandLine.appendSwitch("disable-gpu-process-for-dx12-info-collection");
app.commandLine.appendSwitch("force_low_power_gpu");

const logFile = path.join(rt, "logs", "explainer.log");
fs.mkdirSync(path.dirname(logFile), { recursive: true });
try {
  if (fs.statSync(logFile).size > 5 * 2 ** 20) fs.renameSync(logFile, logFile + ".old");
} catch {}
const log = (kind) => (...args) => fs.appendFileSync(logFile, `${new Date().toISOString()} ${kind} ${args.map((a) => (a instanceof Error ? a.stack : typeof a === "string" ? a : JSON.stringify(a))).join(" ")}\n`);
console.log = log("info");
console.error = log("error");
process.on("uncaughtException", (e) => console.error("uncaught:", e));
process.on("unhandledRejection", (e) => console.error("unhandled:", e));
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
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  await window.loadURL(`http://127.0.0.1:${server.port}`);
});

app.on("window-all-closed", () => app.quit());
