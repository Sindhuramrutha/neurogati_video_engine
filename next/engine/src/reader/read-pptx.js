// Reading a PowerPoint deck: each slide's shapes in reading order -- its headline, text, lists, tables and pictures
// with their captions -- and the deck's design: its theme colours and fonts, and each slide's background.
"use strict";
const path = require("node:path");
const ooxml = require("./ooxml");
const { block, renderTable } = require("./blocks");
const { child, children, descendant, descendants, attr, paragraphText } = ooxml;

const MOST_SHAPES = 60;

const MOST_SHAPE_TEXT = 300;

const SMALLEST_HEADING_POINTS = 18.0;

const MOST_HEADING = 120;

const MOST_CARD_TITLE = 60;

const NEAR_TIE = 0.92;

const WIDEST_CAPTION_GAP = 914400;      // one inch, in EMU

const COVERS_THE_SLIDE = 0.97;

function aspectRatio(width, height) {
  if (!width || !height) return "";
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const d = gcd(width, height);
  return `${width / d}:${height / d}`;
}

/** A shape's box as fractions of the slide; a placeholder's from its layout when unset. */
function shapeBox(shape, slide, width, height) {
  let { left, top, width: w, height: h } = shape.geometry();
  if ([left, top, w, h].includes(null) && shape.isPlaceholder && slide.layout) {
    const inherited = slide.layout.placeholder(shape.phIdx);
    if (inherited) {
      const g = inherited.geometry();
      left = left ?? g.left; top = top ?? g.top; w = w ?? g.width; h = h ?? g.height;
    }
  }
  return [(left || 0) / width, (top || 0) / height, (w || 0) / width, (h || 0) / height];
}

// Where a line breaks: \n, \r, \r\n and the Unicode line and paragraph separators -- what a first line is.
const LINE_BREAKS = new RegExp(String.fromCharCode(13, 10) + "|[" +
  String.fromCharCode(10, 11, 12, 13, 28, 29, 30, 133, 0x2028, 0x2029) + "]");

function shortFirstLine(shape) {
  const written = shape.text.trim();
  const line = written ? written.split(LINE_BREAKS)[0].trim() : "";
  return line.length <= MOST_HEADING ? line : "";
}

/** The slide's heading when it is not in a title placeholder: the largest text, the longer
 *  of two near-tied sizes (a kicker over its title). */
function headlineOf(slide) {
  const candidates = [];
  for (const shape of slide.allShapes) {
    const g = shape.geometry();
    if (!shape.hasTextFrame || g.top === null || g.height === null) continue;
    const { size } = shape.firstRunStyle();
    if (size < SMALLEST_HEADING_POINTS) continue;
    const line = shortFirstLine(shape);
    if (line) candidates.push([size, line, shape.el]);
  }
  if (!candidates.length) return ["", null];
  const largest = Math.max(...candidates.map(c => c[0]));
  const close = candidates.filter(c => c[0] >= largest * NEAR_TIE);
  return close.reduce((best, c) => (c[1].length > best[1].length ? c : best)).slice(1);
}

/** The text against a picture, below or beside it and within an inch: its caption. */
function captionNear(picture, slide) {
  const { left, top, width, height } = picture.geometry();
  if ([left, top, width, height].includes(null)) return ["", null];
  const right = left + width; const bottom = top + height;
  let nearest = null;
  for (const shape of slide.allShapes) {
    if (!shape.hasTextFrame) continue;
    const g = shape.geometry();
    if ([g.left, g.top, g.width, g.height].includes(null)) continue;
    const line = shortFirstLine(shape);
    if (!line) continue;
    let gap;
    if (g.left < right && g.left + g.width > left && g.top >= bottom) gap = g.top - bottom;
    else if (g.top < bottom && g.top + g.height > top && g.left >= right) gap = g.left - right;
    else continue;
    if (gap <= WIDEST_CAPTION_GAP && (nearest === null || gap < nearest[0])) nearest = [gap, line, shape.el];
  }
  return nearest ? nearest.slice(1) : ["", null];
}

/** A card's title: one short line, all of it bold, not a sentence or a step's number. */
function isCardTitle(el) {
  if (!el) return false;
  const lines = descendants(el, "a", "p")
    .map(p => descendants(p, "a", "r").filter(r => (r.textContent || "").trim()))
    .filter(rs => rs.length);
  if (lines.length !== 1) return false;
  const text = lines[0].map(r => r.textContent || "").join("").trim();
  const bold = lines[0].every(r => ["1", "true"].includes(attr(child(r, "a", "rPr"), "b")));
  return bold && text.length <= MOST_CARD_TITLE && !/[.:]$/.test(text) && /\p{L}/u.test(text);
}

function bulletOf(pPr) {
  if (!pPr) return null;
  if (child(pPr, "a", "buNone")) return false;
  if (child(pPr, "a", "buChar") || child(pPr, "a", "buAutoNum")) return true;
  return null;
}

/** A paragraph's bullet: its own, else inherited down the list styles. */
function isBulleted(p, listStyles) {
  const own = bulletOf(child(p, "a", "pPr"));
  if (own !== null) return own;
  const level = parseInt(attr(child(p, "a", "pPr"), "lvl") || "0", 10);
  for (const style of listStyles) {
    const inherited = bulletOf(child(style, "a", `lvl${level + 1}pPr`));
    if (inherited !== null) return inherited;
  }
  return false;
}

const ownListStyle = el => child(child(el, "p", "txBody"), "a", "lstStyle");

/** Where a shape's bullets are looked up, nearest first: its own list style, its layout's
 *  and master's placeholder, the master's body and other styles. */
function inheritedListStyles(shape, slide) {
  const styles = [];
  const own = ownListStyle(shape.el);
  if (own) styles.push(own);
  if (!shape.isPlaceholder) return styles;
  for (const holder of [slide.layout, slide.master]) {
    const inherited = holder && holder.placeholder(shape.phIdx);
    const style = inherited && ownListStyle(inherited.el);
    if (style) styles.push(style);
  }
  const textStyles = slide.master && child(slide.master.root, "p", "txStyles");
  for (const tag of ["bodyStyle", "otherStyle"]) {
    const found = child(textStyles, "p", tag);
    if (found) styles.push(found);
  }
  return styles;
}

function shapeKind(shape, titleEl) {
  if (titleEl && shape.el === titleEl) return "title";
  if (shape.kind === "pic") return "picture";
  if (shape.hasTable) return "table";
  if (shape.hasChart) return "chart";
  if (shape.hasTextFrame) return "text";
  return "other";
}

async function readPptx(file, assets) {
  const deck = await ooxml.Deck.open(file);
  const blocks = [];
  let figureNumber = 0;
  deck.slides.forEach((slide, index) => {
    const number = index + 1;
    const titleShape = slide.title;
    const titleEl = titleShape ? titleShape.el : null;
    const title = titleShape && titleShape.hasTextFrame ? titleShape.text.trim() : "";
    const [headline, headlineEl] = title ? ["", null] : headlineOf(slide);
    const heading = title || headline || `Slide ${number}`;
    const headingPath = [heading];
    blocks.push(block("heading", heading, headingPath, { level: 2, slide_number: number }));

    // only the headline is taken out of the text (it is the slide's heading). A picture's caption stays in the text
    // too: the source writes only a picture's place, not its caption, and a sentence beside a picture was lost from
    // the lesson (21 Nov, chapter 1 slide 16: "Patients are often unaware of their deficit...")
    const consumed = new Set([key(headlineEl, heading)]);
    const captions = new Map();
    for (const shape of slide.allShapes) {
      if (shape.kind !== "pic") continue;
      const [caption, el] = captionNear(shape, slide);
      if (el) captions.set(shape.el, caption);
    }
    const figure = (shape, image) => {
      figureNumber += 1;
      const caption = captions.get(shape.el) || `${heading} — figure ${figureNumber}`;
      blocks.push(block("figure", `${caption} (slide ${number})`, headingPath, {
        asset_path: assets ? assets.store(image.blob, `.${image.ext}`) : "", slide_number: number }));
    };
    // in the order the shapes were made: measured 21 Nov on the 13 decks, that is the author's reading order (reordering
    // by position made timelines, numbered steps and stat cards worse on every slide it changed)
    for (const shape of slide.allShapes) {
      if (shape.el === titleEl) continue;
      // the slide's number, date and footer are the deck's packaging, not its lesson
      if (["sldNum", "dt", "ftr"].includes(shape.phType)) continue;
      if (shape.hasTextFrame) {
        const styles = inheritedListStyles(shape, slide);
        for (const p of shape.paragraphs) {
          // fields (a date, a number) and line breaks kept: a break inside a paragraph is a space between words
          const line = paragraphText(p).replace(/\v/g, " ").replace(/\s+/g, " ").trim();
          if (!line || consumed.has(key(shape.el, line))) continue;
          const kind = isCardTitle(shape.el) ? "heading" : isBulleted(p, styles) ? "list_item" : "paragraph";
          blocks.push(block(kind, line, headingPath, { level: kind === "heading" ? 3 : 0, slide_number: number }));
        }
        // a shape filled with a picture
        const image = shape.image;
        if (image) figure(shape, image);
      } else if (shape.hasTable) {
        const rendered = renderTable(shape.tableRows());
        if (rendered) blocks.push(block("table", rendered, headingPath, { slide_number: number }));
      } else if (shape.hasDiagram) {
        // SmartArt: its text lives in its own part, node by node
        for (const t of shape.diagramTexts()) blocks.push(block("list_item", t, headingPath, { slide_number: number }));
      } else if (shape.hasChart) {
        // a chart: its title, and its data as a table
        const { title: chartTitle, rows } = shape.chartData();
        if (chartTitle) blocks.push(block("paragraph", `Chart: ${chartTitle}`, headingPath, { slide_number: number }));
        const rendered = rows.length > 1 ? renderTable(rows) : "";
        if (rendered) blocks.push(block("table", rendered, headingPath, { slide_number: number }));
      } else {
        const image = shape.image;
        if (image) figure(shape, image);
      }
    }
    if (slide.notes) {
      const body = slide.notes.shapes.find(s => s.phType === "body");
      const notes = body ? body.text.trim() : "";
      if (notes) blocks.push(block("paragraph", `[speaker notes] ${notes}`, headingPath, { slide_number: number }));
    }
  });
  return blocks;
}

// An element is identified by the element itself; a key joins it to a line of text.
const ids = new WeakMap();

let nextId = 1;

function key(el, line) {
  if (!el) return `none|${line}`;
  if (!ids.has(el)) ids.set(el, nextId++);
  return `${ids.get(el)}|${line}`;
}

/** The theme's name, colour scheme and fonts (_deck_theme). */
function deckTheme(deck) {
  const doc = deck.theme();
  if (!doc) return ["", {}, "", ""];
  const root = doc.documentElement;
  const colours = {};
  for (const entry of children(descendant(root, "a", "clrScheme"))) {
    const value = children(entry)[0];
    if (!value) continue;
    const isSystem = value.localName === "sysClr";
    let hex = (isSystem ? attr(value, "lastClr") : attr(value, "val")) || "";
    if (hex && !hex.startsWith("#")) hex = `#${hex.toUpperCase()}`;
    colours[entry.localName] = hex;
  }
  const typeface = which => attr(child(child(descendant(root, "a", "fontScheme"), "a", `${which}Font`), "a", "latin"), "typeface");
  return [attr(root, "name"), colours, typeface("major"), typeface("minor")];
}

// A theme colour by the scheme's codes, as PowerPoint resolves them:
// the hyperlink colours have no key there, so they resolve to nothing here too.
const SCHEME = { bg1: "lt1", bg2: "lt2", tx1: "dk1", tx2: "dk2", dk1: "dk1", dk2: "dk2", lt1: "lt1", lt2: "lt2",
  accent1: "accent1", accent2: "accent2", accent3: "accent3", accent4: "accent4", accent5: "accent5", accent6: "accent6" };

function hexOf(holderColour, theme) {
  if (!holderColour) return "";
  if (holderColour.localName === "srgbClr") return `#${attr(holderColour, "val").toUpperCase()}`;
  if (holderColour.localName === "schemeClr") {
    const resolved = theme[SCHEME[attr(holderColour, "val")]] || "";
    return resolved.startsWith("#") ? resolved : "";
  }
  return "";
}

const colourIn = fill => children(fill, "a").find(n => ["srgbClr", "schemeClr", "sysClr", "prstClr", "hslClr", "scrgbClr"].includes(n.localName)) || null;

function settingPicture(holder, assets) {
  if (!assets) return "";
  const blip = descendant(child(holder.cSld, "p", "bg"), "a", "blip");
  const id = attr(blip, "embed", "r");
  const rel = id && holder.pkg.rels(holder.part).get(id);
  const blob = rel && !rel.external && holder.pkg.blob(rel.target);
  return blob ? assets.store(blob, path.posix.extname(rel.target) || ".png") : "";
}

function artPicture(holder, width, height, assets) {
  if (!assets) return "";
  for (const shape of [...holder.shapes].reverse()) {
    const image = shape.isPlaceholder ? null : shape.image;
    if (!image) continue;
    const g = shape.geometry();
    if ((g.left || 0) <= width * (1 - COVERS_THE_SLIDE) && (g.top || 0) <= height * (1 - COVERS_THE_SLIDE)
      && (g.width || 0) >= width * COVERS_THE_SLIDE && (g.height || 0) >= height * COVERS_THE_SLIDE) {
      return assets.store(image.blob, `.${image.ext}`);
    }
  }
  return "";
}

function settingColour(holder, theme) {
  const bgPr = child(child(holder.cSld, "p", "bg"), "p", "bgPr");
  if (!bgPr) return null;
  const solid = child(bgPr, "a", "solidFill");
  if (solid) {
    const colour = hexOf(colourIn(solid), theme);
    return colour ? { colour, gradient: [] } : null;
  }
  const gradient = child(bgPr, "a", "gradFill");
  if (gradient) {
    const stops = descendants(child(gradient, "a", "gsLst"), "a", "gs").map(gs => hexOf(colourIn(gs), theme)).filter(Boolean);
    return stops.length ? { colour: stops[0], gradient: stops } : null;
  }
  return null;
}

const background = (fields, from) => ({ colour: "", gradient: [], asset_path: "", ...fields, inherited_from: from });

/** What is behind a slide, in PowerPoint's order (slide_background). */
function slideBackground(slide, assets, theme, width, height) {
  const shows = holder => attr(holder.root, "showMasterSp") !== "0";
  if (width && height && shows(slide)) {
    const holders = [["layout", slide.layout]];
    if (slide.master && slide.layout && shows(slide.layout)) holders.push(["master", slide.master]);
    for (const [from, holder] of holders) {
      const picture = holder && artPicture(holder, width, height, assets);
      if (picture) return background({ asset_path: picture }, from);
    }
  }
  for (const [from, holder] of [["slide", slide], ["layout", slide.layout], ["master", slide.master]]) {
    if (!holder) continue;
    const picture = settingPicture(holder, assets);
    if (picture) return background({ asset_path: picture }, from);
    const found = settingColour(holder, theme);
    if (found) return background(found, from);
  }
  const fallback = theme.lt1 || "";
  return fallback.startsWith("#") ? background({ colour: fallback }, "theme") : null;
}

/** How a deck is put together: where things sit, and how it is styled (read_pptx_design). */
async function readPptxDesign(file, assets, { layout = true, backgrounds = true, styling = true, storePictures = true } = {}) {
  const deck = await ooxml.Deck.open(file);
  let design = null;
  let colours = {};
  if (styling || backgrounds) {
    const [themeName, found, major, minor] = deckTheme(deck);
    colours = found;
    if (styling) {
      design = { aspect_ratio: aspectRatio(deck.width, deck.height), slide_width_emu: deck.width,
        slide_height_emu: deck.height, theme_name: themeName, colours, major_font: major, minor_font: minor };
    }
  }
  const slides = [];
  if ((!layout && !backgrounds) || !deck.width || !deck.height) return [slides, design];
  deck.slides.forEach((slide, index) => {
    const shapes = [];
    const titleShape = slide.title;
    if (layout) {
      slide.shapes.forEach((shape, z) => {
        const [left, top, width, height] = shapeBox(shape, slide, deck.width, deck.height);
        const style = shape.firstRunStyle();
        const image = shape.image;
        shapes.push({ kind: shapeKind(shape, titleShape ? titleShape.el : null), left, top, width, height, z,
          text: (shape.hasTextFrame ? shape.text : "").trim().slice(0, MOST_SHAPE_TEXT),
          asset_path: image && assets && storePictures ? assets.store(image.blob, `.${image.ext}`) : "",
          font_size_pt: style.size, bold: style.bold, align: style.align });
      });
    }
    slides.push({ number: index + 1,
      title: titleShape && titleShape.hasTextFrame ? titleShape.text.trim() : "",
      layout_name: slide.layout ? slide.layout.name : "",
      shapes: shapes.slice(0, MOST_SHAPES),
      background: backgrounds ? slideBackground(slide, assets, colours, deck.width, deck.height) : null });
  });
  return [slides, design];
}

module.exports = { aspectRatio, isCardTitle, isBulleted, readPptx, readPptxDesign };
