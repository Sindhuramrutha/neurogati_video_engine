// Where a pause may be cut into a voice, found in the sound itself (30 Dec). The words' times come from an aligner and are
// often 50 to 250 ms late: a cut placed by them alone falls inside the next word ("I... It pounds when you run").
// engine/src/rests.ts does the same for the script's own {rest}s (29 Dec); this one serves tools/speak.cjs.
"use strict";
const { execFileSync } = require("node:child_process");

const RATE = 48000;
const FRAME = RATE / 200; // 5 ms
const QUIET = -45; // dB: under every sound of a voice, over its breath of room

/** The sound's level in dB, one figure for each 5 ms. */
function levelsOf(file, ffmpeg) {
  const b = execFileSync(ffmpeg, ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", String(RATE), "-"], { maxBuffer: 2 ** 30, windowsHide: true });
  const s = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)));
  const out = new Float32Array(Math.floor(s.length / FRAME));
  for (let k = 0; k < out.length; k++) {
    let a = 0;
    for (let j = k * FRAME; j < (k + 1) * FRAME; j++) a += s[j] * s[j];
    out[k] = 20 * Math.log10(Math.sqrt(a / FRAME) / 32768 + 1e-7);
  }
  return out;
}

/** The cut between two words, in ms: in the quiet between the middle of the first and just after the time given for the
 *  second, close before the second's first sound. Undefined: the voice runs on there, and must not be cut. */
function quietPlace(level, before, next) {
  const from = Math.max(0, Math.round(Math.min(before.start_ms + (before.duration_ms || 0) / 2, next.start_ms - 60) / 5));
  const to = Math.min(level.length, Math.round((next.start_ms + Math.min(150, (next.duration_ms || 0) / 2)) / 5));
  const all = [];
  let start = -1;
  for (let k = from; k <= to; k++) {
    if (k < to && level[k] < QUIET) {
      if (start < 0) start = k;
    } else if (start >= 0) {
      if (k - start >= 6) all.push({ from: start, to: k });
      start = -1;
    }
  }
  const long = (q) => q.to - q.from;
  // the last quiet of 80 ms or more that begins before the next word's time (a word's last sound can stand alone in front
  // of it: "itself", its f), or the longest there is
  const q = all.filter((x) => long(x) >= 16 && x.from < next.start_ms / 5).at(-1) || all.sort((a, b) => long(b) - long(a))[0];
  return q && Math.max((q.from + q.to) / 2, q.to - 8) * 5;
}

module.exports = { levelsOf, quietPlace };
