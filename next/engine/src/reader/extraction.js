// The engine's reader (src/source.ts uses it): structured content out of a document -- PPTX, DOCX, PDF, Markdown,
// text. Structural, not summarised: headings stay headings, tables stay tables, every block carries the heading path
// and slide it came from. No model is called -- this is parsing. Moved here from the old app (app/core/extraction,
// 20 Nov), without its slide-design capture and handwriting OCR, which the pipeline does not use.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ooxml = require("./ooxml");
const { block, renderTable } = require("./blocks");
const { readPptx } = require("./read-pptx");

const { child, children, descendant, descendants, attr, mathLatex, latexTrim, NS } = ooxml;

const MOST_BLOCKS = 5000;
const MOST_ASSET_BYTES = 512 * 1024 * 1024;

class SourceUnreadable extends Error {}

// --- where pictures are stored ------------------------------------------------------------

/** Content-addressed, so a logo on forty slides is stored once (AssetSink). */
class AssetSink {
  constructor(directory, relativeTo) {
    Object.assign(this, { directory, relativeTo, written: new Map(), bytesWritten: 0, skippedForSize: 0 });
  }
  store(blob, suffix) {
    const digest = crypto.createHash("sha256").update(blob).digest("hex").slice(0, 16);
    if (this.written.has(digest)) return this.written.get(digest);
    if (this.bytesWritten + blob.length > MOST_ASSET_BYTES) { this.skippedForSize += 1; return ""; }
    fs.mkdirSync(this.directory, { recursive: true });
    const destination = path.join(this.directory, `${digest}${suffix.toLowerCase()}`);
    if (!fs.existsSync(destination)) fs.writeFileSync(destination, blob);
    const stored = (this.relativeTo ? path.relative(this.relativeTo, destination) : destination).replace(/\\/g, "/");
    this.written.set(digest, stored);
    this.bytesWritten += blob.length;
    return stored;
  }
  pruneUnreferenced(referenced) {
    if (!fs.existsSync(this.directory)) return 0;
    const kept = new Set([...referenced].map(p => path.basename(p)));
    let removed = 0;
    for (const name of fs.readdirSync(this.directory)) {
      const file = path.join(this.directory, name);
      if (fs.statSync(file).isFile() && !kept.has(name)) { fs.rmSync(file); removed += 1; }
    }
    return removed;
  }
}

// --- Word documents -----------------------------------------------------------------------

/** Fonts that mean code (27 Nov: a tutorial's programs came out one paragraph a line, as prose). */
const MONO = /consolas|courier|mono|monospace|w+ mono|menlo|monaco|cascadia|source code|fira code|jetbrains|inconsolata|lucida console|hack\b/i;
const runIsCode = (r, codeStyle) => {
  const pr = child(r, "w", "rPr");
  const fonts = child(pr, "w", "rFonts");
  const face = fonts ? attr(fonts, "ascii", "w") || attr(fonts, "hAnsi", "w") || attr(fonts, "cs", "w") : "";
  const style = attr(child(pr, "w", "rStyle"), "val", "w");
  return MONO.test(face) || (style ? codeStyle(style) : false);
};

/** A Word paragraph's text: runs (in hyperlinks too), tabs, breaks; an equation as LaTeX between $ signs ($$ when it
 *  stands alone); a run in a code font between backticks. `seen` counts the characters in code and in other runs, so
 *  a paragraph wholly in code becomes part of a code block. */
function wordParagraphText(p, codeStyle = () => false, seen = { code: 0, other: 0 }) {
  let text = "";
  let inCode = false;
  const close = () => { if (inCode) { text += "`"; inCode = false; } };
  const walk = el => {
    for (const n of children(el)) {
      // an equation (Office Math), as LaTeX
      if (n.namespaceURI === NS.m && (n.localName === "oMath" || n.localName === "oMathPara")) {
        close();
        const tex = latexTrim(mathLatex(n));
        if (tex) { text += n.localName === "oMathPara" ? `\n$$${tex}$$\n` : ` $${tex}$ `; seen.other += 1; }
        continue;
      }
      if (n.namespaceURI !== NS.w) continue;
      if (n.localName === "r") {
        let piece = "";
        for (const c of children(n, "w")) {
          if (c.localName === "t") piece += c.textContent || "";
          else if (c.localName === "tab") piece += "\t";
          else if (c.localName === "br" || c.localName === "cr") piece += "\n";
        }
        if (!piece) continue;
        const code = runIsCode(n, codeStyle);
        if (piece.trim()) seen[code ? "code" : "other"] += piece.trim().length;
        if (code && !inCode && piece.trim()) { text += "`"; inCode = true; }
        else if (!code && inCode) close();
        text += piece;
      } else if (["hyperlink", "ins", "smartTag", "fldSimple", "customXml"].includes(n.localName)) walk(n);
      else if (n.localName === "sdt") walk(child(n, "w", "sdtContent"));
    }
  };
  walk(p);
  close();
  return text;
}
/** The same paragraph's text exactly as written (for a line of code: no backticks, spaces kept). */
const plainRuns = p => descendants(p, "w", "r").map(r => children(r, "w").map(c => c.localName === "t" ? c.textContent || "" : c.localName === "tab" ? "\t" : "").join("")).join("");

/** The body's paragraphs and tables in order, through content controls (w:sdt: a cover page, a template's fields)
 *  and custom XML, which held them out of sight (21 Nov). */
function bodyElements(el) {
  const out = [];
  for (const n of children(el, "w")) {
    if (n.localName === "sdt") out.push(...bodyElements(child(n, "w", "sdtContent")));
    else if (n.localName === "customXml") out.push(...bodyElements(n));
    else out.push(n);
  }
  return out;
}

/** The text of a paragraph's text boxes, once each (a box is written twice: for new Word and as a fallback). */
function textBoxTexts(p) {
  const seen = new Set();
  const out = [];
  for (const box of descendants(p, "w", "txbxContent")) {
    for (const q of descendants(box, "w", "p")) {
      const t = wordParagraphText(q).trim();
      if (t && !seen.has(t)) { seen.add(t); out.push(t); }
    }
  }
  return out;
}

async function readDocx(file, assets) {
  const pkg = await ooxml.Package.open(file);
  const main = "word/document.xml";
  const body = descendant(pkg.xml(main).documentElement, "w", "body");
  const styles = new Map();
  const styleDoc = pkg.has("word/styles.xml") ? pkg.xml("word/styles.xml") : null;
  for (const s of styleDoc ? descendants(styleDoc.documentElement, "w", "style") : []) {
    styles.set(attr(s, "styleId", "w"), attr(child(s, "w", "name"), "val", "w"));
  }
  const defaultParagraph = styleDoc ? descendants(styleDoc.documentElement, "w", "style")
    .find(s => attr(s, "type", "w") === "paragraph" && ["1", "true"].includes(attr(s, "default", "w"))) : null;
  const styleName = p => {
    const id = attr(child(child(p, "w", "pPr"), "w", "pStyle"), "val", "w");
    return (id ? styles.get(id) || id : defaultParagraph ? attr(child(defaultParagraph, "w", "name"), "val", "w") : "Normal") || "";
  };
  const rels = pkg.rels(main);
  const blocks = [];
  let headingPath = [];
  let figureNumber = 0;
  const pictures = (el, label) => {
    const done = new Set();
    for (const blip of descendants(el, "a", "blip")) {
      const id = attr(blip, "embed", "r") || attr(blip, "link", "r");
      const rel = id && rels.get(id);
      const blob = rel && !rel.external && pkg.blob(rel.target);
      if (!blob || done.has(rel.target)) continue;
      done.add(rel.target);
      figureNumber += 1;
      blocks.push(block("figure", label || `Figure ${figureNumber} from ${path.basename(file)}`, headingPath, {
        asset_path: assets ? assets.store(blob, path.posix.extname(rel.target) || ".png") : "" }));
    }
  };
  // styles that mean code: by name (Code, HTML Preformatted, Source...) or by a code font of their own
  const codeStyles = new Set();
  for (const s of styleDoc ? descendants(styleDoc.documentElement, "w", "style") : []) {
    const name = attr(child(s, "w", "name"), "val", "w") || "";
    const fonts = child(child(s, "w", "rPr"), "w", "rFonts");
    const face = fonts ? attr(fonts, "ascii", "w") || attr(fonts, "hAnsi", "w") || "" : "";
    if (/code|preformatted|verbatim|listing|source text/i.test(name) || MONO.test(face)) codeStyles.add(attr(s, "styleId", "w"));
  }
  const codeStyle = id => codeStyles.has(id);
  // a program: its lines, kept together until the prose comes back (blank lines inside it kept)
  let code = [];
  const flushCode = () => {
    while (code.length && !code[code.length - 1].trim()) code.pop();
    if (code.length) blocks.push(block("paragraph", "```\n" + code.join("\n") + "\n```", headingPath));
    code = [];
  };
  for (const el of bodyElements(body)) {
    if (el.localName === "p") {
      const seen = { code: 0, other: 0 };
      wordParagraphText(el, codeStyle, seen);
      const pStyle = attr(child(child(el, "w", "pPr"), "w", "pStyle"), "val", "w");
      const isCode = (seen.code > 0 && seen.other === 0) || (pStyle && codeStyle(pStyle) && seen.other + seen.code > 0);
      if (isCode) { code.push(plainRuns(el).replace(/\s+$/, "")); continue; }
      if (code.length && seen.code + seen.other === 0 && !descendant(el, "a", "blip")) { code.push(""); continue; }
    }
    flushCode();
    if (el.localName === "tbl") {
      const rows = children(el, "w", "tr").map(tr => children(tr, "w", "tc").flatMap(tc => {
        const span = parseInt(attr(child(child(tc, "w", "tcPr"), "w", "gridSpan"), "val", "w") || "1", 10);
        const text = bodyElements(tc).filter(n => n.localName === "p").map(wordParagraphText).join("\n");
        return Array(Math.max(1, span)).fill(text);
      }));
      const rendered = renderTable(rows);
      if (rendered) blocks.push(block("table", rendered, headingPath));
      pictures(el, ""); // pictures inside the table's cells
      continue;
    }
    if (el.localName !== "p") continue;
    let text = wordParagraphText(el, codeStyle).trim();
    // an equation standing alone in its paragraph is a displayed one
    if (/^\$[^$]+\$$/.test(text)) text = `$${text}$`;
    const style = styleName(el).toLowerCase();
    pictures(el, text);
    // text boxes anchored to this paragraph
    for (const t of textBoxTexts(el)) blocks.push(block("paragraph", t, headingPath));
    if (!text) continue;
    if (style.startsWith("heading")) {
      const digits = styleName(el).replace(/\D/g, "");
      const level = digits ? parseInt(digits, 10) : 1;
      headingPath = [...headingPath.slice(0, level - 1), text];
      blocks.push(block("heading", text, headingPath, { level }));
    } else {
      const numbered = Boolean(child(child(el, "w", "pPr"), "w", "numPr"));
      const listed = style.startsWith("list") || numbered;
      // in a list item an equation stays in its line (a displayed one sat apart from its bullet)
      if (listed) text = text.replace(/\s*\$\$([^$]+)\$\$\s*/g, (_, t) => ` $${t}$ `).trim();
      blocks.push(block(listed ? "list_item" : "paragraph", text, headingPath));
    }
  }
  flushCode();
  return blocks;
}

// --- PDFs and text ------------------------------------------------------------------------

/** A picture's pixels as a PNG file (no library: the format is a zlib stream of rows behind a small header). */
function png(width, height, rgba) {
  const zlib = require("node:zlib");
  const table = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = buf => { let c = -1; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (type, data) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, "ascii");
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(rows, y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** A pdf.js image (1-bit grey, RGB or RGBA) as RGBA bytes. */
function toRgba(img) {
  const { width, height, data, kind } = img;
  const out = new Uint8Array(width * height * 4);
  if (kind === 3) out.set(data.subarray(0, out.length));
  else if (kind === 2) for (let i = 0, j = 0; i < width * height; i++, j += 3) out.set([data[j], data[j + 1], data[j + 2], 255], i * 4);
  else {
    const row = (width + 7) >> 3;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const v = (data[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
      out.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return out;
}

/** A PDF: each page's text, and its pictures (27 Nov: a PDF gave text only). Scanned pages (a picture and no text) come
 *  in as their picture. */
async function readPdf(file, assets) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await fs.promises.readFile(file)), useSystemFonts: false }).promise;
  const blocks = [];
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const content = await page.getTextContent();
    let text = "";
    for (const item of content.items) text += (item.str || "") + (item.hasEOL ? "\n" : "");
    text = text.trim();
    const where = [`Page ${number}`];
    const pictures = [];
    if (assets) {
      try {
        const ops = await page.getOperatorList();
        const seen = new Set();
        for (let i = 0; i < ops.fnArray.length; i++) {
          if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
          const name = ops.argsArray[i][0];
          if (seen.has(name)) continue;
          seen.add(name);
          const img = await new Promise(resolve => {
            const pick = store => { try { return store.has(name) ? store.get(name) : null; } catch { return null; } };
            const found = pick(page.objs) || pick(page.commonObjs);
            if (found) resolve(found);
            else { const timer = setTimeout(() => resolve(null), 3000); page.objs.get(name, o => { clearTimeout(timer); resolve(o); }); }
          });
          // a logo, a bullet or a rule is not a picture worth keeping
          if (!img || !img.data || img.width < 96 || img.height < 96) continue;
          const stored = assets.store(png(img.width, img.height, toRgba(img)), ".png");
          if (stored) pictures.push(stored);
        }
      } catch {
        // a page whose pictures cannot be read keeps its text
      }
    }
    if (!text && !pictures.length) continue;
    blocks.push(block("heading", `Page ${number}`, where, { level: 2 }));
    for (const chunk of text.split("\n\n").map(c => c.trim())) if (chunk) blocks.push(block("paragraph", chunk, where));
    pictures.forEach((p, k) => blocks.push(block("figure", `Picture ${k + 1} on page ${number} of ${path.basename(file)}`, where, { asset_path: p })));
  }
  return blocks;
}

function readPlainText(file) {
  const blocks = [];
  let headingPath = [];
  for (const raw of fs.readFileSync(file, "utf8").split(/\r\n|\n|\r/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const level = line.length - line.replace(/^#+/, "").length;
      const title = line.replace(/^#+/, "").trim();
      headingPath = [...headingPath.slice(0, level - 1), title];
      blocks.push(block("heading", title, headingPath, { level }));
    } else if (line.startsWith("- ") || line.startsWith("* ")) {
      blocks.push(block("list_item", line.slice(2).trim(), headingPath));
    } else {
      blocks.push(block("paragraph", line, headingPath));
    }
  }
  return blocks;
}

// --- Markdown (25 Nov: the team writes in it) ----------------------------------------------

const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;

/** A Markdown picture's bytes and kind: inside the text (data:), beside the file (given with it), or on the web; null when
 *  it cannot be had. Never outside the file's own folder. */
async function pictureOf(href, file) {
  try {
    const data = /^data:image\/([\w+]+);base64,(.*)$/s.exec(href);
    if (data) return { blob: Buffer.from(data[2], "base64"), suffix: `.${data[1].replace("jpeg", "jpg").replace("svg+xml", "svg")}` };
    if (/^https?:\/\//i.test(href)) {
      const reply = await fetch(href, { signal: AbortSignal.timeout(20000), headers: { "user-agent": "Mozilla/5.0" } });
      const kind = /^image\/([\w+]+)/.exec(reply.headers.get("content-type") || "");
      if (!reply.ok || !kind) return null;
      return { blob: Buffer.from(await reply.arrayBuffer()), suffix: `.${kind[1].replace("jpeg", "jpg").replace("svg+xml", "svg")}` };
    }
    const base = path.dirname(file);
    const named = decodeURIComponent(href.split(/[?#]/)[0]);
    // its own place under the file's folder, or (files are given together, without their folders) by its name
    for (const tried of [path.resolve(base, named), path.join(base, path.basename(named.replace(/\\/g, "/"))), path.join(base, path.basename(named.replace(/\\/g, "/")).replace(/[^\w.\- ]/g, "_"))]) {
      if (tried.startsWith(path.resolve(base) + path.sep) && IMAGE.test(tried) && fs.existsSync(tried)) return { blob: fs.readFileSync(tried), suffix: path.extname(tried) };
    }
  } catch { /* not to be had */ }
  return null;
}

async function readMarkdown(file, assets) {
  const { Lexer } = await import("marked");
  const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")                                  // front matter
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, (_, p) => `![](${encodeURI(p.trim())})`)  // Obsidian's pictures ...
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1");      // ... and links
  const blocks = [];
  let headingPath = [];
  /** A run of text as it is said: links and emphasis gone, pictures collected. */
  const plain = (tokens, found) => (tokens || []).map(t => {
    if (t.type === "image") { found.push(t); return ""; }
    if (t.type === "br") return "\n";
    if (t.type === "html") { for (const m of t.raw.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) found.push({ href: m[1], text: /alt=["']([^"']*)/i.exec(m[0])?.[1] || "" }); return ""; }
    if (t.tokens && t.type !== "codespan") return plain(t.tokens, found);
    return (t.text ?? t.raw ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  }).join("");
  const figures = async found => {
    for (const f of found) {
      const got = assets && await pictureOf(f.href, file);
      if (got) blocks.push(block("figure", f.text || "", headingPath, { asset_path: assets.store(got.blob, got.suffix) }));
      else blocks.push(block("paragraph", `[a picture that was not given with the file: ${f.href.slice(0, 120)}${f.text ? ` (${f.text})` : ""}]`, headingPath));
    }
  };
  const put = async (kind, tokens, extra) => {
    const found = [];
    const said = plain(tokens, found).trim();
    if (said) blocks.push(block(kind, said, headingPath, extra));
    await figures(found);
    return said;
  };
  const walk = async tokens => {
    for (const t of tokens) {
      if (t.type === "heading") {
        const title = plain(t.tokens, []).trim();
        headingPath = [...headingPath.slice(0, t.depth - 1), title];
        await put("heading", t.tokens, { level: t.depth });
      } else if (t.type === "list") {
        let n = Number(t.start) || 1;
        for (const item of t.items) {
          const own = item.tokens.filter(x => x.type !== "list");
          const found = [];
          const said = own.map(x => plain(x.tokens || [x], found)).join(" ").trim();
          if (said) blocks.push(block("list_item", t.ordered ? `${n++}. ${said}` : said, headingPath));
          await figures(found);
          await walk(item.tokens.filter(x => x.type === "list"));
        }
      } else if (t.type === "table") {
        const found = [];
        const rows = [t.header, ...t.rows].map(r => r.map(c => plain(c.tokens, found)));
        const rendered = renderTable(rows);
        if (rendered) blocks.push(block("table", rendered, headingPath));
        await figures(found);
      } else if (t.type === "code") blocks.push(block("paragraph", "```\n" + t.text + "\n```", headingPath));
      else if (t.type === "blockquote") await walk(t.tokens);
      else if (t.type === "paragraph" || t.type === "text") await put("paragraph", t.tokens || [t]);
      else if (t.type === "html") {
        const found = [];
        plain([t], found);
        const said = t.raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (said) blocks.push(block("paragraph", said, headingPath));
        await figures(found);
      }
    }
  };
  await walk(new Lexer({ gfm: true }).lex(text));
  return blocks;
}

/** A picture given by itself. */
const readPicture = async (file, assets) => assets ? [block("figure", path.basename(file), [], { asset_path: assets.store(fs.readFileSync(file), path.extname(file)) })] : [];

/** Files of the old kind, and what to do about them. */
const OLD = { ".doc": "Word", ".ppt": "PowerPoint", ".rtf": "Word", ".odt": "Word", ".odp": "PowerPoint", ".key": "Keynote", ".pages": "Pages" };
const NEW = { Word: ".docx", PowerPoint: ".pptx", Keynote: ".pptx", Pages: ".docx" };

const READERS = { ".docx": ["read_docx", readDocx], ".pptx": ["read_pptx", readPptx], ".pdf": ["read_pdf", readPdf],
  ".md": ["read_markdown", readMarkdown], ".markdown": ["read_markdown", readMarkdown], ".txt": ["read_plain_text", readPlainText],
  ".png": ["read_picture", readPicture], ".jpg": ["read_picture", readPicture], ".jpeg": ["read_picture", readPicture], ".webp": ["read_picture", readPicture], ".gif": ["read_picture", readPicture], ".svg": ["read_picture", readPicture] };

/** One document, extracted with the options set (extract_document). */
async function extractDocument(file, assets, { keepTables = true, keepFigures = true } = {}) {
  const suffix = path.extname(file).toLowerCase();
  const reader = READERS[suffix];
  const name = path.basename(file);
  if (OLD[suffix]) throw new SourceUnreadable(`${name}: save it from ${OLD[suffix]} as ${NEW[OLD[suffix]]} first, and give that.`);
  if (!reader) {
    throw new SourceUnreadable(`${name}: no reader for ${suffix}. Supported: ${Object.keys(READERS).sort().join(", ")}.`);
  }
  let blocks;
  try {
    const head = Buffer.alloc(8);
    const opened = fs.openSync(file, "r");
    fs.readSync(opened, head, 0, 8, 0);
    fs.closeSync(opened);
    // a Word or PowerPoint file locked with a password is wrapped in the old container
    if ((suffix === ".docx" || suffix === ".pptx") && head.toString("hex").startsWith("d0cf11e0")) {
      throw new SourceUnreadable(`${name}: it is locked with a password, or is an old file with a new name. Save an unlocked copy as ${suffix} and give that.`);
    }
    const takesAssets = suffix !== ".txt";
    blocks = takesAssets ? await reader[1](file, keepFigures ? assets : null) : await reader[1](file);
  } catch (error) {
    if (error instanceof SourceUnreadable) throw error;
    throw new SourceUnreadable(`${name}: ${error.name}: ${error.message}`);
  }
  if (!keepFigures) blocks = blocks.filter(b => b.kind !== "figure");
  if (!keepTables) {
    blocks = blocks.map(b => (b.kind === "table" ? { ...b, kind: "paragraph",
      text: b.text.split("\n").filter(r => !/^\|( --- \|)+$/.test(r)).join(" | ").replace(/<br>/g, " ").replace(/\\\|/g, "/")
        .split("|").map(c => c.trim()).filter(Boolean).join(" ") } : b));
  }
  blocks = blocks.slice(0, MOST_BLOCKS);
  return { file_name: name, blocks, extraction_note: `${blocks.length} block(s) read by ${reader[0]}`,
    source_bytes: fs.statSync(file).size };
}

module.exports = { AssetSink, SourceUnreadable, extractDocument, readPlainText, IMAGE };
