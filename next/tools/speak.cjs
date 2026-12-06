// Speaks a text and measures when each word is said. Runs under the project's Electron (the local voices use WebGPU).
//   .rt\electron\electron.exe next\tools\speak.cjs <job.json>
// job: { engine, voice, speed, style, model, text, audio, words }   (text: a file; audio: .mp3 out; words: .json out)
// The engines (next/engine/src/voices.ts):
//   kokoro, chatterbox, parler   on this machine, through next/voice (from the old app)
//   openai, gemini               in the cloud; their words are timed by the aligner (they report none)
//   elevenlabs                   in the cloud; it reports each character's time
// A cloud engine's key comes in the SPEAK_KEY environment variable, never in a file.
// Spoken a paragraph at a time (the aligner overflows on minutes of audio at once; a local voice sentence by sentence,
// with a pause after each), then joined with ffmpeg at 48 kHz; each
// word's time is shifted by the paragraphs before it. Writes the audio and {duration_ms, words}.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { app, protocol } = require("electron");

/** Puts `from` in the place of `to`. On Windows a rename over a sound file that another program still has open (the
 *  app's own preview playing a scene) is refused (EPERM): it is tried again for a few seconds, then the new sound is
 *  copied over the old one, which an open file allows (1 Dec: chapter 2's scenes 18 and 28 failed three times each). */
function replaceFile(from, to) {
  for (let i = 0; i < 20; i++) {
    try { fs.renameSync(from, to); return } catch (e) {
      if (!["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500)
    }
  }
  fs.copyFileSync(from, to)
  fs.rmSync(from, { force: true })
}
const voice = path.join(__dirname, "..", "voice");

protocol.registerSchemesAsPrivileged(require(path.join(voice, "voice-host")).SCHEMES);
// a laptop with two graphics chips: the voice runs on the Intel one (23 Nov: about 1.4 times the voice's length there,
// the same words and times; the NVIDIA card's driver reset and the laptop froze four times in a day)
app.commandLine.appendSwitch("force_low_power_gpu");
// no look at every graphics card two minutes after opening (23 Nov: it loaded NVIDIA's driver; the card's error came 120
// seconds after a voice had started, and Windows crashed)
app.commandLine.appendSwitch("disable-gpu-process-for-dx12-info-collection");
// several scenes are spoken at once: each Electron gets its own profile folder, or they lock each other out
app.setPath("userData", path.join(process.env.TEMP || require("os").tmpdir(), `speak-${process.pid}`));

// the project's own ffmpeg, whatever the PATH (an app opened from its shortcut has no project PATH)
const ffmpeg = (args) => execFileSync(path.join(__dirname, "..", "..", ".rt", "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"), ["-y", "-loglevel", "error", ...args], { windowsHide: true });

/** The pauses (ms): the course's, sent in the job (job.pauses, seconds); these when it sends none. Between two
 *  paragraphs longer than between two sentences inside one, so the end of a thought is heard. */
const PAUSES = { sentence: 400, turn: 700, paragraph: 900 };

/** A service's refusal in one plain line: its own message where it sends one (21 Nov: OpenAI's JSON error was cut at
 *  its first line, and the owner saw only `OpenAI said 429: {`). */
function refusal(who, status, body) {
  let message = "";
  try {
    const j = JSON.parse(body);
    message = j.error?.message || j.detail?.message || j.detail || j.message || "";
  } catch {}
  const why = { 401: "the key was refused", 403: "the key may not use this", 429: "over its quota or rate limit (check the account's credits)" }[status];
  return `${who} said ${status}${why ? ` (${why})` : ""}: ${String(message || body).replace(/\s+/g, " ").trim().slice(0, 300)}`;
}

/** A cloud request: its JSON answer, or a clear failure. */
async function ask(url, init, who) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(180000) });
  const body = await r.text();
  if (!r.ok) throw new Error(refusal(who, r.status, body));
  return JSON.parse(body);
}

const pace = (speed) => (speed < 0.95 ? " Speak a little slower than usual." : speed > 1.05 ? " Speak a little faster than usual." : "");

/** One paragraph in the cloud: writes `file` (.mp3); returns its words, or null when they are to be aligned. */
const cloud = {
  async openai(job, text, file) {
    const r = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.SPEAK_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ model: job.model, voice: job.voice, input: text, response_format: "mp3", instructions: `${job.style || "A calm, warm teacher explaining clearly."}${pace(job.speed)}` }),
      signal: AbortSignal.timeout(180000),
    });
    if (!r.ok) throw new Error(refusal("OpenAI", r.status, await r.text()));
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    return null;
  },
  async gemini(job, text, file) {
    const said = `${job.style || "Read this as a calm, warm teacher explaining clearly"}${pace(job.speed)}:\n\n${text}`;
    const r = await ask(`https://generativelanguage.googleapis.com/v1beta/models/${job.model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": process.env.SPEAK_KEY, "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: said }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: job.voice } } } } }),
    }, "Gemini");
    const data = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data;
    if (!data) throw new Error("Gemini sent no audio");
    const pcm = `${file}.pcm`;
    fs.writeFileSync(pcm, Buffer.from(data, "base64"));
    ffmpeg(["-f", "s16le", "-ar", "24000", "-ac", "1", "-i", pcm, "-c:a", "libmp3lame", "-q:a", "2", file]);
    fs.rmSync(pcm, { force: true });
    return null;
  },
  async elevenlabs(job, text, file) {
    const r = await ask(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(job.voice)}/with-timestamps?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": process.env.SPEAK_KEY, "content-type": "application/json" },
      body: JSON.stringify({ text, model_id: job.model, voice_settings: { stability: 0.55, similarity_boost: 0.75, speed: Math.min(1.2, Math.max(0.7, job.speed || 1)) } }),
    }, "ElevenLabs");
    fs.writeFileSync(file, Buffer.from(r.audio_base64, "base64"));
    // characters with their times -> words with theirs
    const a = r.alignment || r.normalized_alignment || { characters: [], character_start_times_seconds: [], character_end_times_seconds: [] };
    const words = [];
    let current = null;
    a.characters.forEach((ch, i) => {
      if (/\s/.test(ch)) {
        if (current) words.push(current);
        current = null;
        return;
      }
      const start = Math.round(a.character_start_times_seconds[i] * 1000);
      const end = Math.round(a.character_end_times_seconds[i] * 1000);
      if (!current) current = { text: ch, start_ms: start, duration_ms: Math.max(1, end - start) };
      else (current.text += ch), (current.duration_ms = Math.max(1, end - current.start_ms));
    });
    if (current) words.push(current);
    return words;
  },
};

/** The words that open a sentence turning the idea: the pause before it is longer. */
const TURNS = new Set("but however now later then next so yet still instead meanwhile first second third finally today".split(" "));

/**
 * A paragraph spoken whole, with breath put in afterwards (22 Nov: spoken one sentence at a time, every sentence began
 * fresh, with no idea of the one before, and a script of short sentences sounded robotic; the owner heard it at once
 * beside the sample). The voice keeps its own flow across the sentences; at each sentence's end the audio is cut in the
 * middle of the voice's own short gap and the gap is lengthened to the pause: `pace.sentence`, or `pace.turn` before a
 * sentence that turns the idea. Returns the new length and the words at their new times.
 */
function breathe(file, words, pace, durationMs, paragraphEnds = new Set()) {
  const cuts = [];
  for (let i = 0; i + 1 < words.length; i++) {
    const held = paragraphEnds.has(i);
    if (!held && !/[.!?]["'”’)\]]*$/.test(words[i].text)) continue;
    const end = words[i].start_ms + (words[i].duration_ms || 0);
    const next = words[i + 1].start_ms;
    const gap = Math.max(0, next - end);
    const first = String(words[i + 1].text).toLowerCase().replace(/[^a-z]/g, "");
    const extra = Math.max(0, (held ? pace.paragraph : TURNS.has(first) ? pace.turn : pace.sentence) - gap);
    if (extra > 20) cuts.push({ at: end + gap / 2, extra, after: i });
  }
  if (!cuts.length) return { duration_ms: durationMs, words };
  const bounds = [0, ...cuts.map((c) => c.at), durationMs];
  const n = bounds.length - 1;
  const parts = [];
  for (let k = 0; k < n; k++) {
    const pad = k < cuts.length ? `,apad=pad_dur=${(cuts[k].extra / 1000).toFixed(3)}` : "";
    parts.push(`[s${k}]atrim=start=${(bounds[k] / 1000).toFixed(3)}:end=${(bounds[k + 1] / 1000).toFixed(3)},asetpts=PTS-STARTPTS${pad}[p${k}]`);
  }
  const graph = `[0:a]asplit=${n}${Array.from({ length: n }, (_, k) => `[s${k}]`).join("")};${parts.join(";")};${Array.from({ length: n }, (_, k) => `[p${k}]`).join("")}concat=n=${n}:v=0:a=1[out]`;
  const out = `${file}.breathed.mp3`;
  ffmpeg(["-i", file, "-filter_complex", graph, "-map", "[out]", "-c:a", "libmp3lame", "-q:a", "2", out]);
  replaceFile(out, file);
  let shift = 0;
  let c = 0;
  const moved = words.map((w, i) => {
    while (c < cuts.length && cuts[c].after < i) shift += cuts[c++].extra;
    return { ...w, start_ms: w.start_ms + shift };
  });
  return { duration_ms: durationMs + cuts.reduce((a, x) => a + x.extra, 0), words: moved };
}

/**
 * Words the voice held far too long, tightened (30 Nov, the owner: "some words are pronounced in a very weird way, slowed
 * down or stretched"). Kokoro holds the last word before a comma or a full stop, and sometimes by three to five times
 * ("brain," 0.76 s; "Tan." 0.8 s), whatever the voice, the pace or how the paragraph is cut; the same text always comes
 * out the same, so a Director rewriting its script only moves it. Each word's sounding part is measured in the audio
 * against the scene's own pace (milliseconds a letter); a word held past CAP times that is played faster (atempo, its
 * pitch kept) down to CAP, and every later word moves earlier by what was taken out. Names in capitals and numbers are
 * left alone (their letters say nothing of their length).
 */
const CAP = 2.0;
function tighten(file, words, durationMs) {
  const R = 16000, F = 160; // 10 ms frames
  const pcm = execFileSync(path.join(__dirname, "..", "..", ".rt", "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"), ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", String(R), "-"], { maxBuffer: 1 << 30, windowsHide: true });
  const s = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const n = Math.floor(s.length / F);
  if (n < 50 || words.length < 8) return { words, duration_ms: durationMs };
  const rms = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    let a = 0;
    for (let j = k * F; j < (k + 1) * F; j++) a += s[j] * s[j];
    rms[k] = Math.sqrt(a / F);
  }
  const quiet = [...rms].sort((a, b) => a - b)[Math.floor(n * 0.9)] * 0.06;
  const measured = words.map((w) => {
    const a = Math.floor(w.start_ms / 10), b = Math.min(n, Math.ceil((w.start_ms + (w.duration_ms || 0)) / 10));
    let last = a - 1;
    for (let k = a; k < b; k++) if (rms[k] > quiet) last = k;
    const letters = String(w.text).replace(/[^\p{L}]/gu, "").length;
    const plain = letters >= 3 && !/\d/.test(w.text) && !/^\W*\p{Lu}{2,}\W*$/u.test(w.text);
    return { start: w.start_ms, end: (last + 1) * 10, letters, plain };
  });
  const pace = measured.filter((m) => m.plain && m.end > m.start).map((m) => (m.end - m.start) / m.letters).sort((a, b) => a - b);
  if (pace.length < 8) return { words, duration_ms: durationMs };
  const usual = pace[Math.floor(pace.length / 2)];
  const fixes = [];
  measured.forEach((m, i) => {
    if (!m.plain || m.end <= m.start) return;
    const have = m.end - m.start, most = CAP * usual * m.letters;
    const tempo = Math.min(2, have / most);
    if (tempo > 1.08) fixes.push({ i, from: m.start, to: m.end, tempo, saved: have - have / tempo });
  });
  if (!fixes.length) return { words, duration_ms: durationMs };
  const edges = [];
  let t = 0;
  for (const f of fixes) {
    if (f.from > t) edges.push({ from: t, to: f.from, tempo: 1 });
    edges.push({ from: f.from, to: f.to, tempo: f.tempo });
    t = f.to;
  }
  edges.push({ from: t, to: null, tempo: 1 });
  const parts = edges.map((g, k) => `[s${k}]atrim=start=${(g.from / 1000).toFixed(3)}${g.to != null ? `:end=${(g.to / 1000).toFixed(3)}` : ""},asetpts=PTS-STARTPTS${g.tempo > 1 ? `,atempo=${g.tempo.toFixed(3)}` : ""}[p${k}]`);
  const graph = `[0:a]asplit=${edges.length}${edges.map((_, k) => `[s${k}]`).join("")};${parts.join(";")};${edges.map((_, k) => `[p${k}]`).join("")}concat=n=${edges.length}:v=0:a=1[out]`;
  const out = `${file}.tight.mp3`;
  ffmpeg(["-i", file, "-filter_complex", graph, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "192k", out]);
  replaceFile(out, file);
  let shift = 0, f = 0;
  const moved = words.map((w, i) => {
    while (f < fixes.length && fixes[f].i < i) shift += fixes[f++].saved;
    const own = fixes[f] && fixes[f].i === i ? fixes[f].saved : 0;
    return { ...w, start_ms: Math.round(w.start_ms - shift), duration_ms: Math.max(1, Math.round((w.duration_ms || 0) - own)) };
  });
  const saved = fixes.reduce((a, x) => a + x.saved, 0);
  console.log(`tightened ${fixes.length} held word(s): ${fixes.map((x) => `${words[x.i].text} ×${x.tempo.toFixed(2)}`).join(", ")}`);
  return { words: moved, duration_ms: Math.round(durationMs - saved) };
}

app.whenReady().then(async () => {
  const at = process.argv.findIndex((a) => a.endsWith("speak.cjs"));
  const job = JSON.parse(fs.readFileSync(process.argv[at + 1], "utf8"));
  const speech = require(path.join(voice, "speech"));
  // the local voices speak sentence by sentence, a pause after each (1.0 s; 1.4 s before "But", "Now", "However"...),
  // names said right: narration-audio.js (22 Nov: given whole paragraphs, Kokoro ran the sentences together
  // with a 0.2 s gap, and the owner heard no flow, no breath, no place to stop)
  const narration = require(path.join(voice, "narration-audio"));
  const ms = (k) => Math.round(1000 * (job.pauses && typeof job.pauses[k] === "number" ? job.pauses[k] : PAUSES[k] / 1000));
  const pace = { sentence: ms("sentence"), turn: ms("turn"), paragraph: ms("paragraph") };
  const BREATH_MS = ms("paragraph");
  const said = fs.readFileSync(job.text, "utf8").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  // a paragraph of a few words is spoken with the one beside it, its paragraph's pause put back between them (30 Nov: given
  // "Your brain." alone, Kokoro stretched "brain" to nearly a second, at a strange pitch; the Director merged its script's
  // lines to get round it, and every chapter would have met it). `heldAfter`: in each paragraph spoken, the word counts
  // after which a paragraph of the script ended.
  const fewWords = (p) => p.split(/\s+/).filter(Boolean).length <= 3;
  const parts = [];
  const heldAfter = [];
  for (const p of said) {
    const last = parts.length - 1;
    // joined to the paragraph before when that one was short (it waits for words to go with), or when this is the last and short
    if (last >= 0 && (fewWords(parts[last]) || (p === said[said.length - 1] && fewWords(p))) && job.engine === "kokoro") {
      heldAfter[last].push(parts[last].split(/\s+/).filter(Boolean).length - 1);
      parts[last] = `${parts[last]} ${p}`;
    } else {
      parts.push(p);
      heldAfter.push([]);
    }
  }
  /** A paragraph said by Kokoro with the first sentence of the next one after it, then cut before that sentence (1 Dec).
   *  Said alone, the paragraph's last word is the end of everything and Kokoro drags it, at a falling, strange pitch
   *  ("Brain, through the aeons." held "aeons" to 0.92 s; with the next sentence after it, 0.70 s, the same fall). The
   *  cut is made just before the next sentence's first word, in the silence Kokoro leaves there. */
  async function spokenWithWhatFollows(text, next, file, localVoice) {
    const following = next ? (next.match(/^.*?[.!?]["'”’)\]]*(?=\s|$)/) || [next])[0] : "";
    if (!following) return speech.synthesiseNarration(text, file, job.engine, localVoice, () => {});
    const mine = text.split(/\s+/).filter(Boolean).length;
    const run = await speech.synthesiseNarration(`${text} ${following}`, `${file}.run.mp3`, job.engine, localVoice, () => {});
    const after = run.words[mine];
    if (run.words.length <= mine || !after) {
      fs.rmSync(`${file}.run.mp3`, { force: true });
      return speech.synthesiseNarration(text, file, job.engine, localVoice, () => {});
    }
    const lastWord = run.words[mine - 1];
    const cut = Math.max(lastWord.start_ms + 100, after.start_ms - 30);
    ffmpeg(["-i", `${file}.run.mp3`, "-t", (cut / 1000).toFixed(3), "-c:a", "libmp3lame", "-q:a", "2", file]);
    fs.rmSync(`${file}.run.mp3`, { force: true });
    const words = run.words.slice(0, mine);
    words[mine - 1] = { ...lastWord, duration_ms: Math.max(1, cut - lastWord.start_ms) };
    return { words, duration_ms: await speech.measureAudioDurationMs(file) };
  }

  const work = `${job.audio}.parts`;
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  try {
    const words = [];
    const files = [];
    let offset = 0;
    const local = !cloud[job.engine];
    // the local voices take their pace as "voice@+10%"
    const localVoice = `${job.voice}@${(((job.speed || 1) - 1) * 100).toFixed(0)}%`;
    for (const [i, text] of parts.entries()) {
      const file = path.join(work, `${String(i).padStart(3, "0")}.mp3`);
      let spoken;
      if (local && job.engine === "kokoro") {
        // Kokoro: the paragraph whole (its flow across sentences), the breath put in after
        const whole = await spokenWithWhatFollows(text, parts[i + 1], file, localVoice);
        const paced = breathe(file, whole.words, pace, whole.duration_ms ?? (await speech.measureAudioDurationMs(file)), new Set(heldAfter[i]))
        spoken = { words: paced.words, duration_ms: await speech.measureAudioDurationMs(file) };
      } else if (local) spoken = await narration.speak(text, file, job.engine, localVoice, {}, pace);
      else {
        let timed = await cloud[job.engine](job, text, file);
        const duration_ms = await speech.measureAudioDurationMs(file);
        if (!timed) {
          await speech.fetchModels("aligner", () => {});
          // the words are found in the voice's own language (it was English for every voice)
          timed = await require(path.join(voice, "aligner")).align(text, file, job.language || "en", duration_ms);
        }
        spoken = { duration_ms, words: timed };
      }
      // a breath between paragraphs, as a teacher takes when the thought turns (21 Nov: joined end to end, five
      // minutes of speech had no pause longer than 0.7 s, and the voice sounded like a machine reading)
      if (i > 0) offset += BREATH_MS;
      for (const w of spoken.words) words.push({ ...w, start_ms: w.start_ms + offset });
      offset += spoken.duration_ms;
      files.push(file);
      console.log(`paragraph ${i + 1}/${parts.length}: ${(spoken.duration_ms / 1000).toFixed(1)} s`);
    }
    // the paragraphs, each followed (but the last) by its breath of silence, made one at the voice's own rate
    const inputs = [];
    const chain = [];
    files.forEach((f, i) => {
      if (i > 0) {
        inputs.push("-f", "lavfi", "-t", (BREATH_MS / 1000).toFixed(3), "-i", "anullsrc=r=24000:cl=mono");
        chain.push(`[${inputs.filter((x) => x === "-i").length - 1}:a]`);
      }
      inputs.push("-i", f);
      chain.push(`[${inputs.filter((x) => x === "-i").length - 1}:a]`);
    });
    // then made 48 kHz here, with a long, clean filter, and kept at a high bitrate: the video is mixed at 48 kHz, and
    // the renderer's own upsampling of a 24 kHz voice mirrored its top into a metallic shimmer over every word
    // (21 Nov: the owner found the audio "weird"; a false band at 12.5-13.5 kHz under all speech)
    const graph = chain.map((c, k) => `${c}aresample=24000,aformat=channel_layouts=mono[p${k}]`).join(";") + ";" + chain.map((_, k) => `[p${k}]`).join("") + `concat=n=${chain.length}:v=0:a=1,aresample=48000:filter_size=64:phase_shift=10:cutoff=0.98[out]`;
    ffmpeg([...inputs, "-filter_complex", graph, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "192k", job.audio]);
    // Kokoro's over-held words, tightened (see tighten)
    const done = job.engine === "kokoro" ? tighten(job.audio, words, offset) : { words, duration_ms: offset };
    fs.writeFileSync(job.words, JSON.stringify({ duration_ms: done.duration_ms, words: done.words }, null, 1));
    fs.rmSync(work, { recursive: true, force: true });
    console.log(`spoken: ${(offset / 1000).toFixed(1)} s, ${words.length} words`);
    app.exit(0);
  } catch (error) {
    // the reason on the FAILED line, in one line (the app shows that line); the stack after it, for the log
    console.error(`FAILED ${String(error.message || error).replace(/\s+/g, " ")}`);
    if (error.stack) console.error(error.stack);
    app.exit(1);
  }
});
app.on("window-all-closed", () => {});
