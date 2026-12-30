"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { app, protocol } = require("electron");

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
app.commandLine.appendSwitch("force_low_power_gpu");
app.commandLine.appendSwitch("disable-gpu-process-for-dx12-info-collection");
app.setPath("userData", path.join(process.env.TEMP || require("os").tmpdir(), `speak-${process.pid}`));

const ffmpeg = (args) => execFileSync(path.join(__dirname, "..", "..", ".rt", "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"), ["-y", "-loglevel", "error", ...args], { windowsHide: true });

const ffmpegFile = path.join(__dirname, "..", "..", ".rt", "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
const { levelsOf, quietPlace } = require(path.join(voice, "quiet"));

const PAUSES = { sentence: 400, turn: 700, paragraph: 900 };

function refusal(who, status, body) {
  let message = "";
  try {
    const j = JSON.parse(body);
    message = j.error?.message || j.detail?.message || j.detail || j.message || "";
  } catch {}
  const why = { 401: "the key was refused", 403: "the key may not use this", 429: "over its quota or rate limit (check the account's credits)" }[status];
  return `${who} said ${status}${why ? ` (${why})` : ""}: ${String(message || body).replace(/\s+/g, " ").trim().slice(0, 300)}`;
}

async function ask(url, init, who) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(180000) });
  const body = await r.text();
  if (!r.ok) throw new Error(refusal(who, r.status, body));
  return JSON.parse(body);
}

const pace = (speed) => (speed < 0.95 ? " Speak a little slower than usual." : speed > 1.05 ? " Speak a little faster than usual." : "");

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

const TURNS = new Set("but however now later then next so yet still instead meanwhile first second third finally today".split(" "));

function breathe(file, words, pace, durationMs, paragraphEnds = new Set()) {
  const cuts = [];
  const level = levelsOf(file, ffmpegFile);
  for (let i = 0; i + 1 < words.length; i++) {
    const held = paragraphEnds.has(i);
    if (!held && !/[.!?]["'”’)\]]*$/.test(words[i].text)) continue;
    const end = words[i].start_ms + (words[i].duration_ms || 0);
    const next = words[i + 1].start_ms;
    const gap = Math.max(0, next - end);
    const first = String(words[i + 1].text).toLowerCase().replace(/[^a-z]/g, "");
    const extra = Math.max(0, (held ? pace.paragraph : TURNS.has(first) ? pace.turn : pace.sentence) - gap);
    if (extra <= 20) continue;
    // found in the sound: by the words' times alone the cut fell inside the next word
    const at = quietPlace(level, words[i], words[i + 1]);
    if (at === undefined) console.error(`[voice] no quiet before "${words[i + 1].text}": no pause is put there`);
    else if (at > (cuts.length ? cuts[cuts.length - 1].at : 0) + 10) cuts.push({ at, extra, after: i });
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

const CAP = 2.0;
function tighten(file, words, durationMs) {
  const R = 16000, F = 160;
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
  const narration = require(path.join(voice, "narration-audio"));
  const ms = (k) => Math.round(1000 * (job.pauses && typeof job.pauses[k] === "number" ? job.pauses[k] : PAUSES[k] / 1000));
  const pace = { sentence: ms("sentence"), turn: ms("turn"), paragraph: ms("paragraph") };
  const BREATH_MS = ms("paragraph");
  const said = fs.readFileSync(job.text, "utf8").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const fewWords = (p) => p.split(/\s+/).filter(Boolean).length <= 3;
  const parts = [];
  const heldAfter = [];
  for (const p of said) {
    const last = parts.length - 1;
    if (last >= 0 && (fewWords(parts[last]) || (p === said[said.length - 1] && fewWords(p))) && job.engine === "kokoro") {
      heldAfter[last].push(parts[last].split(/\s+/).filter(Boolean).length - 1);
      parts[last] = `${parts[last]} ${p}`;
    } else {
      parts.push(p);
      heldAfter.push([]);
    }
  }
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
    const cut = quietPlace(levelsOf(`${file}.run.mp3`, ffmpegFile), lastWord, after) ?? Math.max(lastWord.start_ms + 100, after.start_ms - 30);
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
    const localVoice = `${job.voice}@${(((job.speed || 1) - 1) * 100).toFixed(0)}%`;
    for (const [i, text] of parts.entries()) {
      const file = path.join(work, `${String(i).padStart(3, "0")}.mp3`);
      let spoken;
      if (local && job.engine === "kokoro") {
        const whole = await spokenWithWhatFollows(text, parts[i + 1], file, localVoice);
        const paced = breathe(file, whole.words, pace, whole.duration_ms ?? (await speech.measureAudioDurationMs(file)), new Set(heldAfter[i]))
        spoken = { words: paced.words, duration_ms: await speech.measureAudioDurationMs(file) };
      } else if (local) spoken = await narration.speak(text, file, job.engine, localVoice, {}, pace);
      else {
        let timed = await cloud[job.engine](job, text, file);
        const duration_ms = await speech.measureAudioDurationMs(file);
        if (!timed) {
          await speech.fetchModels("aligner", () => {});
          timed = await require(path.join(voice, "aligner")).align(text, file, job.language || "en", duration_ms);
        }
        spoken = { duration_ms, words: timed };
      }
      if (i > 0) offset += BREATH_MS;
      for (const w of spoken.words) words.push({ ...w, start_ms: w.start_ms + offset });
      offset += spoken.duration_ms;
      files.push(file);
      console.log(`paragraph ${i + 1}/${parts.length}: ${(spoken.duration_ms / 1000).toFixed(1)} s`);
    }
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
    const graph = chain.map((c, k) => `${c}aresample=24000,aformat=channel_layouts=mono[p${k}]`).join(";") + ";" + chain.map((_, k) => `[p${k}]`).join("") + `concat=n=${chain.length}:v=0:a=1,aresample=48000:filter_size=64:phase_shift=10:cutoff=0.98[out]`;
    ffmpeg([...inputs, "-filter_complex", graph, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "192k", job.audio]);
    const done = job.engine === "kokoro" ? tighten(job.audio, words, offset) : { words, duration_ms: offset };
    fs.writeFileSync(job.words, JSON.stringify({ duration_ms: done.duration_ms, words: done.words }, null, 1));
    fs.rmSync(work, { recursive: true, force: true });
    console.log(`spoken: ${(offset / 1000).toFixed(1)} s, ${words.length} words`);
    app.exit(0);
  } catch (error) {
    console.error(`FAILED ${String(error.message || error).replace(/\s+/g, " ")}`);
    if (error.stack) console.error(error.stack);
    app.exit(1);
  }
});
app.on("window-all-closed", () => {});
