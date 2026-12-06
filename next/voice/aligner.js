// Word timings for a voice that reports none (Chatterbox, Parler): the audio is heard back
// -- English by wav2vec2, to the 20 ms frame; Hindi, Telugu and the rest by Whisper -- and
// the heard words are matched to the written ones. A written word the listener missed or heard differently
// takes its time from its neighbours, shared by length -- every written word gets a time,
// in order, and the matched ones are where the voice really said them.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const tools = require("./tools");
const host = require("./voice-host");
const { ratio } = require("./difflib");

const plain = word => word.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "");

/** Pairs [written index, heard index] in order: the best match of similar words (Needleman-Wunsch). */
function pairs(written, heard) {
  const n = written.length, m = heard.length, GAP = -0.4;
  const score = Array.from({ length: n + 1 }, (_, i) => new Float64Array(m + 1).fill(0).map((_, j) => (i + j) * GAP));
  const like = (a, b) => (a && b ? (a === b ? 1 : ratio(a, b) >= 0.6 ? ratio(a, b) : -0.6) : -0.6);
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    score[i][j] = Math.max(score[i - 1][j - 1] + like(written[i - 1], heard[j - 1]), score[i - 1][j] + GAP, score[i][j - 1] + GAP);
  }
  const found = [];
  for (let i = n, j = m; i > 0 && j > 0;) {
    const here = score[i][j];
    if (here === score[i - 1][j - 1] + like(written[i - 1], heard[j - 1])) {
      if (like(written[i - 1], heard[j - 1]) > 0) found.unshift([i - 1, j - 1]);
      i -= 1; j -= 1;
    } else if (here === score[i - 1][j] + GAP) i -= 1; else j -= 1;
  }
  return found;
}

/**
 * Timings for `text`'s words (split on spaces, as written) from what was heard:
 * [{text, start, end}] in seconds. `lengthMs` bounds the last ones.
 */
const said = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));   // a lone mark ("--") is not a word

function place(text, heard, lengthMs) {
  const words = said(text);
  const times = new Array(words.length).fill(null);
  for (const [w, h] of pairs(words.map(plain), heard.map(x => plain(x.text)))) {
    const start = Math.round(heard[h].start * 1000);
    const end = Math.round((heard[h].end ?? heard[h].start) * 1000);
    times[w] = [start, Math.max(start + 1, end)];
  }
  // the words between two placed ones share the time between them, by length
  const firstSpoken = heard.length ? Math.round(heard[0].start * 1000) : 0;
  const lastSpoken = heard.length ? Math.round((heard[heard.length - 1].end ?? lengthMs / 1000) * 1000) : lengthMs;
  for (let i = 0; i < words.length;) {
    if (times[i]) { i += 1; continue; }
    let j = i;
    while (j < words.length && !times[j]) j += 1;
    const from = i > 0 ? times[i - 1][1] : firstSpoken;
    const to = j < words.length ? times[j][0] : Math.max(from + 1, Math.min(lengthMs, lastSpoken));
    const sizes = words.slice(i, j).map(w => Math.max(1, plain(w).length));
    const total = sizes.reduce((a, b) => a + b, 0);
    let clock = from;
    for (let k = i; k < j; k++) {
      const span = Math.max(1, Math.round(((to - from) * sizes[k - i]) / total));
      times[k] = [clock, clock + span];
      clock += span;
    }
    i = j;
  }
  return words.map((word, i) => ({ text: word, start_ms: times[i][0], duration_ms: Math.max(1, times[i][1] - times[i][0]) }));
}

// ---- English: heard letter by letter, every 20 ms (wav2vec2) ------------------------------
// wav2vec2 says, every 20 ms, which letter is being said, or none (CTC's "blank"), with
// "|" between words. Read greedily, that is the words it heard, each with the frames of
// its first and last letter -- times to the frame, where Whisper's run a few hundred ms
// late. The heard words are matched to the written ones as Whisper's are: a name heard a
// little differently ("Loewi" as "LOWEE") still matches, and a number ("1921", heard as
// "NINETEEN TWENTY ONE") takes the gap between its neighbours, which is where it was said.
// (A strict fit of the written letters was tried first: one name spelt otherwise than it
// sounds pulled every word after it out of place.)

const vocabulary = () => JSON.parse(fs.readFileSync(path.join(require("./model-files").folderOf("wav2vec2"), "vocab.json"), "utf8"));

/** The words in letter scores [frames x classes]: [{text, first, last}] in frames. */
function heardWords(logits, frames, classes, vocab) {
  const names = Object.fromEntries(Object.entries(vocab).map(([k, v]) => [v, k]));
  const blank = vocab["<pad>"] ?? 0, gap = vocab["|"];
  const words = [];
  let current = null, previous = -1;
  for (let t = 0; t < frames; t++) {
    let best = 0;
    for (let c = 1; c < classes; c++) if (logits[t * classes + c] > logits[t * classes + best]) best = c;
    if (best === gap) { if (current) words.push(current); current = null; }
    else if (best !== blank && best !== previous && names[best] && names[best].length === 1) {
      if (!current) current = { text: "", first: t, last: t };
      current.text += names[best];
      current.last = t;
    } else if (best !== blank && current) current.last = t;     // a letter held
    previous = best;
  }
  if (current) words.push(current);
  return words;
}

async function heardEnglish(samples) {
  // the model expects the audio normalised: zero mean, unit variance
  let mean = 0;
  for (const v of samples) mean += v;
  mean /= samples.length || 1;
  let variance = 0;
  for (const v of samples) variance += (v - mean) ** 2;
  const scale = 1 / Math.sqrt(variance / (samples.length || 1) + 1e-7);
  const input = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) input[i] = (samples[i] - mean) * scale;
  const answer = await host.run({ kind: "ctc" }, Buffer.from(input.buffer));
  const raw = answer.outputs.logits;
  const logits = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const secondsPerFrame = samples.length / 16000 / answer.frames;
  return heardWords(logits, answer.frames, answer.classes, vocabulary())
    .map(w => ({ text: w.text, start: w.first * secondsPerFrame, end: (w.last + 1) * secondsPerFrame }));
}

/** When each of `text`'s words is said in `audioFile` (any format ffmpeg reads). */
async function align(text, audioFile, language = "en", lengthMs = 0) {
  const { stdout } = await tools.runFfmpeg(["-i", audioFile, "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"], "reading the narration to align it", { binary: true, timeout: 120000 });
  const samples = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
  const length = lengthMs || Math.round((samples.length / 16000) * 1000);
  const heard = language === "en" ? await heardEnglish(samples) : (await host.run({ kind: "align", language }, stdout)).words || [];
  return place(text, heard, length);
}

module.exports = { align, place, heardEnglish };
