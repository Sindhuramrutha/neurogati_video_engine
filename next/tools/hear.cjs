// Hears spoken audio back (wav2vec2, the aligner's listener) and prints the words heard, for checking what a voice
// really said. Run in Electron: electron next/tools/hear.cjs <audio file> [more files]
const path = require("path");
const { app, protocol } = require("electron");
const voice = path.join(__dirname, "..", "voice");
protocol.registerSchemesAsPrivileged(require(path.join(voice, "voice-host")).SCHEMES);
app.commandLine.appendSwitch("force_low_power_gpu");
app.commandLine.appendSwitch("disable-gpu-process-for-dx12-info-collection");
app.setPath("userData", path.join(process.env.TEMP || require("os").tmpdir(), `hear-${process.pid}`));

app.whenReady().then(async () => {
  const tools = require(path.join(voice, "tools"));
  const { heardEnglish } = require(path.join(voice, "aligner"));
  const at = process.argv.findIndex((a) => a.endsWith("hear.cjs"));
  for (const file of process.argv.slice(at + 1)) {
    const { stdout } = await tools.runFfmpeg(["-i", file, "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"], "reading audio to hear it", { binary: true, timeout: 120000 });
    const samples = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
    const heard = await heardEnglish(samples);
    console.log(JSON.stringify({ file, heard: heard.map((w) => [w.text, +w.start.toFixed(2), +w.end.toFixed(2)]) }));
  }
  app.exit(0);
});
