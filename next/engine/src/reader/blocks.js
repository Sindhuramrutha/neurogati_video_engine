"use strict";
const crypto = require("node:crypto");

const MOST_BLOCK = 20000;

const newId = () => crypto.randomBytes(6).toString("hex");

const block = (kind, text, headingPath, extra = {}) => ({
  id: newId(), kind, level: 0, text: String(text).trim().slice(0, MOST_BLOCK), heading_path: [...headingPath],
  asset_path: "", asset_origin: "source", slide_number: 0, transcribed: false, ...extra,
});

const renderTable = rows => {
  const cell = c => c.trim().replace(/\s*\n\s*/g, "<br>").replace(/\|/g, "\\|") || " ";
  const kept = rows.filter(row => row.some(c => c.trim()));
  if (!kept.length) return "";
  const width = Math.max(...kept.map(r => r.length));
  const line = row => `| ${Array.from({ length: width }, (_, i) => cell(row[i] ?? "")).join(" | ")} |`;
  return [line(kept[0]), `|${" --- |".repeat(width)}`, ...kept.slice(1).map(line)].join("\n");
};

module.exports = { block, renderTable };
