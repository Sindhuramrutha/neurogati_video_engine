"use strict";
const { spawn } = require("node:child_process");
const { ROOT, FFMPEG } = require("./paths");

function run(program, args, { input, timeout = 0, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd: ROOT, windowsHide: true });
    const out = [], err = [];
    let timer = null;
    if (timeout) timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    child.stdout.on("data", d => out.push(d));
    child.stderr.on("data", d => err.push(d));
    child.on("error", reject);
    child.on("close", code => {
      if (timer) clearTimeout(timer);
      const stdout = Buffer.concat(out), stderr = Buffer.concat(err);
      resolve({ code, stdout: binary ? stdout : stdout.toString("utf8"), stderr: stderr.toString("utf8") });
    });
    child.stdin.on("error", () => {});
    if (input) child.stdin.end(input); else child.stdin.end();
  });
}

async function runFfmpeg(args, step = "ffmpeg", options = {}) {
  const result = await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], options);
  if (result.code !== 0) {
    const said = result.stderr.trim().split(/\r?\n/).slice(-6).join("\n");
    throw new Error(`${step} failed: ${said || `exit ${result.code}`}`);
  }
  return result;
}

async function probe(file) {
  const { stderr } = await run(FFMPEG, ["-hide_banner", "-i", file], { timeout: 60000 });
  const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const seconds = duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : 0;
  const video = /Stream #[^\n]*Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/.exec(stderr);
  return { duration_ms: Math.round(seconds * 1000), has_video: Boolean(video), width: video ? Number(video[1]) : 0,
    height: video ? Number(video[2]) : 0, has_audio: /Stream #[^\n]*Audio:/.test(stderr), readable: Boolean(duration) };
}

module.exports = { run, runFfmpeg, probe };
