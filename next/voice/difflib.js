// How alike two sequences are -- of characters or of words -- by the Ratcliff/Obershelp measure: the longest common
// block, then the same on each side of it. No element is ever dropped as "popular": Python's autojunk did that past
// 200 elements, and two narrations a sentence apart scored as strangers (Demo, 11-17).
"use strict";

/** How many elements the two share in matching blocks. */
function matchingCount(a, b) {
  if (!a.length || !b.length) return 0;
  const where = new Map();                       // each element of b -> the places it stands, in order
  for (let j = 0; j < b.length; j++) (where.get(b[j]) || where.set(b[j], []).get(b[j])).push(j);
  const longest = (alo, ahi, blo, bhi) => {
    let besti = alo, bestj = blo, bestsize = 0;
    let runs = new Map();                        // j -> length of the common run ending at a[i - 1], b[j]
    for (let i = alo; i < ahi; i++) {
      const next = new Map();
      for (const j of where.get(a[i]) || []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (runs.get(j - 1) || 0) + 1;
        next.set(j, k);
        if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
      }
      runs = next;
    }
    return [besti, bestj, bestsize];
  };
  let matches = 0;
  const queue = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop();
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (!k) continue;
    matches += k;
    if (alo < i && blo < j) queue.push([alo, i, blo, j]);
    if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
  }
  return matches;
}

/** 1 for the same, 0 for nothing in common. */
function ratio(a, b) {
  if (!a.length && !b.length) return 1;
  return 2 * matchingCount(a, b) / (a.length + b.length);
}

module.exports = { ratio, matchingCount };
