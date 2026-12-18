import * as ort from "onnxruntime-web/webgpu";
import { env, AutoTokenizer, AutoProcessor, ChatterboxModel, pipeline } from "@huggingface/transformers";

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "/m/";
env.useBrowserCache = false;
env.backends.onnx.wasm.wasmPaths = "/nm/onnxruntime-web/dist/";
ort.env.wasm.wasmPaths = "/nm/onnxruntime-web/dist/";

const cpuOnly = new URLSearchParams(location.search).has("cpu");
const hasGpu = !cpuOnly && Boolean(navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null));
const device = hasGpu ? "webgpu" : "wasm";
const providers = hasGpu ? ["webgpu", "wasm"] : ["wasm"];
const loaded = new Map();
const once = (key, make) => { if (!loaded.has(key)) loaded.set(key, make().catch(error => { loaded.delete(key); throw error; })); return loaded.get(key); };

async function post(id, name, array) {
  const answer = await fetch(`/out/${id}/${name}`, { method: "POST", body: array.buffer.slice(array.byteOffset, array.byteOffset + array.byteLength) });
  if (!answer.ok) throw new Error(`the result ${name} could not be handed back`);
}

const session = (file, external = [], options = {}) => ort.InferenceSession.create(`/m/${file}`, {
  executionProviders: providers, externalData: external.map(data => ({ path: data.split("/").pop(), data: `/m/${data}` })), ...options });

async function kokoro(job) {
  const model = await once("kokoro", () => session("kokoro/onnx/model.onnx"));
  const ids = new ort.Tensor("int64", BigInt64Array.from(job.ids.map(BigInt)), [1, job.ids.length]);
  const out = await model.run({ input_ids: ids, style: new ort.Tensor("float32", Float32Array.from(job.style), [1, job.style.length]),
    speed: new ort.Tensor("float32", Float32Array.from([job.speed]), [1]) });
  await post(job.id, "audio", out.waveform.data);
  return { rate: 24000, durations: Array.from(out.durations.data, Number) };
}


const SILENCE = 4299n;

async function chatterbox(job) {
  const [model, processor] = await once("chatterbox", async () => [
    await ChatterboxModel.from_pretrained("chatterbox", { device, dtype: { embed_tokens: "fp16", speech_encoder: "fp16", language_model: "fp16", conditional_decoder: "q4f16" } }),
    await AutoProcessor.from_pretrained("chatterbox"),
  ]);
  const reference = await once(`voice:${job.reference}`, () => readReference(job.reference));
  const { input_values: audio_values, ...inputs } = await processor(job.text, reference);
  const speaker = await once(`speaker:${job.reference}`, () => model.encode_speech(audio_values));
  const made = await Object.getPrototypeOf(ChatterboxModel.prototype).generate.call(model,
    { ...inputs, ...speaker, exaggeration: job.exaggeration, max_new_tokens: job.most_tokens, return_dict_in_generate: true });
  await made.past_key_values?.dispose?.();
  const said = made.sequences.tolist()[0].slice(inputs.input_ids.dims[1], -1);
  const tokens = [...speaker.audio_tokens.tolist()[0], ...said, SILENCE, SILENCE, SILENCE].map(BigInt);
  await post(job.id, "tokens", BigInt64Array.from(tokens));
  await post(job.id, "features", speaker.speaker_features.data);
  await post(job.id, "embeddings", speaker.speaker_embeddings.data);
  return { feature_dims: speaker.speaker_features.dims };
}

async function readReference(url) {
  const bytes = await (await fetch(url)).arrayBuffer();
  const context = new OfflineAudioContext(1, 1, 24000);
  const decoded = await context.decodeAudioData(bytes);
  const target = new OfflineAudioContext(1, Math.ceil(decoded.duration * 24000), 24000);
  const source = target.createBufferSource();
  source.buffer = decoded;
  source.connect(target.destination);
  source.start();
  return (await target.startRendering()).getChannelData(0);
}


const BOOKS = 9, BOS = 1025, PAD = 1024, VOCAB = 1088;

const parlerParts = () => once("parler", async () => ({
  tokenizer: await AutoTokenizer.from_pretrained("parler"),
  describer: await AutoTokenizer.from_pretrained("parler-t5"),
  encoder: await session("parler/text_encoder_q4f16.onnx", ["parler/text_encoder_q4f16.onnx.data"]),
  first: await session("parler/decoder_model_q4f16.onnx", ["parler/decoder_model_q4f16.onnx.data"], { preferredOutputLocation: hasGpu ? "gpu-buffer" : "cpu" }),
  next: await session("parler/decoder_with_past_model_q4f16.onnx", ["parler/decoder_with_past_model_q4f16.onnx.data"], { preferredOutputLocation: hasGpu ? "gpu-buffer" : "cpu" }),
  dac: await session("dac/onnx/decoder_model.onnx"),
}));

const ids = list => new ort.Tensor("int64", BigInt64Array.from(list.map(BigInt)), [1, list.length]);
const ones = length => new ort.Tensor("int64", new BigInt64Array(length).fill(1n), [1, length]);

const TOP_K = 50;

function sample(logits, row, temperature) {
  const base = row * VOCAB;
  const order = Array.from({ length: PAD + 1 }, (_, i) => i).sort((x, y) => logits[base + y] - logits[base + x]).slice(0, TOP_K);
  const top = logits[base + order[0]];
  const weights = order.map(i => Math.exp((logits[base + i] - top) / temperature));
  let pick = Math.random() * weights.reduce((x, y) => x + y, 0);
  for (let k = 0; k < order.length; k++) { pick -= weights[k]; if (pick <= 0) return order[k]; }
  return order[0];
}

async function parler(job) {
  const p = await parlerParts();
  const description = p.describer(job.description).input_ids.tolist()[0].map(Number);
  const prompt = p.tokenizer(job.text).input_ids.tolist()[0].map(Number);
  const { last_hidden_state: hidden } = await p.encoder.run({ input_ids: ids(description), attention_mask: ones(description.length) });
  const steps = job.most_steps;
  const codes = Array.from({ length: BOOKS }, () => []);
  const ended = new Array(BOOKS).fill(false);
  const forced = (book, t) => (t <= book ? BOS : t > book + steps - BOOKS ? PAD : -1);
  let column = new Array(BOOKS).fill(BOS);
  for (let book = 0; book < BOOKS; book++) codes[book].push(BOS);
  let out = await p.first.run({ codec_input_ids: new ort.Tensor("int64", BigInt64Array.from(column.map(BigInt)), [1, BOOKS, 1]),
    prompt_input_ids: ids(prompt), prompt_attention_mask: ones(prompt.length), encoder_hidden_states: hidden, encoder_attention_mask: ones(description.length) });
  let past = prompt.length + 1;
  const encoderCache = Object.fromEntries(Object.entries(out).filter(([name]) => name.includes(".encoder.")).map(([name, value]) => [name.replace("present.", "past_key_values."), value]));
  const sameBuffer = (a, b) => a === b || (a.location === "gpu-buffer" && b.location === "gpu-buffer" && a.gpuBuffer === b.gpuBuffer);
  for (let t = 1; t < steps; t++) {
    const logits = await out.logits.getData(true), width = out.logits.dims[1];
    column = [];
    for (let book = 0; book < BOOKS; book++) {
      const row = book * width + (width - 1);
      let code = ended[book] ? PAD : sample(logits, row, job.temperature);
      const must = forced(book, t);
      if (must !== -1) code = must;
      if (code === PAD && t > book) ended[book] = true;
      column.push(code);
      codes[book].push(code);
    }
    if (ended.every(Boolean)) break;
    if (t === steps - 1) break;
    const feeds = { codec_input_ids: new ort.Tensor("int64", BigInt64Array.from(column.map(BigInt)), [1, BOOKS, 1]),
      attention_mask: ones(past + 1), encoder_attention_mask: ones(description.length), cache_position: new ort.Tensor("int64", BigInt64Array.from([BigInt(past)]), [1]) };
    for (const [name, value] of Object.entries(out)) if (name.startsWith("present.") && name.includes(".decoder.")) feeds[name.replace("present.", "past_key_values.")] = value;
    Object.assign(feeds, encoderCache);
    const previous = out;
    out = await p.next.run(feeds);
    for (const [name, value] of Object.entries(previous)) {
      if (name.includes(".encoder.")) { if (!Object.values(encoderCache).some(kept => sameBuffer(kept, value))) value.dispose?.(); }
      else value.dispose?.();
    }
    past += 1;
  }
  for (const [name, value] of Object.entries(out)) if (!name.includes(".encoder.") || !Object.values(encoderCache).some(kept => sameBuffer(kept, value))) value.dispose?.();
  for (const value of Object.values(encoderCache)) value.dispose?.();
  const length = Math.min(...codes.map((list, book) => list.length - book - 1));
  const kept = [];
  for (let t = 0; t < length; t++) {
    const frame = codes.map((list, book) => list[t + book + 1]);
    if (frame.every(code => code < PAD)) kept.push(frame);
  }
  if (!kept.length) throw new Error("Parler-TTS made no speech for this text");
  const audioCodes = new BigInt64Array(BOOKS * kept.length);
  for (let book = 0; book < BOOKS; book++) for (let t = 0; t < kept.length; t++) audioCodes[book * kept.length + t] = BigInt(kept[t][book]);
  const { audio_values: audio } = await p.dac.run({ audio_codes: new ort.Tensor("int64", audioCodes, [1, BOOKS, kept.length]) });
  await post(job.id, "audio", audio.data);
  return { rate: 44100 };
}

async function align(job) {
  const listen = await once("whisper", () => pipeline("automatic-speech-recognition", "whisper", { device, dtype: { encoder_model: "fp32", decoder_model_merged: "fp32" } }));
  const audio = new Float32Array(await (await fetch(`/job/${job.id}`)).arrayBuffer());
  const heard = await listen(audio, { return_timestamps: "word", language: job.language, task: "transcribe", chunk_length_s: 30 });
  return { words: (heard.chunks || []).map(chunk => ({ text: chunk.text.trim(), start: chunk.timestamp[0], end: chunk.timestamp[1] })) };
}

async function ctc(job) {
  const model = await once("wav2vec2", () => session("wav2vec2/onnx/model.onnx"));
  const audio = new Float32Array(await (await fetch(`/job/${job.id}`)).arrayBuffer());
  const { logits } = await model.run({ input_values: new ort.Tensor("float32", audio, [1, audio.length]) });
  await post(job.id, "logits", logits.data);
  return { frames: logits.dims[1], classes: logits.dims[2] };
}

const KINDS = { kokoro, chatterbox, parler, align, ctc };

window.__voice = {
  device,
  async run(job) {
    try { return { ok: true, ...(await KINDS[job.kind](job)) }; }
    catch (error) { return { ok: false, error: String(error && error.message || error) }; }
  },
  drop(key) { loaded.delete(key); },
};
window.__voiceReady = true;
