// Where the voice finds the project's own things.
"use strict";
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const RT = path.join(ROOT, ".rt");
module.exports = { ROOT, RT, FFMPEG: path.join(RT, "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg") };
