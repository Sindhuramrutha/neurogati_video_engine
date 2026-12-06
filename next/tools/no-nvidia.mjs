// Loaded into HyperFrames (by tools/hyperframes-gate.mjs): nothing in it may run nvidia-smi. Each time it opened Chrome
// it asked the NVIDIA card's memory that way, which woke the card; its driver then hung and Windows crashed (23 Nov).
// Without an answer it sizes itself from the RAM, as on any machine without an NVIDIA card.
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

const refused = (file) => /nvidia-smi/i.test(String(file));
const missing = (file) => Object.assign(new Error(`${file}: kept from running (tools/no-nvidia.mjs)`), { code: "ENOENT" });

for (const name of ["execFileSync", "execSync"]) {
  const was = cp[name];
  cp[name] = (file, ...rest) => {
    if (refused(file)) throw missing(file);
    return was(file, ...rest);
  };
}
{
  const was = cp.spawnSync;
  cp.spawnSync = (file, ...rest) =>
    refused(file) ? { pid: 0, status: null, signal: null, stdout: "", stderr: "", output: [], error: missing(file) } : was(file, ...rest);
}
for (const name of ["spawn", "execFile", "exec"]) {
  const was = cp[name];
  const now = (file, ...rest) => was(refused(file) ? "nvidia-smi-kept-from-running" : file, ...rest);
  cp[name] = Object.assign(now, was);
}
syncBuiltinESMExports();
