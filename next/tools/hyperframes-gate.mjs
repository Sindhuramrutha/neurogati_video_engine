// The `hyperframes` command, through a gate: at most a few HyperFrames processes (headless Chrome: check, snapshot,
// render) run at once on this machine; the rest wait their turn. Found 19 Nov: seven agents snapshotting at once
// exhausted the 4 GB graphics card, and the NVIDIA driver crashed Windows twice (bug check 0x10E,
// VIDEO_MEMORY_MANAGEMENT_INTERNAL).
// One for every core, and the second and later only while memory is free (HYPERFRAMES_SLOTS for another number): drawing on
// the processor, no card's memory is at stake (25 Nov: six at once drew 2.4 times as fast as one). Until 23 Nov it was sized from free graphics memory and RAM, asking the
// NVIDIA card (nvidia-smi) for every job; that driver crashed Windows again and again, and Chrome draws on the
// Intel graphics here anyway, so nothing in rendering asks the NVIDIA card any more. 21 Nov: a section's render, a
// scene's draft and a check side by side on 16 GB, beside the editor, froze the laptop.
// Drawing runs below normal priority: the owner's own work comes first.
// A quick look (snapshot, check) also has a place of its own while 1.2 GB of RAM is free: found 23 Nov, a chapter's long
// render held the only place, and the other Director's looks waited 15 minutes and gave up. (A render takes about 1.3 GB.)
//   node next/tools/hyperframes-gate.mjs <hyperframes arguments>     (the .rt\bin\hyperframes command runs this)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = path.join(repo, "next", "vendor", "hyperframes", "packages", "cli", "bin", "hyperframes.mjs");
const args = process.argv.slice(2);
// HyperFrames' own cache (its Chrome, fonts, the background-removal model, its run history) in the project's .rt,
// never the owner's user folder (21 Nov: 650 MB had gathered in ~\.cache\hyperframes). Its children inherit it.
process.env.HYPERFRAMES_CACHE_DIR ||= path.join(repo, ".rt", "cache", "hyperframes");
process.env.PUPPETEER_CACHE_DIR ||= path.join(repo, ".rt", "cache", "puppeteer");
process.env.HYPERFRAMES_NO_TELEMETRY ||= "1";
process.env.HYPERFRAMES_RENDER_LOCK ||= "off"; // how many run at once is decided here
// Chrome draws on the processor, never on a graphics card: every job opened a Chrome that first tried the cards, and on
// 23 Nov the NVIDIA card reset 14 seconds into a look, an hour before the laptop froze. ("auto" asks the cards again.)
if (process.platform !== "darwin") process.env.PRODUCER_BROWSER_GPU_MODE ||= "software"; // a Mac has one good card: it may be used
// ... and Vulkan gives it SwiftShader (the processor) only. Drawing on the processor, Chrome still loaded NVIDIA's own
// driver (nvoglv64.dll, the Optimus layer Vulkan adds by itself) at every start, which woke the card: it reset seconds
// after a look and Windows crashed (23 Nov, four times). With this it opens no graphics adapter at all; WebGL works.
if (process.platform === "win32") {
  process.env.VK_LOADER_DRIVERS_SELECT = "*swiftshader*";
  process.env.VK_LOADER_LAYERS_DISABLE = "~implicit~";
  process.env.DISABLE_LAYER_NV_OPTIMUS_1 = "1";
}
// ... and HyperFrames itself, in all its processes, never runs nvidia-smi (tools/no-nvidia.mjs)
process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import=${pathToFileURL(path.join(repo, "next", "tools", "no-nvidia.mjs")).href}`.trim();

// commands that start no browser pass straight through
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
      // beside others, only with memory to spare (the places of those gone are still counted until taken back below)
      if (place !== "look" && taken > 0 && !fs.existsSync(path.join(dir, place)) && os.freemem() < 1.8 * 2 ** 30) continue;
      const slot = path.join(dir, place);
      try {
        fs.mkdirSync(slot); // atomic: only one process gets it
      } catch {
        // taken; reclaim it if its owner is gone (a slot just taken may not have its owner written yet)
        let owner = 0;
        try {
          owner = Number(fs.readFileSync(path.join(slot, "pid"), "utf8").trim());
        } catch {}
        // a place taken before the machine last started is nobody's, whoever has that process number now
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
      os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); // its Chrome and ffmpeg inherit it
    } catch {}
  const child = spawn(process.execPath, [cli, ...args], { stdio: "inherit" });
  const done = (code) => {
    release();
    process.exit(code ?? 1);
  };
  child.on("exit", done);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
}
