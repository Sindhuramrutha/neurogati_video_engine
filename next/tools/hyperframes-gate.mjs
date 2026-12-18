import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = path.join(repo, "next", "vendor", "hyperframes", "packages", "cli", "bin", "hyperframes.mjs");
const args = process.argv.slice(2);
process.env.HYPERFRAMES_CACHE_DIR ||= path.join(repo, ".rt", "cache", "hyperframes");
process.env.PUPPETEER_CACHE_DIR ||= path.join(repo, ".rt", "cache", "puppeteer");
process.env.HYPERFRAMES_NO_TELEMETRY ||= "1";
process.env.HYPERFRAMES_RENDER_LOCK ||= "off";
if (process.platform !== "darwin") process.env.PRODUCER_BROWSER_GPU_MODE ||= "software";
if (process.platform === "win32") {
  process.env.VK_LOADER_DRIVERS_SELECT = "*swiftshader*";
  process.env.VK_LOADER_LAYERS_DISABLE = "~implicit~";
  process.env.DISABLE_LAYER_NV_OPTIMUS_1 = "1";
}
process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import=${pathToFileURL(path.join(repo, "next", "tools", "no-nvidia.mjs")).href}`.trim();

const light = new Set(["--help", "-h", "--version", "-v", "help", "docs", "info", "compositions", "timeline", "lint", "history"]);
if (!args.length || light.has(args[0])) run(() => {});
else gate();

function slots() {
  return Math.max(1, Number(process.env.HYPERFRAMES_SLOTS) || Math.floor(os.cpus().length / 2));
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function gate() {
  const dir = path.join(repo, ".rt", "tmp", "hyperframes-slots");
  fs.mkdirSync(dir, { recursive: true });
  const quick = args[0] === "snapshot" || args[0] === "check";
  const max = slots();
  for (let waited = 0; ; waited++) {
    const places = Array.from({ length: max }, (_, i) => `slot-${i}`);
    if (quick && os.freemem() > 1.2 * 2 ** 30) places.push("look");
    const taken = places.filter((p) => p !== "look" && fs.existsSync(path.join(dir, p))).length;
    for (const place of places) {
      if (place !== "look" && taken > 0 && !fs.existsSync(path.join(dir, place)) && os.freemem() < 1.8 * 2 ** 30) continue;
      const slot = path.join(dir, place);
      try {
        fs.mkdirSync(slot);
      } catch {
        let owner = 0;
        try {
          owner = Number(fs.readFileSync(path.join(slot, "pid"), "utf8").trim());
        } catch {}
        let old = false;
        try {
          old = fs.statSync(slot).mtimeMs < Date.now() - os.uptime() * 1000;
        } catch {}
        if (old || (owner && !alive(owner))) fs.rmSync(slot, { recursive: true, force: true });
        continue;
      }
      fs.writeFileSync(path.join(slot, "pid"), String(process.pid));
      if (waited) console.error("[hyperframes] its turn");
      return run(() => fs.rmSync(slot, { recursive: true, force: true }));
    }
    if (waited === 0) console.error(`[hyperframes] waiting for a free slot (${max} at once on this machine)`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

function run(release) {
  if (args[0] === "render")
    try {
      os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {}
  const child = spawn(process.execPath, [cli, ...args], { stdio: "inherit" });
  const done = (code) => {
    release();
    process.exit(code ?? 1);
  };
  child.on("exit", done);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
}
