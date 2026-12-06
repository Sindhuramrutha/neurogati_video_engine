// The voice and alignment models, fetched once from Hugging Face into the project folder
// (.rt/m/<short name>/...: short, because native code opens them and Windows paths are
// limited). A file is written beside its place as .part and renamed when whole, so a
// download cut off is never mistaken for a model; a later call resumes it.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { RT } = require("./paths");

const MODELS = path.join(RT, "m");
const HUB = "https://huggingface.co";
const busy = new Map();            // one download of a file at a time, however many ask

/** Where `name`'s files live; nothing is fetched. */
const folderOf = name => path.join(MODELS, name);

const isPresent = (name, files) => files.every(file => fs.existsSync(path.join(folderOf(name), file)));

async function fetchOne(repo, file, target, onBytes) {
  const part = `${target}.part`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  const response = await fetch(`${HUB}/${repo}/resolve/main/${file}`, { headers: have ? { range: `bytes=${have}-` } : {}, redirect: "follow" });
  if (!response.ok && response.status !== 206) throw new Error(`${repo}/${file} could not be fetched (${response.status})`);
  const resumed = response.status === 206;
  const out = fs.createWriteStream(part, { flags: resumed ? "a" : "w" });
  let written = resumed ? have : 0;
  try {
    for await (const chunk of response.body) {
      if (!out.write(chunk)) await new Promise(done => out.once("drain", done));
      written += chunk.length;
      onBytes(written);
    }
  } finally { await new Promise(done => out.end(done)); }
  fs.renameSync(part, target);
}

/**
 * `files` of `repo` in .rt/m/<name>/, fetched when missing; returns the folder.
 * `progress(text)` hears how far a download has come.
 */
async function ensure(name, repo, files, progress = () => {}) {
  const folder = folderOf(name);
  for (const file of files) {
    const target = path.join(folder, file);
    if (fs.existsSync(target)) continue;
    if (!busy.has(target)) {
      let last = 0;
      const job = fetchOne(repo, file, target, bytes => {
        if (bytes - last < 20e6) return;
        last = bytes;
        progress(`Fetching the ${name} voice model once: ${file} (${Math.round(bytes / 1e6)} MB so far)`);
      }).finally(() => busy.delete(target));
      busy.set(target, job);
    }
    await busy.get(target);
  }
  return folder;
}

module.exports = { MODELS, folderOf, isPresent, ensure };
