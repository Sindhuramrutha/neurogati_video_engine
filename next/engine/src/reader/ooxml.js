// A deck and a Word document read from their own XML: the parts, their relationships, and
// the few behaviours of the PowerPoint and Word object models the extraction's rules were written
// against -- the slide order, a title placeholder, a
// placeholder's position inherited from its layout, a run's size, weight and alignment,
// a paragraph's text with its fields and breaks, a picture through its relationship.
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const { DOMParser } = require("@xmldom/xmldom");

const NS = {
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  p: "http://schemas.openxmlformats.org/presentationml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  rel: "http://schemas.openxmlformats.org/package/2006/relationships",
  c: "http://schemas.openxmlformats.org/drawingml/2006/chart",
  dgm: "http://schemas.openxmlformats.org/drawingml/2006/diagram",
  mc: "http://schemas.openxmlformats.org/markup-compatibility/2006",
  m: "http://schemas.openxmlformats.org/officeDocument/2006/math",
};

// --- the elements -------------------------------------------------------------------------

const children = (el, ns, name) => {
  const out = [];
  for (let n = el && el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (!ns || n.namespaceURI === NS[ns]) && (!name || n.localName === name)) out.push(n);
  }
  return out;
};
const child = (el, ns, name) => children(el, ns, name)[0] || null;
const descendants = (el, ns, name) => (el ? Array.from(el.getElementsByTagNameNS(NS[ns], name)) : []);
const descendant = (el, ns, name) => descendants(el, ns, name)[0] || null;
const attr = (el, name, ns) => (el ? (ns ? el.getAttributeNS(NS[ns], name) : el.getAttribute(name)) || "" : "");

// --- the package --------------------------------------------------------------------------

class Package {
  static async open(file) {
    const JSZip = require("jszip");
    const pkg = new Package();
    pkg.zip = await JSZip.loadAsync(await fs.promises.readFile(file));
    pkg.xmlCache = new Map();
    pkg.relsCache = new Map();
    pkg.blobs = new Map();
    // Every part's text and bytes, read once: the readers below are synchronous.
    for (const [name, entry] of Object.entries(pkg.zip.files)) {
      if (entry.dir) continue;
      pkg.blobs.set(name, await entry.async("nodebuffer"));
    }
    return pkg;
  }

  has(part) { return this.blobs.has(part); }
  blob(part) { return this.blobs.get(part) || null; }

  xml(part) {
    if (!this.xmlCache.has(part)) {
      const bytes = this.blob(part);
      this.xmlCache.set(part, bytes ? new DOMParser().parseFromString(bytes.toString("utf8"), "text/xml") : null);
    }
    return this.xmlCache.get(part);
  }

  /** A part's relationships: id -> { type, target (a part name), external }. */
  rels(part) {
    if (!this.relsCache.has(part)) {
      const found = new Map();
      const relsPart = path.posix.join(path.posix.dirname(part), "_rels", `${path.posix.basename(part)}.rels`);
      const doc = this.xml(relsPart);
      for (const r of doc ? descendants(doc.documentElement, "rel", "Relationship") : []) {
        const external = attr(r, "TargetMode") === "External";
        const target = attr(r, "Target");
        found.set(attr(r, "Id"), { type: attr(r, "Type"), external,
          target: external ? target : (target.startsWith("/") ? target.slice(1)
            : path.posix.normalize(path.posix.join(path.posix.dirname(part), target))) });
      }
      this.relsCache.set(part, found);
    }
    return this.relsCache.get(part);
  }

  /** The first part `part` relates to with a type ending in `kind` ("/slideLayout"). */
  related(part, kind) {
    for (const r of this.rels(part).values()) if (!r.external && r.type.endsWith(kind)) return r.target;
    return null;
  }
}

// --- text ---------------------------------------------------------------------------------

/** A drawing paragraph's text: runs and fields, a break as "\v", and its equations as linear text. */
function paragraphText(p) {
  let text = "";
  for (const n of children(p)) {
    if (n.namespaceURI === NS.a && (n.localName === "r" || n.localName === "fld")) text += textOf(child(n, "a", "t"));
    else if (n.namespaceURI === NS.a && n.localName === "br") text += "\v";
    // an equation (a14:m holding Office Math), or the compatibility wrapper PowerPoint puts around one
    else if (n.localName === "m" || n.namespaceURI === NS.m) text += ` $${latexTrim(mathLatex(n))}$ `;
    else if (n.localName === "AlternateContent") {
      const choice = children(n, "mc", "Choice")[0];
      if (choice) text += paragraphText(choice);
    }
  }
  return text.replace(/ {2,}/g, " ");
}

// --- equations ----------------------------------------------------------------------------

/** Office Math as LaTeX (27 Nov): the equation keeps its form, for the Director and on the Files page (KaTeX), where the
 *  linear text lost it ("τdV/dt=−(V−E_L)+RI E_ion=RT/zFln([out])/([in])"). Unicode letters and symbols stay as they
 *  are (KaTeX reads them); the few it does not, and LaTeX's own special characters, are written out. */
const LATEX_SYMBOLS = { "−": "-", "×": "\\times ", "·": "\\cdot ", "⋅": "\\cdot ", "∞": "\\infty ", "≤": "\\le ", "≥": "\\ge ",
  "≈": "\\approx ", "≠": "\\ne ", "±": "\\pm ", "∓": "\\mp ", "→": "\\to ", "←": "\\leftarrow ", "⇒": "\\Rightarrow ",
  "⇔": "\\Leftrightarrow ", "⤳": "\\rightsquigarrow ", "↦": "\\mapsto ", "≡": "\\equiv ", "≪": "\\ll ", "≫": "\\gg ", "∝": "\\propto ", "∂": "\\partial ", "∇": "\\nabla ", "∈": "\\in ", "∑": "\\sum ", "∏": "\\prod ",
  "∫": "\\int ", "∮": "\\oint ", "√": "\\surd ", "…": "\\ldots ", "⋯": "\\cdots ", "°": "^{\\circ}", "′": "'", "″": "''",
  "#": "\\#", "$": "\\$", "%": "\\%", "&": "\\&", "{": "\\{", "}": "\\}", "\\": "\\backslash ", "~": "\\sim ", "^": "\\hat{}", "_": "\\_" };
const NARY = { "∑": "\\sum", "∏": "\\prod", "∐": "\\coprod", "∫": "\\int", "∬": "\\iint", "∭": "\\iiint", "∮": "\\oint", "⋃": "\\bigcup", "⋂": "\\bigcap" };
const ACCENTS = { "̂": "\\hat", "̃": "\\tilde", "̄": "\\bar", "̅": "\\overline", "̇": "\\dot", "̈": "\\ddot", "⃗": "\\vec", "̆": "\\breve", "́": "\\acute", "̀": "\\grave" };
const FUNCTIONS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "arcsin", "arccos", "arctan", "ln", "log", "lg", "exp", "lim", "max", "min", "sup", "inf", "det", "deg", "dim", "gcd", "arg", "Pr"]);
const DELIMS = { "(": "(", ")": ")", "[": "[", "]": "]", "{": "\\{", "}": "\\}", "|": "|", "‖": "\\|", "⟨": "\\langle", "⟩": "\\rangle", "〈": "\\langle", "〉": "\\rangle", "⌊": "\\lfloor", "⌋": "\\rfloor", "⌈": "\\lceil", "⌉": "\\rceil", "": "." };
/** An equation's text: symbols written out; a wide gap (two spaces, an em space: two equations on one line) as \quad,
 *  a single space kept as "\ ". */
/** A mark typed after its letter (z‾ for a conjugate, x̂, v⃗): the letter under its accent. */
const COMBINING = { "‾": "\\overline", "̅": "\\overline", "̄": "\\bar", "̂": "\\hat", "̃": "\\tilde", "̇": "\\dot", "̈": "\\ddot", "⃗": "\\vec" };
const latexText = s => s.split(/((?:[\s -​　]){2,}|[ -​　])/).map((piece, i) => {
  if (i % 2) return "\\quad ";
  const chars = [...piece];
  let out = "";
  for (let k = 0; k < chars.length; k++) {
    const c = chars[k], mapped = c === " " ? "\\ " : LATEX_SYMBOLS[c] ?? c;
    if (COMBINING[chars[k + 1]] && c !== " ") { out += `${COMBINING[chars[k + 1]]}{${mapped.trim()}}`; k++; }
    else if (COMBINING[c]) out += `${COMBINING[c]}{}`;
    else out += mapped;
  }
  return out;
}).join("");
/** A finished equation, without the spaces and "\ " at its ends (a "\" before the closing $ would hide it). */
const latexTrim = s => s.replace(/^(?:\\ |\\quad |\s)+|(?:\\ |\\quad |\s)+$/g, "");
function mathLatex(el) {
  if (!el) return "";
  const part = name => mathLatex(child(el, "m", name));
  const pr = name => child(el, "m", name);
  const val = (prop, name) => { const c = child(pr(prop), "m", name); return c ? attr(c, "val", "m") : null; };
  switch (el.namespaceURI === NS.m ? el.localName : "") {
    case "r": {
      const t = children(el, "m", "t").map(n => n.textContent || "").join("");
      const rp = pr("rPr");
      if (rp && child(rp, "m", "nor")) return `\\text{${t.replace(/[{}\\]/g, "")}}`;
      if (FUNCTIONS.has(t.trim())) return `\\${t.trim()} `;
      const plain = rp && attr(child(rp, "m", "sty"), "val", "m") === "p";
      const body = latexText(t);
      return plain && /^[A-Za-z]{2,}$/.test(t) ? `\\mathrm{${t}}` : body;
    }
    case "t": return latexText(el.textContent || "");
    case "f": {
      const type = val("fPr", "type");
      if (type === "lin") return `${part("num")}/${part("den")}`;
      if (type === "noBar") return `\\genfrac{}{}{0pt}{}{${part("num")}}{${part("den")}}`;
      return `\\frac{${part("num")}}{${part("den")}}`;
    }
    case "sSup": return `{${part("e")}}^{${part("sup")}}`;
    case "sSub": return `{${part("e")}}_{${part("sub")}}`;
    case "sSubSup": return `{${part("e")}}_{${part("sub")}}^{${part("sup")}}`;
    case "sPre": return `{}_{${part("sub")}}^{${part("sup")}}{${part("e")}}`;
    case "rad": {
      const hide = ["1", "on", "true"].includes(val("radPr", "degHide") ?? "");
      const deg = hide ? "" : part("deg");
      return deg ? `\\sqrt[${deg}]{${part("e")}}` : `\\sqrt{${part("e")}}`;
    }
    case "nary": {
      const chr = val("naryPr", "chr") ?? "∫";
      const sub = ["1", "on", "true"].includes(val("naryPr", "subHide") ?? "") ? "" : part("sub");
      const sup = ["1", "on", "true"].includes(val("naryPr", "supHide") ?? "") ? "" : part("sup");
      return `${NARY[chr] ?? latexText(chr)}${sub ? `_{${sub}}` : ""}${sup ? `^{${sup}}` : ""} ${part("e")}`;
    }
    case "d": {
      const begin = val("dPr", "begChr") ?? "(", end = val("dPr", "endChr") ?? ")", sep = val("dPr", "sepChr") ?? "|";
      const inner = children(el, "m", "e").map(mathLatex).join(sep === "|" ? " \\mid " : latexText(sep));
      return `\\left${DELIMS[begin] ?? latexText(begin)} ${inner} \\right${DELIMS[end] ?? latexText(end)}`;
    }
    case "func": {
      const name = part("fName").trim();
      const known = name.replace(/\\(mathrm\{)?|\}$/g, "").replace(/^mathrm\{/, "");
      const fn = /^\\[A-Za-z]+ ?$/.test(name) ? name.trim() : FUNCTIONS.has(known) ? `\\${known}` : `\\operatorname{${name}}`;
      return `${fn}{${part("e")}}`;
    }
    case "limLow": return `${part("e")}_{${part("lim")}}`;
    case "limUpp": return `${part("e")}^{${part("lim")}}`;
    case "m": return `\\begin{matrix}${children(el, "m", "mr").map(r => children(r, "m", "e").map(mathLatex).join(" & ")).join(" \\\\ ")}\\end{matrix}`;
    case "eqArr": return `\\begin{aligned}${children(el, "m", "e").map(e => mathLatex(e).replace("=", "&=")).join(" \\\\ ")}\\end{aligned}`;
    // an accent the list does not know is drawn as itself over the letter, never as another accent (a bar is a mean,
    // a hat an estimate)
    case "acc": { const chr = val("accPr", "chr") ?? "̂"; return ACCENTS[chr] ? `${ACCENTS[chr]}{${part("e")}}` : `\\overset{${latexText(chr.replace(/[̀-ͯ⃐-⃿]/g, m => ({ "̀": "`", "́": "´", "̆": "˘", "̌": "ˇ" })[m] ?? "^"))}}{${part("e")}}`; }
    case "bar": return `${val("barPr", "pos") === "top" ? "\\overline" : "\\underline"}{${part("e")}}`;
    case "borderBox": return `\\boxed{${part("e")}}`;
    case "groupChr": {
      const top = val("groupChrPr", "pos") === "top";
      return `${top ? "\\overbrace" : "\\underbrace"}{${part("e")}}`;
    }
    case "oMathPara": return children(el, "m", "oMath").map(mathLatex).join(" \\\\ ");
    default:
      // a container (oMath, e, num, den, sub, sup, box, phant...): its parts in order; properties (…Pr) carry no text
      return children(el).filter(n => !/Pr$/.test(n.localName)).map(mathLatex).join("");
  }
}

/** One part of an equation, bracketed when it is more than a single symbol or number. */
const wrapped = s => (/^[\p{L}\p{N}.]+$/u.test(s) || /^\(.*\)$/.test(s) ? s : `(${s})`);

/** Office Math (OMML, in PowerPoint and Word) as one line of text: a fraction as (a)/(b), a power as x^2, an index
 *  as x_i, a root as √(x), a sum as ∑_(i=1)^n ... (21 Nov: equations were dropped from the lesson). */
function mathText(el) {
  if (!el) return "";
  const part = name => mathText(child(el, "m", name));
  const chr = (pr, fallback) => attr(child(child(el, "m", pr), "m", "chr"), "val", "m") || fallback;
  switch (el.namespaceURI === NS.m ? el.localName : "") {
    case "t": return el.textContent || "";
    case "f": return `${wrapped(part("num"))}/${wrapped(part("den"))}`;
    case "sSup": return `${part("e")}^${wrapped(part("sup"))}`;
    case "sSub": return `${part("e")}_${wrapped(part("sub"))}`;
    case "sSubSup": return `${part("e")}_${wrapped(part("sub"))}^${wrapped(part("sup"))}`;
    case "sPre": return `_${wrapped(part("sub"))}^${wrapped(part("sup"))}${part("e")}`;
    case "rad": { const deg = part("deg"); return `${deg ? `${deg}` : ""}√${wrapped(part("e"))}`; }
    case "nary": {
      const sub = part("sub"), sup = part("sup");
      return `${chr("naryPr", "∫")}${sub ? `_${wrapped(sub)}` : ""}${sup ? `^${wrapped(sup)}` : ""} ${part("e")}`;
    }
    case "d": {
      const pr = child(el, "m", "dPr");
      const val = name => { const c = child(pr, "m", name); return c ? attr(c, "val", "m") : null; };
      const begin = val("begChr") ?? "(", end = val("endChr") ?? ")", sep = val("sepChr") ?? ",";
      return `${begin}${children(el, "m", "e").map(mathText).join(sep)}${end}`;
    }
    case "func": return `${part("fName")} ${wrapped(part("e"))}`;
    case "limLow": return `${part("e")}_${wrapped(part("lim"))}`;
    case "limUpp": return `${part("e")}^${wrapped(part("lim"))}`;
    case "m": return `[${children(el, "m", "mr").map(r => children(r, "m", "e").map(mathText).join(", ")).join("; ")}]`;
    case "eqArr": return children(el, "m", "e").map(mathText).join("; ");
    case "acc": return `${part("e")}${chr("accPr", "̂")}`;
    default:
      // a container (oMath, oMathPara, e, num, den, sub, sup, r, box, bar, groupChr...): its parts in order;
      // property elements (…Pr) carry no text
      return children(el)
        .filter(n => !/Pr$/.test(n.localName))
        .map(mathText)
        .join("");
  }
}
const textOf = el => (el ? el.textContent || "" : "");
const runs = p => children(p, "a", "r");
const runText = r => textOf(child(r, "a", "t"));

// --- a slide's shapes ---------------------------------------------------------------------

const ALIGNMENTS = { l: "left", ctr: "center", r: "right", just: "justify", dist: "distribute",
  justLow: "justify_low", thaiDist: "thai_distribute" };

class Shape {
  /** `place`: inside a group, how the group's own coordinates map onto the slide's. */
  constructor(el, holder, place = null) { this.el = el; this.holder = holder; this.kind = el.localName; this.place = place; }

  get nv() { return children(this.el).find(n => n.localName.startsWith("nv")) || null; }
  get ph() { return descendant(this.nv && child(this.nv, "p", "nvPr"), "p", "ph"); }
  get isPlaceholder() { return Boolean(this.ph); }
  get phType() { return this.ph ? attr(this.ph, "type") || "obj" : ""; }
  get phIdx() { return this.ph ? parseInt(attr(this.ph, "idx") || "0", 10) : -1; }

  get xfrm() {
    if (this.kind === "graphicFrame") return child(this.el, "p", "xfrm");
    const props = child(this.el, "p", this.kind === "grpSp" ? "grpSpPr" : "spPr");
    return child(props, "a", "xfrm");
  }
  geometry() {
    const xfrm = this.xfrm;
    const off = child(xfrm, "a", "off");
    const ext = child(xfrm, "a", "ext");
    const n = (el, a) => (el && el.hasAttribute(a) ? parseInt(el.getAttribute(a), 10) : null);
    const own = { left: n(off, "x"), top: n(off, "y"), width: n(ext, "cx"), height: n(ext, "cy") };
    return this.place && own.left !== null ? this.place(own) : own;
  }

  /** How this group's children's coordinates map onto the slide (a:chOff/a:chExt to a:off/a:ext). */
  childPlace() {
    const xfrm = this.xfrm;
    const n = (el, a) => (el && el.hasAttribute(a) ? parseInt(el.getAttribute(a), 10) : 0);
    const g = this.geometry();
    const chOff = child(xfrm, "a", "chOff"), chExt = child(xfrm, "a", "chExt");
    const cx = n(chExt, "cx") || g.width || 1, cy = n(chExt, "cy") || g.height || 1;
    const sx = (g.width || cx) / cx, sy = (g.height || cy) / cy;
    const ox = n(chOff, "x"), oy = n(chOff, "y");
    return b => ({ left: (g.left || 0) + (b.left - ox) * sx, top: (g.top || 0) + ((b.top || 0) - oy) * sy,
      width: b.width === null ? null : b.width * sx, height: b.height === null ? null : b.height * sy });
  }

  get txBody() { return this.kind === "sp" ? child(this.el, "p", "txBody") : null; }
  // Every autoshape has a text frame, even one with no text in it.
  get hasTextFrame() { return this.kind === "sp"; }
  get paragraphs() { return children(this.txBody, "a", "p"); }
  get text() { return this.paragraphs.map(paragraphText).join("\n"); }

  get graphicData() { return descendant(this.kind === "graphicFrame" ? this.el : null, "a", "graphicData"); }
  get hasTable() { return Boolean(descendant(this.graphicData, "a", "tbl")); }
  get hasChart() { return attr(this.graphicData, "uri").endsWith("/chart"); }
  get hasDiagram() { return attr(this.graphicData, "uri").endsWith("/diagram"); }

  /** A SmartArt's text, node by node, in its data's order (its own part, diagrams/dataN.xml). */
  diagramTexts() {
    const ids = descendant(this.graphicData, "dgm", "relIds");
    const rel = ids && this.holder.pkg.rels(this.holder.part).get(attr(ids, "dm", "r"));
    const doc = rel && !rel.external && this.holder.pkg.xml(rel.target);
    if (!doc) return [];
    return descendants(doc.documentElement, "dgm", "pt")
      .filter(pt => ["", "node"].includes(attr(pt, "type")))
      .map(pt => descendants(child(pt, "dgm", "t"), "a", "p").map(paragraphText).join(" ").replace(/\v/g, " ").trim())
      .filter(Boolean);
  }

  /** A chart's title and its data, as table rows: the categories down, a column per series. */
  chartData() {
    const ref = descendant(this.graphicData, "c", "chart");
    const rel = ref && this.holder.pkg.rels(this.holder.part).get(attr(ref, "id", "r"));
    const doc = rel && !rel.external && this.holder.pkg.xml(rel.target);
    if (!doc) return { title: "", rows: [] };
    const root = doc.documentElement;
    const titleEl = descendant(descendant(root, "c", "chart"), "c", "title");
    const title = titleEl ? descendants(titleEl, "a", "p").map(paragraphText).join(" ").trim() : "";
    const points = el => descendants(el, "c", "pt").map(pt => ({ i: parseInt(attr(pt, "idx") || "0", 10), v: textOf(child(pt, "c", "v")) }));
    const series = descendants(root, "c", "ser").map(ser => ({
      name: textOf(descendant(child(ser, "c", "tx"), "c", "v")) || "",
      cats: points(child(ser, "c", "cat")),
      vals: points(child(ser, "c", "val") || child(ser, "c", "yVal")),
    }));
    if (!series.length) return { title, rows: [] };
    const cats = series[0].cats.length ? series[0].cats : series[0].vals.map(p => ({ i: p.i, v: String(p.i + 1) }));
    const rows = [["", ...series.map((s, k) => s.name || `series ${k + 1}`)]];
    for (const c of cats) rows.push([c.v, ...series.map(s => (s.vals.find(p => p.i === c.i) || { v: "" }).v)]);
    return { title, rows };
  }

  /** The table's rows as cells' text, a cell's paragraphs joined by "\n". */
  tableRows() {
    return descendants(descendant(this.graphicData, "a", "tbl"), "a", "tr")
      .map(tr => children(tr, "a", "tc").map(tc => children(child(tc, "a", "txBody"), "a", "p").map(paragraphText).join("\n")));
  }

  /** A picture's bytes and extension. */
  get image() {
    // a picture, or a shape filled with one (a:blipFill in its properties)
    if (this.kind !== "pic" && this.kind !== "sp") return null;
    const fill = this.kind === "pic" ? child(this.el, "p", "blipFill") : child(child(this.el, "p", "spPr"), "a", "blipFill");
    const blip = descendant(fill, "a", "blip");
    const id = attr(blip, "embed", "r");
    const rel = id && this.holder.pkg.rels(this.holder.part).get(id);
    const blob = rel && !rel.external && this.holder.pkg.blob(rel.target);
    if (!blob) return null;
    let ext = path.posix.extname(rel.target).slice(1).toLowerCase();
    if (ext === "jpeg") ext = "jpg";
    return { blob, ext };
  }

  /** The look of the first line: size in points, bold, alignment (_first_run_style). */
  firstRunStyle() {
    if (!this.hasTextFrame) return { size: 0, bold: false, align: "" };
    for (const p of this.paragraphs) {
      for (const r of runs(p)) {
        const rPr = child(r, "a", "rPr");
        const size = rPr && rPr.hasAttribute("sz") ? parseInt(rPr.getAttribute("sz"), 10) / 100 : 0;
        const bold = ["1", "true"].includes(attr(rPr, "b"));
        const algn = attr(child(p, "a", "pPr"), "algn");
        return { size, bold, align: algn ? (ALIGNMENTS[algn] || algn.toLowerCase()) : "" };
      }
    }
    return { size: 0, bold: false, align: "" };
  }
}

/** A slide, layout or master: its part and its shapes, in z-order. */
class Holder {
  constructor(pkg, part) { this.pkg = pkg; this.part = part; this.doc = pkg.xml(part); }
  get root() { return this.doc && this.doc.documentElement; }
  get cSld() { return child(this.root, "p", "cSld"); }
  get name() { return attr(this.cSld, "name"); }
  get shapes() {
    return children(child(this.cSld, "p", "spTree"))
      .filter(n => ["sp", "pic", "graphicFrame", "grpSp", "cxnSp", "contentPart"].includes(n.localName))
      .map(n => new Shape(n, this));
  }

  /** Every shape the reader takes content from, in z-order: a group's shapes in its place (with their positions
   *  mapped onto the slide), and of a compatibility wrapper (mc:AlternateContent) the form that holds shapes.
   *  (21 Nov: text and pictures inside a group were never read.) */
  get allShapes() {
    const kinds = ["sp", "pic", "graphicFrame", "cxnSp", "contentPart"];
    const out = [];
    const walk = (parent, place) => {
      for (const n of children(parent)) {
        if (n.localName === "AlternateContent") {
          const forms = [...children(n, "mc", "Choice"), ...children(n, "mc", "Fallback")];
          const form = forms.find(f => children(f).some(c => [...kinds, "grpSp"].includes(c.localName)));
          if (form) walk(form, place);
        } else if (n.localName === "grpSp") {
          walk(n, new Shape(n, this, place).childPlace());
        } else if (kinds.includes(n.localName)) {
          out.push(new Shape(n, this, place));
        }
      }
    };
    walk(child(this.cSld, "p", "spTree"), null);
    return out;
  }
  /** `placeholders[idx]`: the first placeholder with that idx. */
  placeholder(idx) { return this.shapes.find(s => s.isPlaceholder && s.phIdx === idx) || null; }
  /** `shapes.title`: the first title or centred-title placeholder. */
  get title() { return this.shapes.find(s => ["title", "ctrTitle"].includes(s.phType)) || null; }
}

class Deck {
  static async open(file) {
    const deck = new Deck();
    deck.pkg = await Package.open(file);
    const presentation = "ppt/presentation.xml";
    const doc = deck.pkg.xml(presentation);
    const size = descendant(doc.documentElement, "p", "sldSz");
    deck.width = parseInt(attr(size, "cx") || "0", 10);
    deck.height = parseInt(attr(size, "cy") || "0", 10);
    const rels = deck.pkg.rels(presentation);
    deck.slideParts = descendants(descendant(doc.documentElement, "p", "sldIdLst"), "p", "sldId")
      .map(s => rels.get(attr(s, "id", "r"))).filter(Boolean).map(r => r.target);
    return deck;
  }

  slide(part) {
    const slide = new Holder(this.pkg, part);
    const layoutPart = this.pkg.related(part, "/slideLayout");
    slide.layout = layoutPart ? new Holder(this.pkg, layoutPart) : null;
    const masterPart = layoutPart && this.pkg.related(layoutPart, "/slideMaster");
    slide.master = masterPart ? new Holder(this.pkg, masterPart) : null;
    const notesPart = this.pkg.related(part, "/notesSlide");
    slide.notes = notesPart ? new Holder(this.pkg, notesPart) : null;
    return slide;
  }

  get slides() { return this.slideParts.map(part => this.slide(part)); }

  /** The theme of the deck's first master, as listed in the presentation, or null. */
  theme() {
    const presentation = "ppt/presentation.xml";
    const first = descendant(descendant(this.pkg.xml(presentation).documentElement, "p", "sldMasterIdLst"), "p", "sldMasterId");
    const rel = first && this.pkg.rels(presentation).get(attr(first, "id", "r"));
    const theme = rel && this.pkg.related(rel.target, "/theme");
    return theme ? this.pkg.xml(theme) : null;
  }
}

module.exports = { NS, Package, Deck, Shape, child, children, descendant, descendants, attr, textOf, runs, runText, paragraphText, mathText, mathLatex, latexTrim };
