"use strict";
const fs = require("node:fs");
const path = require("node:path");
const tools = require("./tools");
const host = require("./voice-host");
const files = require("./model-files");
const kokoroText = require("./kokoro-text");

const SAMPLE_RATE_HZ = 24000;
const WORDS_PER_MINUTE_OF_NARRATION = 150;

class SpeechFailed extends Error {
  constructor(message, transient = null) { super(message); this.transient = transient; }
  get name() { return "SpeechFailed"; }
}

const KOKORO_VOICES = ["af_heart", "af_bella", "af_nicole", "af_sarah", "af_sky", "af_nova", "af_river", "af_kore", "af_aoede", "af_alloy", "af_jessica",
  "am_michael", "am_fenrir", "am_puck", "am_adam", "am_echo", "am_eric", "am_liam", "am_onyx",
  "bf_emma", "bf_isabella", "bf_alice", "bf_lily", "bm_george", "bm_fable", "bm_lewis", "bm_daniel",
  "hf_alpha", "hf_beta", "hm_omega", "hm_psi"];
const MODEL_FILES = {
  kokoro: [["kokoro", "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped", ["config.json", "tokenizer.json", "onnx/model.onnx", ...KOKORO_VOICES.map(v => `voices/${v}.bin`)]]],
  chatterbox: [["chatterbox", "ResembleAI/chatterbox-turbo-ONNX", ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json",
    ...["embed_tokens_fp16", "speech_encoder_fp16", "language_model_fp16", "conditional_decoder", "conditional_decoder_q4f16"].flatMap(n => [`onnx/${n}.onnx`, `onnx/${n}.onnx_data`])]],
    ["chatterbox", "onnx-community/chatterbox-ONNX", ["default_voice.wav"]]],
  parler: [["parler", "naklitechie/indic-parler-tts-ONNX", ["config.json", "generation_config.json", "special_tokens_map.json", "tokenizer.json", "tokenizer_config.json", "NOTICE.md",
    ...["text_encoder", "decoder_model", "decoder_with_past_model"].flatMap(n => [`${n}_q4f16.onnx`, `${n}_q4f16.onnx.data`])]],
    ["parler-t5", "google/flan-t5-large", ["tokenizer.json", "tokenizer_config.json", "special_tokens_map.json"]],
    ["dac", "onnx-community/dac_44khz-ONNX", ["config.json", "onnx/decoder_model.onnx"]]],
  aligner: [["whisper", "onnx-community/whisper-base_timestamped", ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json",
    "added_tokens.json", "special_tokens_map.json", "normalizer.json", "vocab.json", "merges.txt", "onnx/encoder_model.onnx", "onnx/decoder_model_merged.onnx"]],
    ["wav2vec2", "onnx-community/wav2vec2-base-960h-ONNX", ["config.json", "vocab.json", "preprocessor_config.json", "onnx/model.onnx"]]],
};
const isFetched = key => MODEL_FILES[key].every(([name, , list]) => files.isPresent(name, list));
async function fetchModels(key, progress) {
  for (const [name, repo, list] of MODEL_FILES[key]) await files.ensure(name, repo, list, progress);
}

const PROVIDERS = [
  { key: "silent", label: "Silent (no voice)", compute: "none", size: "",
    summary: "Writes silence of the estimated duration: a video with no narration, for checking timing and layout." },
  { key: "kokoro", label: "Kokoro (on this machine)", compute: "local", size: "about 330 MB", default_voice: "af_heart", voice_examples: KOKORO_VOICES,
    summary: "A natural voice (Kokoro-82M), run on this machine's GPU: fast, no network, no key. Its own word timings, exact." },
  { key: "chatterbox", label: "Chatterbox (on this machine)", compute: "local", size: "about 2 GB", default_voice: "default", voice_examples: ["default"],
    summary: "The most human of the voices (Resemble AI's Chatterbox Turbo, MIT), run on this machine's GPU; slower than Kokoro. Word timings heard back by the aligner." },
  { key: "parler", label: "Indic Parler-TTS (on this machine)", compute: "local", size: "about 1 GB", default_voice: "Thoma", voice_examples: ["Thoma", "Mary", "Rohit", "Divya", "Prakash", "Lalitha"],
    summary: "A voice described in words (AI4Bharat's Indic Parler-TTS, Apache-2.0): Indian English, Hindi, Telugu and more, on this machine's GPU. Word timings heard back by the aligner." },
];
const byKey = Object.fromEntries(PROVIDERS.map(p => [p.key, p]));
const needsModels = key => key !== "silent";
const needsAligner = key => key === "chatterbox" || key === "parler";

function unavailableReason(provider) {
  if (!needsModels(provider.key)) return "";
  if (!host.isAvailable()) return "runs in the app's window -- open the app";
  return "";
}

function describe(provider) {
  const reason = unavailableReason(provider);
  const fetched = needsModels(provider.key) ? isFetched(provider.key) && (!needsAligner(provider.key) || isFetched("aligner")) : true;
  return { key: provider.key, label: provider.label, compute: provider.compute, summary: provider.summary,
    install_command: fetched || !provider.size ? "" : `fetched by itself the first time it speaks (${provider.size})`,
    required_key_name: null, default_voice: provider.default_voice || "", voice_examples: provider.voice_examples || [],
    is_installed: true, is_available: !reason, unavailable_reason: reason, models_fetched: fetched };
}

function describeVoiceProviders() {
  const providers = PROVIDERS.map(describe);
  const ready = providers.filter(p => p.is_available).map(p => p.key);
  return { providers, available: ready, recommended: ready.find(k => k !== "silent") || "silent" };
}

function resolveProvider(key) {
  const found = byKey[key];
  if (!found) throw new SpeechFailed(`No voice provider "${key}". Choose one of: ${Object.keys(byKey).join(", ")}.`, false);
  return found;
}

const wordTimingsPath = audio => `${audio}.words.json`;
function saveWordTimings(audio, words) {
  if (words.length) fs.writeFileSync(wordTimingsPath(audio), JSON.stringify(words.map(w => ({ text: w.text, start_ms: w.start_ms, duration_ms: w.duration_ms }))));
}
function loadWordTimings(audio) {
  try {
    const raw = JSON.parse(fs.readFileSync(wordTimingsPath(audio), "utf8"));
    return Array.isArray(raw) ? raw.filter(e => e && typeof e === "object").map(e => ({ text: String(e.text || ""), start_ms: Number(e.start_ms) | 0, duration_ms: Number(e.duration_ms) | 0 })) : [];
  } catch { return []; }
}

async function measureAudioDurationMs(file) {
  const found = await tools.probe(file);
  if (!found.readable) throw new SpeechFailed(`Could not measure the duration of ${path.basename(file)}.`, false);
  return found.duration_ms;
}

const estimateDurationMs = text => Math.floor((Math.max(1, text.split(/\s+/).filter(Boolean).length) / WORDS_PER_MINUTE_OF_NARRATION) * 60000);

async function writeAudio(samples, rate, target, filters = []) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const codec = target.toLowerCase().endsWith(".mp3") ? ["-c:a", "libmp3lame", "-q:a", "2"] : ["-c:a", "pcm_s16le"];
  const input = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  await tools.runFfmpeg(["-f", "f32le", "-ar", String(rate), "-ac", "1", "-i", "pipe:0", ...(filters.length ? ["-af", filters.join(",")] : []),
    "-ar", String(SAMPLE_RATE_HZ), "-ac", "1", ...codec, target], "writing the narration", { input, timeout: 300000 });
}

const floats = buffer => new Float32Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
function joined(parts, gapSamples = 0) {
  const total = parts.reduce((sum, p) => sum + p.length, 0) + gapSamples * Math.max(0, parts.length - 1);
  const out = new Float32Array(total);
  let at = 0;
  parts.forEach((part, index) => { out.set(part, at); at += part.length + (index < parts.length - 1 ? gapSamples : 0); });
  return out;
}

function voiceAndRate(voice, fallback) {
  const [name, rate = "+0%"] = String(voice || fallback).split("@");
  return [name || fallback, (parseFloat(rate) || 0) / 100];
}

function pieces(text, most) {
  const found = [];
  let rest = text.trim();
  while (rest.length > most) {
    const window = rest.slice(0, most);
    const cut = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "), window.lastIndexOf(": "), window.lastIndexOf(" — "));
    const at = cut > most / 3 ? cut + 1 : window.lastIndexOf(" ") > 0 ? window.lastIndexOf(" ") : most;
    found.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) found.push(rest);
  return found;
}

async function speakKokoro(text, target, voice, progress) {
  await fetchModels("kokoro", progress);
  const [name, speed] = kokoroText.voiceAndSpeed(voice);
  if (!KOKORO_VOICES.includes(name)) throw new SpeechFailed(`Kokoro has no voice "${name}" here: choose one of ${KOKORO_VOICES.join(", ")}.`, false);
  const parts = [], words = [];
  let offsetMs = 0;
  for (const piece of await kokoroText.prepare(text, name)) {
    const answer = await host.run({ kind: "kokoro", ids: [0, ...piece.ids, 0], style: kokoroText.styleOf(name, piece.ids.length), speed });
    const audio = floats(answer.outputs.audio);
    const lengthMs = (audio.length / answer.rate) * 1000;
    words.push(...kokoroText.timings(piece, answer.durations, lengthMs, Math.round(offsetMs)));
    parts.push(audio);
    offsetMs += lengthMs;
  }
  await writeAudio(joined(parts), 24000, target);
  return words;
}

function chatterboxText(text) {
  let said = text.trim().replace(/\s+/g, " ");
  if (!said) return "";
  said = said[0].toUpperCase() + said.slice(1);
  for (const [from, to] of [["...", ", "], ["…", ", "], [":", ","], [" - ", ", "], [";", ", "], ["—", "-"], ["–", "-"], [" ,", ","], ["“", "\""], ["”", "\""], ["‘", "'"], ["’", "'"]]) said = said.split(from).join(to);
  if (!/[.!?\-,]$/.test(said)) said += ".";
  return said;
}

const TEACHING_TEMPO = { chatterbox: 0.85, parler: 1.0 };
const atempo = (rate, engine) => { const tempo = (1 + rate) * (TEACHING_TEMPO[engine] || 1); return Math.abs(tempo - 1) < 0.005 ? [] : [`atempo=${tempo.toFixed(3)}`]; };

let decoder = null;
async function chatterboxSound(answer) {
  const ort = require("onnxruntime-node");
  decoder = decoder || ort.InferenceSession.create(path.join(files.folderOf("chatterbox"), "onnx", "conditional_decoder.onnx"));
  const session = await decoder;
  const view = (buffer, Type) => new Type(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  const tokens = view(answer.outputs.tokens, BigInt64Array);
  const { waveform } = await session.run({
    speech_tokens: new ort.Tensor("int64", tokens, [1, tokens.length]),
    speaker_features: new ort.Tensor("float32", view(answer.outputs.features, Float32Array), answer.feature_dims),
    speaker_embeddings: new ort.Tensor("float32", view(answer.outputs.embeddings, Float32Array), [1, 192]),
  });
  return waveform.data;
}

async function speakChatterbox(text, target, voice, progress) {
  await fetchModels("chatterbox", progress);
  const [, rate] = voiceAndRate(voice, "default");
  const parts = [];
  for (const piece of pieces(chatterboxText(text), 280)) {
    const words = piece.split(/\s+/).length;
    const answer = await host.run({ kind: "chatterbox", text: piece, reference: "/m/chatterbox/default_voice.wav", exaggeration: 0.4,
      most_tokens: Math.min(1000, Math.ceil((words * 0.6 + 3) * 25)) });
    parts.push(await chatterboxSound(answer));
  }
  await writeAudio(joined(parts, 24000 * 0.15), 24000, target, atempo(rate, "chatterbox"));
}

const parlerDescription = name => `${name} speaks calmly and warmly at a moderate, slightly slow pace, with clear and expressive delivery. `
  + "The recording is of very high quality, very close up, with no background noise.";

async function speakParler(text, target, voice, progress) {
  await fetchModels("parler", progress);
  const [name, rate] = voiceAndRate(voice, "Thoma");
  const parts = [];
  for (const piece of pieces(text, 300)) {
    const words = piece.split(/\s+/).length;
    const answer = await host.run({ kind: "parler", text: piece, description: parlerDescription(name), temperature: 1.0,
      most_steps: Math.min(2600, Math.ceil((words * 0.6 + 3) * 86)) });
    parts.push(floats(answer.outputs.audio));
  }
  await writeAudio(joined(parts, 44100 * 0.15), 44100, target, atempo(rate, "parler"));
}

async function speakSilent(text, target) {
  await writeAudio(new Float32Array(Math.round((SAMPLE_RATE_HZ * estimateDurationMs(text)) / 1000)), SAMPLE_RATE_HZ, target);
}

const ENGINES = { silent: speakSilent, kokoro: speakKokoro, chatterbox: speakChatterbox, parler: speakParler };

const PARLER_LANGUAGES = { Rohit: "hi", Divya: "hi", Aman: "hi", Rani: "hi", Prakash: "te", Lalitha: "te", Kiran: "te" };
const languageOf = (provider, voice) => (provider === "parler" ? PARLER_LANGUAGES[voiceAndRate(voice, "Thoma")[0]] || "en" : "en");

async function synthesiseNarration(text, target, providerKey = "silent", voice = "", progress = () => {}) {
  const provider = resolveProvider(providerKey);
  const reason = unavailableReason(provider);
  if (reason) throw new SpeechFailed(`${provider.label} is not usable: ${reason}`, false);
  if (!String(text).trim()) throw new SpeechFailed("There is nothing to speak - the narration is empty.", false);
  const chosen = voice || provider.default_voice || "";
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let words;
  try {
    words = (await ENGINES[provider.key](text, target, chosen, progress)) || [];
    if (needsAligner(provider.key)) {
      await fetchModels("aligner", progress);
      words = await require("./aligner").align(text, target, languageOf(provider.key, chosen), await measureAudioDurationMs(target));
    }
  } catch (error) {
    if (error instanceof SpeechFailed) throw error;
    throw new SpeechFailed(`${provider.label} failed: ${error.message}`, /fetched|ECONN|ETIMEDOUT|fetch failed/i.test(error.message) ? true : null);
  }
  if (!fs.existsSync(target) || fs.statSync(target).size === 0) throw new SpeechFailed(`${provider.label} produced no audio file.`);
  saveWordTimings(target, words);
  return { audio_path: target, duration_ms: await measureAudioDurationMs(target), provider_key: provider.key, voice: chosen, words };
}

module.exports = { SpeechFailed, describeVoiceProviders, synthesiseNarration, measureAudioDurationMs, saveWordTimings,
  loadWordTimings, fetchModels };
