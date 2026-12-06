// Narration as it is spoken: names said right, and room to breathe.
//
// - Pronunciations. A name a voice says wrong (Loewi, Du Bois-Reymond) is respelled for
//   the voice only -- "Loewi" sent as "Lervee" -- and the word timings that come back are
//   given the real spelling again, so subtitles, chapters and the beats a scene times to
//   its words still read "Loewi". Every engine gets the respellings: Kokoro reads names
//   through espeak here, not a dictionary of its own, and espeak needs them too.
// - Pauses. A scene is spoken sentence by sentence and the pieces joined with a breath --
//   a longer one before a sentence that turns the idea ("But", "Now") -- and a section
//   scene by scene, a longer pause between scenes. Each piece is cut to its own speech
//   first, so a pause is exactly as planned whatever silence the voice left.
//
// Scenes are measured, and the render speaks, through `speak` and `speakScenes` here, so
// the timing a scene was made to and the timing it is cut to cannot differ.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const tools = require("./tools");
const speech = require("./speech");
const { RT } = require("./paths");

const SCENE_PAUSE_MS = 1100;       // between two scenes of a section: the picture settles
const SENTENCE_PAUSE_MS = 1000;    // after a sentence: with its own fall, about 1.2 s -- room to absorb (17 Nov)
const TURN_PAUSE_MS = 1400;        // before one that turns the idea ("But", "Now"): about 1.6 s
const TURNS = new Set("but however now later then next so yet still instead meanwhile first second third finally today".split(" "));
const EDGE_BEFORE_MS = 60;         // kept before a piece's first word
const EDGE_AFTER_MS = 200;         // and after its last: the word's own fall, never clipped

const SENTENCE_END = /(?<=[.?!])["')\]]*\s+(?=["'([]?[A-Z0-9])/g;
const NOT_AN_END = /(?:\b[A-Z]|\b(?:Dr|Mr|Mrs|Ms|St|Prof|vs|etc|e\.g|i\.e|cf|No|Fig))\.$/;
const WORD = /\S+/g;
const EDGE = /^\W+|\W+$/g;
const isSaid = token => /[\p{L}\p{N}]/u.test(token);   // what a voice gives a timing for

/**
 * The text the voice is given, and for each token it will say, which written word it
 * stands for: [place, as written].
 */
function respell(text, sounds) {
  const lowered = new Map(Object.entries(sounds || {}).filter(([k, v]) => k.trim() && String(v).trim())
    .map(([k, v]) => [k.toLowerCase().split(/\s+/).filter(Boolean).join(" "), String(v).trim()]));
  const longest = Math.max(1, ...[...lowered.keys()].map(k => k.split(" ").length));
  const tokens = text.match(WORD) || [];
  const bares = tokens.map(t => t.replace(EDGE, ""));
  const said = [], origin = [];
  let place = 0;
  while (place < tokens.length) {
    let size = 1, spoken = null, name = [];
    for (let s = Math.min(longest, tokens.length - place); s > 0; s--) {
      name = bares.slice(place, place + s);
      spoken = name.every(Boolean) ? lowered.get(name.join(" ").toLowerCase()) : null;
      if (spoken) { size = s; break; }
    }
    if (!spoken) {
      said.push(tokens[place]);
      origin.push([place, bares[place]]);
      place += 1;
      continue;
    }
    const first = tokens[place], last = tokens[place + size - 1];
    const lead = first.slice(0, first.indexOf(name[0]));
    const tail = last.slice(last.indexOf(name[name.length - 1]) + name[name.length - 1].length);
    said.push(lead + spoken + tail);
    const parts = spoken.split(/\s+/);
    if (parts.length === size) parts.forEach((_, i) => origin.push([place + i, name[i]]));
    else parts.forEach(() => origin.push([place, name.join(" ")]));
    place += size;
  }
  return [said.join(" "), origin];
}

/**
 * The timings with every word given its written spelling, a respelled name's parts joined
 * into one. Only the tokens a voice times (words and numbers, not a lone mark) are
 * matched; left alone when the counts differ -- a wrong match is worse than none.
 */
function restore(words, saidText, origin) {
  const timed = (saidText.match(WORD) || []).map((token, i) => [token, origin[i]]).filter(([token]) => isSaid(token)).map(([, o]) => o);
  if (!words.length || words.length !== timed.length) return words;
  const merged = [];
  words.forEach((timing, i) => {
    const [place, written] = timed[i];
    if (i && timed[i - 1][0] === place) {
      const last = merged[merged.length - 1];
      last.duration_ms = timing.start_ms + timing.duration_ms - last.start_ms;
    } else merged.push({ text: written || timing.text, start_ms: timing.start_ms, duration_ms: timing.duration_ms });
  });
  return merged;
}

/** The narration's sentences, in order; an initial or a title does not end one. */
function sentences(text) {
  const found = [];
  let start = 0;
  for (const end of text.matchAll(SENTENCE_END)) {
    if (NOT_AN_END.test(text.slice(start, end.index).replace(/["')\]]+$/, ""))) continue;
    found.push(text.slice(start, end.index).trim());
    start = end.index + end[0].length;
  }
  found.push(text.slice(start).trim());
  return found.filter(Boolean);
}

/** The pause after each sentence: a breath, a longer one before a turn, none after the last. `pace` (ms) sets them:
 *  { sentence, turn } (the new app's course settings, 22 Nov); unset, the old defaults. */
function breaths(parts, pace = {}) {
  return parts.map((_, i) => {
    const following = parts[i + 1] || "";
    if (!following) return 0;
    const first = following.split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, "");
    return TURNS.has(first) ? (pace.turn ?? TURN_PAUSE_MS) : (pace.sentence ?? SENTENCE_PAUSE_MS);
  });
}

const scratch = () => fs.mkdtempSync(path.join(RT, "tmp", "speech-"));
const ensureTmp = () => fs.mkdirSync(path.join(RT, "tmp"), { recursive: true });

/** One run of speech, its names said as the pronunciation list says. */
async function speakPiece(text, target, provider, voice, sounds) {
  const [said, origin] = respell(text, sounds);
  const spoken = await speech.synthesiseNarration(said, target, provider, voice);
  if (said === (text.match(WORD) || []).join(" ")) return spoken;
  const words = restore(spoken.words, said, origin);
  speech.saveWordTimings(target, words);
  return { ...spoken, words };
}

/** One scene's narration: sentence by sentence, a breath between them. */
async function speak(text, target, provider, voice, sounds = {}, pace = {}) {
  const parts = sentences(text);
  if (parts.length <= 1) return speakPiece(text, target, provider, voice, sounds);
  ensureTmp();
  const folder = scratch();
  try {
    const pieces = [];
    for (const [i, part] of parts.entries()) pieces.push(await speakPiece(part, path.join(folder, `sentence${String(i).padStart(3, "0")}${path.extname(target)}`), provider, voice, sounds));
    return await join(pieces, breaths(parts, pace), target);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

/**
 * A section, scene by scene, a pause after each: `pausesMs` one per scene (the plan's
 * scene joins; the last is the quiet before the next section), else `pauseMs` between.
 */
async function speakScenes(scenes, target, provider, voice, sounds = {}, pauseMs = SCENE_PAUSE_MS, pausesMs = []) {
  const kept = scenes.map((scene, i) => [scene, i < pausesMs.length ? pausesMs[i] : null]).filter(([scene]) => scene.trim());
  const texts = kept.map(([scene]) => scene);
  const gaps = kept.map(([, pause], i) => (pause !== null ? pause : i < kept.length - 1 ? pauseMs : 0));
  if (texts.length <= 1 && !gaps.some(Boolean)) return speak(texts.join(" "), target, provider, voice, sounds);
  ensureTmp();
  const folder = scratch();
  try {
    const pieces = [];
    for (const [i, scene] of texts.entries()) pieces.push(await speak(scene, path.join(folder, `scene${String(i).padStart(3, "0")}${path.extname(target)}`), provider, voice, sounds));
    return await join(pieces, gaps, target);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

/** [start, end] in ms of a piece to keep: its speech and a short edge; all of it without timings. */
function speechSpan(piece) {
  if (!piece.words.length) return [0, piece.duration_ms];
  const first = piece.words[0].start_ms;
  const last = Math.max(...piece.words.map(w => w.start_ms + w.duration_ms));
  return [Math.max(0, first - EDGE_BEFORE_MS), Math.min(piece.duration_ms, last + EDGE_AFTER_MS)];
}

/** Pieces joined, each followed by its gap; the word timings moved to where they land. */
async function join(pieces, gaps, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const spans = pieces.map(speechSpan);
  const words = [];
  let offset = 0;
  pieces.forEach((piece, i) => {
    const [start, end] = spans[i];
    for (const w of piece.words) words.push({ text: w.text, start_ms: w.start_ms - start + offset, duration_ms: w.duration_ms });
    offset += end - start + gaps[i];
  });
  const inputs = pieces.flatMap(p => ["-i", p.audio_path]);
  const padded = pieces.map((_, i) => `[${i}:a]aformat=sample_rates=24000:channel_layouts=mono,atrim=start=${(spans[i][0] / 1000).toFixed(3)}:end=${(spans[i][1] / 1000).toFixed(3)},asetpts=PTS-STARTPTS`
    + (gaps[i] ? `,apad=pad_dur=${(gaps[i] / 1000).toFixed(3)}` : "") + `[p${i}];`).join("");
  const graph = padded + pieces.map((_, i) => `[p${i}]`).join("") + `concat=n=${pieces.length}:v=0:a=1[out]`;
  const codec = target.toLowerCase().endsWith(".mp3") ? ["-c:a", "libmp3lame", "-q:a", "2"] : [];
  try {
    await tools.runFfmpeg([...inputs, "-filter_complex", graph, "-map", "[out]", "-ar", "24000", "-ac", "1", ...codec, target], "joining the narration", { timeout: 300000 });
  } catch (error) { throw new speech.SpeechFailed(`The narration could not be joined: ${error.message.slice(-300)}`); }
  speech.saveWordTimings(target, words);
  return { ...pieces[0], audio_path: target, duration_ms: await speech.measureAudioDurationMs(target), words };
}

module.exports = { speak, speakScenes, respell, restore, sentences, breaths, SENTENCE_PAUSE_MS,
  TURN_PAUSE_MS };
