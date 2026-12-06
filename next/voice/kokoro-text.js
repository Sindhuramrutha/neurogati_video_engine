// What Kokoro is given, and how its answer is read back into words.
// The text is normalised and turned into phonemes by espeak-ng, in its sentence -- "the", "of"
// and "to" are reduced as a speaker reduces them -- then written in the alphabet Kokoro was
// trained on (misaki's), then into the model's ids. The timestamped Kokoro reports how long it
// held each id, so each written word's time is the sum over its own phonemes. espeak joins
// words in a sentence ("of the" -> one phoneme word): the phoneme words are matched to the
// written ones by their sounds, and joined words share their time by length.
// Until 24 Nov a piece whose counts differed was phonemised word by word instead, each small
// word then said as in a dictionary, with full stress ("It IS turning marks ON AY screen"): two
// thirds of a chapter was spoken so, and the owner heard pressure on the wrong words.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { folderOf } = require("./model-files");

const TEACHING_SPEED = 0.85;                // a teacher's pace: calm, never rushing
const MOST_PHONEMES = 500;                  // the model's context is 510 ids
const GOOD_PHONEMES = 260;                  // a run longer than this is cut at a sentence's end: near its limit Kokoro hurries
const PUNCTUATION = ';:,.!?¡¿—…"«»“”(){}[]';
const PUNCTUATION_RUN = new RegExp(`(\\s*[${PUNCTUATION.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}]+\\s*)+`, "g");

let phonemizer = null;
const phonemize = async (text, language) => {
  phonemizer = phonemizer || (await import("phonemizer")).phonemize;
  return (await phonemizer(text, language)).join(" ");
};

// ---- normalising (kokoro-js, after the reference Kokoro's own) ----------------------------

function sayYear(text) {
  if (text.includes(".")) return text;
  if (text.includes(":")) {
    const [h, m] = text.split(":").map(Number);
    return m === 0 ? `${h} o'clock` : m < 10 ? `${h} oh ${m}` : `${h} ${m}`;
  }
  const year = parseInt(text.slice(0, 4), 10);
  if (year < 1100 || year % 1000 < 10) return text;
  const left = text.slice(0, 2), right = parseInt(text.slice(2, 4), 10), plural = text.endsWith("s") ? "s" : "";
  if (year % 1000 >= 100 && year % 1000 <= 999) {
    if (right === 0) return `${left} hundred${plural}`;
    if (right < 10) return `${left} oh ${right}${plural}`;
  }
  return `${left} ${right}${plural}`;
}

function sayMoney(text) {
  const unit = text[0] === "$" ? "dollar" : "pound";
  if (isNaN(Number(text.slice(1)))) return `${text.slice(1)} ${unit}s`;
  if (!text.includes(".")) return `${text.slice(1)} ${unit}${text.slice(1) === "1" ? "" : "s"}`;
  const [whole, part] = text.slice(1).split(".");
  const cents = parseInt(part.padEnd(2, "0"), 10);
  return `${whole} ${unit}${whole === "1" ? "" : "s"} and ${cents} ${text[0] === "$" ? (cents === 1 ? "cent" : "cents") : (cents === 1 ? "penny" : "pence")}`;
}

const sayDecimal = text => { const [a, b] = text.split("."); return `${a} point ${b.split("").join(" ")}`; };

function normalise(text) {
  return text.replace(/[‘’]/g, "'").replace(/«/g, "“").replace(/»/g, "”").replace(/[“”]/g, '"').replace(/\(/g, "«").replace(/\)/g, "»")
    .replace(/[^\S \n]/g, " ").replace(/  +/g, " ")
    .replace(/\bD[Rr]\.(?= [A-Z])/g, "Doctor").replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, "Mister").replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, "Miss")
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, "Mrs").replace(/\betc\.(?! [A-Z])/gi, "etc").replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, sayYear).replace(/(?<=\d),(?=\d)/g, "")
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, sayMoney).replace(/\d*\.\d+/g, sayDecimal)
    .replace(/(?<=\d)-(?=\d)/g, " to ").replace(/(?<=\d)S/g, " S").replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S").replace(/(?<=X')S\b/g, "s")
    // an initial inside a name ("Marian C. Diamond", "By V. Srinivasa"): its full stop is not a sentence's end; kept,
    // Kokoro fell and paused there and began "Diamond of the University..." as a new sentence (1 Dec). Only after a
    // capitalised word: "to point B. If" does end a sentence.
    .replace(/(?<=\b[A-Z][a-z]* )([A-Z])\.(?= [A-Z][a-z])/g, "$1")
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, m => m.replace(/\./g, "-")).replace(/(?<=[A-Z])\.(?=[A-Z])/gi, "-").trim();
}

function tidyPhonemes(text, american) {
  let said = text.replace(/kəkˈoːɹoʊ/g, "kˈoʊkəɹoʊ").replace(/kəkˈɔːɹəʊ/g, "kˈəʊkəɹəʊ").replace(/ʲ/g, "j").replace(/r/g, "ɹ").replace(/x/g, "k").replace(/ɬ/g, "l")
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, " ").replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, "z");
  if (american) said = said.replace(/(?<=nˈaɪn)ti(?!ː)/g, "di");
  return said.trim();
}

/** The phonemes of `text`, punctuation kept where it was (it shapes the voice's breath). */
async function phonemesOf(text, language) {
  const normal = normalise(text);
  const pieces = [];
  let at = 0;
  for (const match of normal.matchAll(PUNCTUATION_RUN)) {
    if (at < match.index) pieces.push([false, normal.slice(at, match.index)]);
    if (match[0].length) pieces.push([true, match[0]]);
    at = match.index + match[0].length;
  }
  if (at < normal.length) pieces.push([false, normal.slice(at)]);
  const said = await Promise.all(pieces.map(([punctuation, piece]) => (punctuation ? piece : phonemize(piece, language))));
  return tidyPhonemes(said.join(""), language === "en-us");
}

/** espeak's sounds in the alphabet Kokoro was trained on (misaki's own table for espeak): a diphthong or an affricate is
 *  one letter there, length is not marked, and "a" is a plain schwa. */
function asTrained(phonemes, american) {
  let p = phonemes.replace(/ʔˌ?n\u0329|ʔn/g, "tᵊn").replace(/ʔ/g, "t").replace(/aɪ/g, "I").replace(/aʊ/g, "W").replace(/dʒ/g, "ʤ")
    .replace(/eɪ/g, "A").replace(/tʃ/g, "ʧ").replace(/ɔɪ/g, "Y").replace(/ɚɹ?/g, "əɹ").replace(/ɐ/g, "ə").replace(/(\S)\u0329/g, "ᵊ$1");
  if (american) p = p.replace(/oʊ/g, "O").replace(/ɜːɹ/g, "ɜɹ").replace(/ɜː/g, "ɜɹ").replace(/ɪə/g, "iə").replace(/ː/g, "").replace(/ɾ/g, "T");
  else p = p.replace(/eə/g, "ɛː").replace(/iə/g, "ɪə").replace(/əʊ/g, "Q");
  return p.replace(/e/g, "A").replace(/o/g, "ɔ");
}

// ---- ids and words -----------------------------------------------------------------------

let vocabulary = null;
function vocab() {
  if (!vocabulary) vocabulary = JSON.parse(fs.readFileSync(path.join(folderOf("kokoro"), "tokenizer.json"), "utf8")).model.vocab;
  return vocabulary;
}

const isWordGroup = group => /\p{L}/u.test(group);
const groupsOf = phonemes => phonemes.split(/\s+/).filter(isWordGroup);

/**
 * The ids for `phonemes` and, for each id, which phoneme word it belongs to (-1 for a
 * space or a mark between words). Characters the model has no id for are left out.
 */
function idsOf(phonemes) {
  const table = vocab();
  const ids = [], owner = [];
  let group = -1, inWord = false;
  for (const ch of phonemes) {
    if (/\s/.test(ch)) { inWord = false; } else if (!inWord) { inWord = true; group += 1; }
    if (!(ch in table)) continue;
    ids.push(table[ch]);
    owner.push(/\s/.test(ch) || PUNCTUATION.includes(ch) ? -1 : group);   // a mark's pause is not its word's
  }
  // groups with no letter (a lone dash) are not words: renumber the rest from 0
  const real = phonemes.split(/\s+/).filter(Boolean).map(isWordGroup);
  const renumber = [];
  let next = 0;
  real.forEach((isWord, index) => { renumber[index] = isWord ? next++ : -1; });
  return { ids, owner: owner.map(g => (g < 0 ? -1 : renumber[g] ?? -1)) };
}

/**
 * The text as Kokoro will speak it: pieces of at most MOST_PHONEMES phonemes, each with
 * its ids and, for each written word, which phoneme words are its own.
 */
async function prepare(text, voice) {
  const language = voice.startsWith("b") ? "en" : "en-us";
  const written = text.split(/\s+/).filter(Boolean);
  const pieces = [];
  let start = 0;
  // A piece is a run of words that fits the model; it is cut after a mark where it can be.
  // What counts is the ids the model is given (the piece as mapped: said word by word where espeak joined words, it
  // runs longer than the sentence's phonemes): a piece over the limit failed with "invalid expand shape" (20 Nov).
  const shrink = end => {
    const marks = [];
    for (let i = start + 1; i < end; i++) if (/[,;:.!?—]$/.test(written[i - 1])) marks.push(i);
    return marks.length ? marks.pop() : Math.floor((start + end) / 2);
  };
  const isEnd = i => /[.!?]["'”’)\]]*$/.test(written[i - 1]);
  while (start < written.length) {
    let end = written.length;
    let phonemes = await phonemesOf(written.slice(start, end).join(" "), language);
    // a long paragraph in runs of whole sentences
    while (phonemes.length > GOOD_PHONEMES) {
      let cut = end - 1;
      while (cut > start && !isEnd(cut)) cut--;
      if (cut <= start) break;
      end = cut;
      phonemes = await phonemesOf(written.slice(start, end).join(" "), language);
    }
    while (phonemes.length > MOST_PHONEMES && end - start > 1) {
      end = shrink(end);
      phonemes = await phonemesOf(written.slice(start, end).join(" "), language);
    }
    let piece = await mapped(written.slice(start, end), phonemes, language);
    while (piece.ids.length > MOST_PHONEMES && end - start > 1) {
      end = shrink(end);
      piece = await mapped(written.slice(start, end), await phonemesOf(written.slice(start, end).join(" "), language), language);
    }
    pieces.push(piece);
    start = end;
  }
  return pieces;
}

const bare = group => group.replace(/[^\p{L}]/gu, "").replace(/ː/g, "");

/** How unlike two runs of sounds are, 0 the same. */
function unlike(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    let last = row[0];
    row[0] = i;
    for (let k = 1; k <= b.length; k++) {
      const keep = row[k];
      row[k] = Math.min(row[k] + 1, row[k - 1] + 1, last + (a[i - 1] === b[k - 1] ? 0 : 1));
      last = keep;
    }
  }
  return row[b.length];
}

/**
 * Which phoneme words (`groups`, as said in the sentence) are each written word's own. `alone` is each word's sounds said
 * on their own ("" for a word not said). One word may be several groups ("1921"), several words one group ("of the"):
 * then each has its share of it, by length. The cheapest match over the whole piece.
 */
function matchWords(alone, groups) {
  const spoken = alone.map((a, i) => [a, i]).filter(([a]) => a);
  const W = spoken.length, G = groups.length;
  const cost = Array.from({ length: W + 1 }, () => new Float64Array(G + 1).fill(Infinity));
  const from = Array.from({ length: W + 1 }, () => new Array(G + 1));
  cost[0][0] = 0;
  for (let w = 0; w <= W; w++)
    for (let g = 0; g <= G; g++) {
      if (cost[w][g] === Infinity) continue;
      const reach = (dw, dg) => {
        if (w + dw > W || g + dg > G) return;
        const a = spoken.slice(w, w + dw).map(([x]) => x).join(""), b = groups.slice(g, g + dg).join("");
        const c = cost[w][g] + unlike(a, b) + 0.01 * (dw + dg - 2);
        if (c < cost[w + dw][g + dg]) { cost[w + dw][g + dg] = c; from[w + dw][g + dg] = [dw, dg]; }
      };
      reach(1, 1);
      for (let k = 2; k <= 6; k++) { reach(1, k); if (k <= 4) reach(k, 1); }
      reach(2, 2); reach(2, 3); reach(3, 2);
    }
  const own = alone.map(() => []), share = alone.map(() => [0, 1]);
  if (cost[W][G] === Infinity) return null;
  for (let w = W, g = G; w || g;) {
    const [dw, dg] = from[w][g];
    const group = Array.from({ length: dg }, (_, k) => g - dg + k);
    const lengths = spoken.slice(w - dw, w).map(([x]) => x.length);
    const total = lengths.reduce((a, b) => a + b, 0) || 1;
    let before = 0;
    for (let k = 0; k < dw; k++) {
      const at = spoken[w - dw + k][1];
      own[at] = group;
      share[at] = [before / total, (before + lengths[k]) / total];
      before += lengths[k];
    }
    w -= dw;
    g -= dg;
  }
  return { own, share };
}

async function mapped(words, phonemes, language) {
  const american = language === "en-us";
  const each = await Promise.all(words.map(w => phonemesOf(w, language)));
  const alone = each.map(p => groupsOf(p).map(bare).join(""));
  let said = phonemes;
  let match = matchWords(alone, groupsOf(phonemes).map(bare));
  if (!match) {                              // never seen: the sentence said word by word, so that every word has a time
    said = each.join(" ");
    let next = 0;
    match = { own: each.map(p => { const n = groupsOf(p).length; const own = Array.from({ length: n }, (_, k) => next + k); next += n; return own; }), share: each.map(() => [0, 1]) };
  }
  const { ids, owner } = idsOf(asTrained(said, american));
  return { words, phonemes: said, ids, owner, groupsOfWord: match.own, share: match.share };
}

/**
 * Word timings for one piece from the durations Kokoro reported (one per id, the begin
 * and end ids included) and the audio's length.
 */
function timings(piece, durations, audioMs, offsetMs = 0) {
  const total = durations.reduce((a, b) => a + b, 0) || 1;
  const msPerUnit = audioMs / total;
  const startOf = new Map(), endOf = new Map();
  let clock = durations[0] || 0;            // the begin id's own time comes first
  piece.owner.forEach((group, index) => {
    const held = durations[index + 1] || 0;
    if (group >= 0) {
      if (!startOf.has(group)) startOf.set(group, clock);
      endOf.set(group, clock + held);
    }
    clock += held;
  });
  const words = [];
  piece.words.forEach((text, index) => {
    const own = piece.groupsOfWord[index].filter(g => startOf.has(g));
    if (!own.length) return;
    const [a, b] = piece.share ? piece.share[index] : [0, 1];
    const first = startOf.get(own[0]), last = endOf.get(own[own.length - 1]);
    const start = Math.round((first + (last - first) * a) * msPerUnit) + offsetMs;
    const end = Math.round((first + (last - first) * b) * msPerUnit) + offsetMs;
    words.push({ text, start_ms: start, duration_ms: Math.max(1, end - start) });
  });
  return words;
}

/** "af_heart@-10%" -> ["af_heart", speed]: the teaching pace, moved by the chosen rate. */
function voiceAndSpeed(voice) {
  const [name, rate = "+0%"] = String(voice || "af_heart").split("@");
  const change = parseFloat(rate) / 100 || 0;
  return [name || "af_heart", Math.min(1.3, Math.max(0.6, (1 + change) * TEACHING_SPEED))];
}

/** The voice's style for a piece of `count` phonemes (one row of its .bin per length). */
function styleOf(voice, count) {
  const file = path.join(folderOf("kokoro"), "voices", `${voice}.bin`);
  const all = new Float32Array(new Uint8Array(fs.readFileSync(file)).buffer);
  const row = Math.min(Math.max(count, 0), 509);
  return Array.from(all.subarray(row * 256, row * 256 + 256));
}

module.exports = { prepare, timings, voiceAndSpeed, styleOf };
