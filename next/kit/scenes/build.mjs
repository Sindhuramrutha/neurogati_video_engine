// The scene-maker's builder: a scene written as a spec (its plates, and beats keyed to the words the voice says) becomes
// compositions/scene-NN/scene.html and sounds.json, timed from the voice's words. Carried over from the way Chapter 2 of
// Demystifying-the-Brain was made (its plan/gen/gen.py, 1 Dec), so that every chapter starts from it.
//
// What it keeps by itself:
//   - every time comes from the voice: a beat names a phrase, never a second (a number is allowed, and means seconds);
//   - the leaf is composed as a page: key line largest, lines spaced down the leaf, every line sized to fit its width;
//   - marks on a plate (glow, ring, ink) are given in the plate's own pixels;
//   - the camera never shows past a plate's edge for the part of the frame it must fill;
//   - never rushed (the owner): pictures change by slow cross-fades, a page's last line stays whole 1.4 s before it clears.
import fs from "node:fs"
import path from "node:path"
import { LOOK, fontsOf } from "./look.mjs"
import { pyRound, f2, f0, pyList, Kit, Clock, T } from "./clock.mjs"

/** The leaf's roles: [font, size, extra class, width per char per px, gap before]. */
const roleOf = (look) => look.roles

/** lines: [[text, role, colour]] -> [[text, role, colour, y, size]], filling the leaf from top to bottom. A short page is
 *  set larger, so no leaf is left half empty. */
export function layout(lines, avail, look, top = 120, bottom = 930) {
  const ROLE = roleOf(look), MIN_PX = look.minPx
  const plainOf = (t) => [...t.replace(/<[^>]+>/g, "").replaceAll("&nbsp;", " ")].length
  let sizes = []
  for (const [text, role] of lines) {
    const [, size0, , f] = ROLE[role]
    let size = size0
    const n = plainOf(text)
    while (n * f * size > avail && size > MIN_PX) size -= 2
    if (n * f * size > avail * 1.04) throw new Error(`leaf line too long for ${MIN_PX}px, break it: ${JSON.stringify(text.replace(/<[^>]+>/g, ""))}`)
    sizes.push(size)
  }
  const oneSizePerRole = () => {
    for (const role of new Set(lines.map((l) => l[1]))) {
      const m = Math.min(...sizes.filter((_, i) => lines[i][1] === role))
      sizes = sizes.map((s, i) => (lines[i][1] === role ? m : s))
    }
  }
  oneSizePerRole()
  let gaps = [0, ...lines.slice(1).map((l) => ROLE[l[1]][4])]
  const room = bottom - top
  const total0 = sizes.reduce((a, s) => a + s * 1.2, 0) + gaps.reduce((a, g) => a + g, 0)
  if (total0 < 0.6 * room) {
    const k = Math.min(1.5, (0.66 * room) / total0)
    lines.forEach(([text, role], i) => {
      const f = ROLE[role][3]
      sizes[i] = Math.trunc(Math.min(sizes[i] * k, avail / Math.max(1, plainOf(text) * f)))
    })
    gaps = gaps.map((g) => pyRound(g * k))
    oneSizePerRole()
  }
  const heights = sizes.map((s) => s * 1.2)
  const total = heights.reduce((a, h) => a + h, 0) + gaps.reduce((a, g) => a + g, 0)
  const spare = Math.max(0, room - total)
  let breaks = []
  for (let i = 1; i < lines.length; i++) if (lines[i][1] !== lines[i - 1][1]) breaks.push(i)
  if (!breaks.length) breaks = lines.slice(1).map((_, i) => i + 1)
  const same = lines.every((l) => l[1] === lines[0][1])
  const extra = lines.length > 2 ? Math.min(same ? 10 : 64, spare / Math.max(1, breaks.length)) : 0
  const used = total + extra * breaks.length
  let y = top + Math.max(0, room - used) * 0.42
  const out = []
  lines.forEach(([text, role, col], i) => {
    if (i) y += gaps[i] + (breaks.includes(i) ? extra : 0)
    out.push([text, role, col, pyRound(y), sizes[i]])
    y += heights[i]
  })
  return out
}

function lineHtml(id, text, role, col, y, size, left, look) {
  const [font, , cls0] = look.roles[role]
  let st = `top:${y}px;left:${left}px;font-size:${size}px;`
  let cls = "lf-t"
  if (font.startsWith("play") || font.startsWith("head")) cls += " lf-h"
  if (font === "play-i" || font === "head-i") st += "font-style:italic;"
  if (col) cls += ` lf-${col}`
  else if (cls0) cls += " " + cls0
  return `<div id="${id}" class="${cls}" style="${st}">${text}</div>`
}

const two = (n) => String(n).padStart(2, "0")
const GLOW_MULTIPLY = { amber: "232,160,40", rust: "205,70,40", "ink-blue": "70,110,200" }
const GLOW_SCREEN = { gold: "255,205,110", red: "255,130,90", blue: "120,170,255" }

/** Fractions of a plate (a painted plate's camera points given as (u, v, zoom)) to its pixels. */
function resolveFractions(spec) {
  for (const p of Object.values(spec.plates)) {
    if (!p.frac || p._resolved) continue
    const [u, v, z] = p.start
    p.start = [pyRound(u * p.w), pyRound(v * p.h), z]
  }
  spec.beats = spec.beats.map((b) => {
    if (b[0] !== "cam") return b
    const p = spec.plates[b[1]]
    if (!p.frac || p._resolved) return b
    const [u, v, z] = b[4]
    return [...b.slice(0, 4), [pyRound(u * p.w), pyRound(v * p.h), z], ...b.slice(5)]
  })
  for (const p of Object.values(spec.plates)) if (p.frac) p._resolved = true
}

/** Builds one scene: writes compositions/scene-NN/scene.html and sounds.json. Returns its length in seconds.
 *  `extra` may be the spec's function (given the Kit) or, for a check, its result already made; `out`, another folder
 *  to write the scene folders in (a check). */
export function build(chapter, spec, look = LOOK, out = null) {
  const n = spec.n
  const ck = new Clock(chapter, n)
  const dur = ck.dur + 1.5
  const sid = `s${two(n)}`
  const side = spec.leaf_side ?? "right"
  const lw = spec.leaf_w ?? 750
  const [LEAF_X, LEAF_W] = side === "right" ? [1920 - lw, lw] : [0, 790]
  const TEXT_X = side === "right" ? 72 : 110
  const AVAIL = side === "right" ? 1866 - (LEAF_X + TEXT_X) : 760 - TEXT_X
  const VIS = { leaf: side === "right" ? [0, LEAF_X - 30] : [700, 1920], full: [0, 1920] }
  resolveFractions(spec)
  const plates = spec.plates
  const body = []
  const X = typeof spec.extra === "function" ? spec.extra(new Kit(chapter, n, sid)) : spec.extra ?? {}
  const head = `'${look.head}',Georgia,serif`, bodyFont = `'${look.body}',Georgia,serif`

  // plates
  for (const [k, p] of Object.entries(plates)) {
    const marks = []
    for (const m of p.marks ?? []) {
      const mid = m.id, kind = m.kind
      if (kind === "glow") {
        const [x, y, r] = m.at, cname = m.color ?? "gold"
        if (cname in GLOW_MULTIPLY) {
          const col = GLOW_MULTIPLY[cname]
          marks.push(`<div id="${sid}-${mid}" class="gl" style="left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px;mix-blend-mode:multiply;` +
            `background:radial-gradient(circle, rgba(${col},.55), rgba(${col},.25) 45%, rgba(${col},0) 70%)"></div>`)
        } else {
          const col = GLOW_SCREEN[cname]
          marks.push(`<div id="${sid}-${mid}" class="gl" style="left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px;` +
            `background:radial-gradient(circle, rgba(${col},.85), rgba(${col},0) 68%)"></div>`)
        }
      } else if (kind === "ring") {
        const [x, y, rx, ry] = m.at, rot = m.at[4] ?? 0
        marks.push(`<svg class="mk" viewBox="0 0 ${p.w} ${p.h}" width="${p.w}" height="${p.h}"><ellipse id="${sid}-${mid}" pathLength="1" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${x} ${y})" fill="none" stroke="${m.stroke ?? "#C9962E"}" stroke-width="${m.sw ?? 8}"/></svg>`)
      } else if (kind === "ink") {
        // the plate's own drawn lines, lifted, lit by a travelling band or in parts
        const [bx, by, bw, bh] = m.box, g = m.glow ?? "110,170,255", band = pyRound(bh * (m.band ?? 0.35))
        const parts = Object.entries(m.parts ?? {}).map(([pn, [px, py, pw, ph]]) => `<ellipse id="${sid}-${mid}-${pn}" cx="${px + pw / 2}" cy="${py + ph / 2}" rx="${pw / 2}" ry="${ph / 2}" fill="url(#${sid}-${mid}-r)"/>`).join("")
        marks.push(`<svg class="mk" viewBox="0 0 ${p.w} ${p.h}" width="${p.w}" height="${p.h}" style="opacity:.82;filter:drop-shadow(0 0 1.5px rgba(${g},.9)) drop-shadow(0 0 5px rgba(${g},.45))">` +
          `<defs><linearGradient id="${sid}-${mid}-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset=".3" stop-color="#fff"/><stop offset=".7" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient><radialGradient id="${sid}-${mid}-r"><stop offset=".55" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>` +
          `<mask id="${sid}-${mid}-m" maskUnits="userSpaceOnUse" x="0" y="0" width="${p.w}" height="${p.h}">` +
          `<rect id="${sid}-${mid}-band" x="${bx}" y="${by}" width="${bw}" height="${band}" fill="url(#${sid}-${mid}-g)"/>` +
          `<rect id="${sid}-${mid}-all" x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#fff"/>${parts}</mask></defs>` +
          `<image href="compositions/scene-${two(n)}/assets/${m.src}" x="${bx}" y="${by}" width="${bw}" height="${bh}" mask="url(#${sid}-${mid}-m)"/></svg>`)
      }
    }
    marks.push(X.plate?.[k] ?? "")
    body.push(`<div id="${sid}-${k}" class="lf-plate" style="width:${p.w}px;height:${p.h}px"><img id="${sid}-${k}img" src="compositions/scene-${two(n)}/assets/${p.src}" alt="">${marks.join("")}</div>`)
  }

  // the leaf
  const groups = spec.beats.filter((b) => b[0] === "leaf")
  const fulls = spec.beats.filter((b) => b[0] === "full")
  const leafLines = [], fullLines = [], leafHtml = [], strikes = []
  const BODY = new Set()
  groups.forEach((g, gIndex) => {
    const gi = gIndex + 1
    const lines = g[1], opts = g[3] ?? {}
    const lay = layout(lines.map((l) => [l[0], l[1], l[2]]), AVAIL, look, opts.top ?? 120, opts.bottom ?? 930)
    lay.forEach(([t, r, c, y, size], j) => {
      const lid = `${sid}-g${gi}l${j}`
      const ex = lines[j][4] ?? {}
      let h = lineHtml(lid, t, r, c, y, size, TEXT_X, look)
      if ("strike" in ex) {
        h = h.replace("</div>", `<i id="${lid}x" class="strike"></i></div>`)
        strikes.push([lid + "x", ex.strike])
      }
      leafHtml.push(h)
      leafLines.push([lid, lines[j][3], gi])
      if (r === "b" || r === "s") BODY.add(lid)
    })
  })
  for (const b of spec.beats) {
    if (b[0] !== "stamp") continue
    // ['stamp', id, html, at, [left, top] on the leaf, rotation, colour, font px, until]
    const [, stid, shtml, , [sx, sy], , scol, ssz] = b
    leafHtml.push(`<div id="${sid}-${stid}" class="lf-stamp" style="left:${sx}px;top:${sy}px;color:${scol};font-size:${ssz}px;white-space:nowrap">${shtml}</div>`)
  }
  const shade = side === "right"
    ? `<div class="shade" style="left:${LEAF_X - 90}px;background:linear-gradient(to right, rgba(25,15,8,0), rgba(25,15,8,.42))"></div>`
    : `<div class="shade" style="left:720px;background:linear-gradient(to left, rgba(25,15,8,0), rgba(25,15,8,.5))"></div>`
  const fullHtml = []
  fulls.forEach((f, fIndex) => {
    const fi = fIndex + 1
    const pos = f[2] ?? "low"
    const sizes = f[1].map(([t, r]) => {
      let size = { b: 54, k: 110, h: 84, s: 46 }[r]
      const plain = [...t.replace(/<[^>]+>/g, "")].length
      while (plain * (r !== "b" ? 0.5 : 0.44) * size > 1700 && size > 40) size -= 2
      return size
    })
    const block = sizes.reduce((a, s) => a + s * 1.25, 0)
    let y = pos === "low" ? 960 - block : 540 - block / 2
    f[1].forEach(([t, r, c, at], j) => {
      const size = sizes[j]
      const fam = r === "k" || r === "h" ? head : bodyFont
      const ital = r === "k" || r === "b" || r === "s" ? "italic" : "normal"
      const colr = { gold: "#F0C46A", red: "#F09A86" }[c] ?? "#F4EEE2"
      const fid = `${sid}-f${fi}l${j}`
      fullHtml.push(`<div id="${fid}" class="big" style="top:${y}px;font-family:${fam};font-style:${ital};font-size:${size}px;color:${colr}">${t}</div>`)
      fullLines.push([fid, at, fi])
      y += size * 1.25
    })
  })
  let titleHtml = ""
  if (spec.title) {
    const [t1, t2] = spec.title, ts = spec.title_size ?? 104
    titleHtml = `<div id="${sid}-wash" class="wash"></div><div id="${sid}-tt1" class="title" style="top:360px;font-size:${ts}px">${t1}</div>` +
      `<div id="${sid}-rule" class="rule" style="top:${f0(360 + ts * 1.35)}px"></div>` +
      (t2 ? `<div id="${sid}-tt2" class="title" style="top:${f0(390 + ts * 1.45)}px;font-size:78px;font-style:italic;color:${look.red}">${t2}</div>` : "")
  }
  const leafmat = spec.leaf ?? "cream"
  const rigs = (spec.rigs ?? []).map((r) => {
    const file = path.join(chapter, "compositions", "_rig", r)
    const v = fs.existsSync(file) ? Math.trunc(fs.statSync(file).mtimeMs / 1000) : 0
    return `\n  <script src="compositions/_rig/${r}?v=${v}"></script>`
  }).join("")
  const lookForPage = { head: look.head, body: look.body, ink: look.ink, gold: look.gold, red: look.red, blue: look.blue, ngold: look.ngold, fonts: fontsOf(chapter, look) }
  let html = `<template>
  <style>
    #${sid} { position: absolute; inset: 0; overflow: hidden; }
    #${sid} .win { position: absolute; inset: 0; overflow: hidden; }
    #${sid} .lf-plate .gl { position: absolute; border-radius: 50%; mix-blend-mode: screen; }
    #${sid} .lf-plate .mk { position: absolute; left: 0; top: 0; overflow: visible; }
    #${sid} .shade { position: absolute; top: 0; width: 120px; height: 1080px; }
    #${sid} .leaf { left: ${LEAF_X}px; top: 0; width: ${LEAF_W}px; height: 1080px; }
    #${sid} .low { position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(10,8,6,0) 40%, rgba(10,8,6,.7) 100%); }
    #${sid} .mid { position: absolute; inset: 0; background: rgba(10,8,6,.6); }
    #${sid} .big { position: absolute; left: 0; width: 1920px; text-align: center; white-space: nowrap; text-shadow: 0 2px 18px rgba(0,0,0,.5); }
    #${sid} .wash { position: absolute; inset: 0; background: radial-gradient(ellipse 62% 48% at 50% 46%, rgba(238,222,184,.88), rgba(228,206,160,.7) 62%, rgba(150,120,70,.45) 100%); }
    #${sid} .title { position: absolute; left: 0; width: 1920px; text-align: center; font-family: "${look.head}", Georgia, serif; color: #1E1610; white-space: nowrap; }
    ${X.css ?? ""}
    #${sid} .strike { position: absolute; left: -2%; right: -2%; top: 52%; height: 5px; background: ${look.red}; border-radius: 3px; transform-origin: 0 50%; }
    #${sid} .lf-night .strike { background: #E0705F; }
    #${sid} .lf-night .lf-stamp { mix-blend-mode: normal; }
    #${sid} .rule { position: absolute; left: 760px; width: 400px; height: 4px; background: ${look.red}; transform-origin: 50% 50%; }
  </style>
  <div id="${sid}" data-composition-id="scene-${two(n)}" data-width="1920" data-height="1080" data-duration="${f2(dur)}">
    <div class="win">
      ${body.map((b) => "      " + b).join("\n").trim()}
    </div>
    <div id="${sid}-low" class="low"></div>
    <div id="${sid}-mid" class="mid"></div>
    <div id="${sid}-lw" style="position:absolute;inset:0;will-change:transform">
      ${shade}
      <div id="${sid}-leaf" class="lf-leaf lf-${leafmat} leaf">
        ${leafHtml.join("\n        ")}
        ${X.leaf ?? ""}
      </div>
    </div>
    ${fullHtml.join("\n    ")}
    ${titleHtml}
    <div id="${sid}-over" style="position:absolute;inset:0;pointer-events:none">${X.over ?? ""}</div>
  </div>
  <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/MotionPathPlugin.min.js"></script>
  <script src="compositions/_rig/leaf.js"></script>${rigs}
  <script>
    (function () {
      LF.style(${JSON.stringify(lookForPage)}); gsap.registerPlugin(MotionPathPlugin);
      const $ = (id) => document.getElementById(id);
      LF.deckle($("${sid}-leaf"), "${side === "right" ? "left" : "right"}", ${(n * 7) % 31 + 3});
      const tl = gsap.timeline({ paused: true });
      const W = (id, t, d) => LF.write(tl, "#" + id, t, Math.min(2.2, Math.max(1.1, d)));
      // the camera over a plate: point (cx, cy) at the centre of the part of the frame [L, R] it must fill
      const at = (w, h, cx, cy, z, L, R) => {
        const hw = (R - L) / 2, hh = 540;
        cx = w * z <= 2 * hw ? w / 2 : Math.min(Math.max(cx, hw / z), w - hw / z);
        cy = h * z <= 2 * hh ? h / 2 : Math.min(Math.max(cy, hh / z), h - hh / z);
        return { x: L + hw - cx * z, y: hh - cy * z, scale: z };
      };
      tl.set("#${sid} .lf-t, #${sid} .big", { opacity: 0, y: 0 }, 0);
      tl.set(["#${sid}-low", "#${sid}-mid"], { opacity: 0 }, 0);
`

  // ----- the timeline -----
  const tlines = []
  const state = {}
  const first = spec.first ?? Object.keys(plates)[0]
  for (const [k, p] of Object.entries(plates)) {
    const c0 = p.start, [L, R] = VIS[p.mode ?? "leaf"]
    state[k] = [c0[0], c0[1], c0[2], L, R]
    tlines.push(`tl.set("#${sid}-${k}", Object.assign(at(${p.w}, ${p.h}, ${c0[0]}, ${c0[1]}, ${c0[2]}, ${L}, ${R}), { opacity: ${k === first ? 1 : 0} }), 0);`)
    for (const m of p.marks ?? []) {
      if (m.kind === "glow") tlines.push(`tl.set("#${sid}-${m.id}", { opacity: 0, scale: 0.6, transformOrigin: "50% 50%" }, 0);`)
      else if (m.kind === "ink") {
        const band = pyRound(m.box[3] * (m.band ?? 0.35))
        tlines.push(`tl.set("#${sid}-${m.id}-band", { y: ${-band} }, 0); tl.set("#${sid}-${m.id}-all", { opacity: 0 }, 0);`)
        for (const pn of Object.keys(m.parts ?? {})) tlines.push(`tl.set("#${sid}-${m.id}-${pn}", { opacity: 0 }, 0);`)
      } else tlines.push(`tl.set("#${sid}-${m.id}", { strokeDasharray: 1, strokeDashoffset: 1 }, 0);`)
    }
    tlines.push(`tl.set("#${sid}-${k}img", { filter: "saturate(1) brightness(1)" }, 0);`)
  }
  const leafShown = spec.leaf_from_start ?? true
  const leafAway = side === "right" ? LEAF_W + 160 : -900
  tlines.push(`tl.set("#${sid}-lw", { x: ${leafShown ? 0 : leafAway} }, 0);`)
  if (spec.title) {
    tlines.push(`tl.set(["#${sid}-tt1", "#${sid}-tt2"], { opacity: 0, y: 0 }, 0); tl.set("#${sid}-rule", { scaleX: 0 }, 0); tl.set("#${sid}-wash", { opacity: 1 }, 0);`)
    tlines.push(`W("${sid}-tt1", 0.2, 0.9); tl.to("#${sid}-rule", { scaleX: 1, duration: 0.6, ease: "power2.out" }, 0.9);` + (spec.title[1] ? ` W("${sid}-tt2", 1.1, 1.0);` : ""))
    const tend = spec.title_until ?? 3.0
    tlines.push(`tl.to(["#${sid}-tt1", "#${sid}-tt2", "#${sid}-rule"], { opacity: 0, y: -30, duration: 0.6, ease: "power2.in" }, ${tend});`)
    tlines.push(`tl.to("#${sid}-wash", { opacity: 0, duration: 1.0, ease: "sine.inOut" }, ${tend + 0.1});`)
  }
  const sounds = []
  for (const b of spec.beats) {
    const kind = b[0]
    if (kind === "cam") {
      // ['cam', plate, at, duration, [cx, cy, z], ease, mode]
      const [, k, a, d, tgt] = b, ease = b[5] ?? "sine.inOut", mode = b[6]
      const [t0] = T(ck, a), p = plates[k]
      let [, , , L, R] = state[k]
      if (mode) [L, R] = VIS[mode]
      const s = state[k]
      tlines.push(`tl.fromTo("#${sid}-${k}", at(${p.w}, ${p.h}, ${s[0]}, ${s[1]}, ${s[2]}, ${s[3]}, ${s[4]}), ` +
        `Object.assign(at(${p.w}, ${p.h}, ${tgt[0]}, ${tgt[1]}, ${tgt[2]}, ${L}, ${R}), { duration: ${d}, ease: "${ease}", immediateRender: false }), ${f2(t0)});`)
      state[k] = [tgt[0], tgt[1], tgt[2], L, R]
    } else if (kind === "show") {
      // ['show', plate, at, 'fade', from_plate]: every change of picture is a slow cross-fade (never rushed)
      const [, k, a] = b, frm = b[4]
      const [t0] = T(ck, a)
      tlines.push(`tl.to("#${sid}-${k}", { opacity: 1, duration: 1.5, ease: "sine.inOut" }, ${f2(t0 - 0.2)});`)
      if (frm) tlines.push(`tl.to("#${sid}-${frm}", { opacity: 0, duration: 1.5, ease: "sine.inOut" }, ${f2(t0 + 0.2)});`)
    } else if (kind === "glow") {
      // ['glow', mark id, at, mode]  mode: on | off | beat:n
      const [, mid, a, mode] = b
      const [t0] = T(ck, a)
      if (mode === "on") tlines.push(`tl.to("#${sid}-${mid}", { opacity: 1, scale: 1, duration: 0.9, ease: "sine.out" }, ${f2(t0)});`)
      else if (mode === "off") tlines.push(`tl.to("#${sid}-${mid}", { opacity: 0, duration: 0.8 }, ${f2(t0)});`)
      else if (mode.startsWith("beat")) {
        const nb = Number(mode.split(":")[1])
        for (let i = 0; i < nb; i++) {
          const bt = t0 + i * 0.8
          tlines.push(`tl.fromTo("#${sid}-${mid}", { opacity: 0.35, scale: 0.85 }, { opacity: 1, scale: 1.08, duration: 0.14, ease: "power2.out", immediateRender: false }, ${f2(bt)}); tl.to("#${sid}-${mid}", { opacity: 0.35, scale: 0.85, duration: 0.55, ease: "power2.in" }, ${f2(bt + 0.14)});`)
        }
      }
    } else if (kind === "ink") {
      // ['ink', mark id, at, 'on'|'off', part = 'all']
      const [, mid, a, mode] = b, part = b[4] ?? "all"
      const [t0] = T(ck, a)
      tlines.push(`tl.to("#${sid}-${mid}-${part}", { opacity: ${mode === "on" ? 1 : 0}, duration: ${mode === "on" ? "1.0" : "0.8"}, ease: "sine.inOut" }, ${f2(t0)});`)
    } else if (kind === "wave") {
      // ['wave', ink mark id, at, 'down'|'up', count, seconds each]: light travels along the drawn lines
      const [, mid, a, way, cnt, d] = b
      const [t0] = T(ck, a)
      const m = Object.values(plates).flatMap((pp) => pp.marks ?? []).find((mm) => mm.id === mid)
      const bh = m.box[3], band = pyRound(bh * (m.band ?? 0.35))
      const [y0, y1] = way === "down" ? [-band, bh] : [bh, -band]
      for (let i = 0; i < cnt; i++) tlines.push(`tl.fromTo("#${sid}-${mid}-band", { y: ${y0} }, { y: ${y1}, duration: ${d}, ease: "none", immediateRender: false }, ${f2(t0 + i * d * 0.62)});`)
    } else if (kind === "ring") {
      const [, mid, a] = b
      const [t0] = T(ck, a)
      tlines.push(`tl.set("#${sid}-${mid}", { opacity: 1 }, ${f2(t0)}); LF.draw(tl, "#${sid}-${mid}", ${f2(t0)}, 0.8, "power2.out");`)
    } else if (kind === "ringoff") {
      const [, mid, a] = b
      const [t0] = T(ck, a)
      tlines.push(`tl.to("#${sid}-${mid}", { opacity: 0, duration: 0.6 }, ${f2(t0)});`)
    } else if (kind === "filter") {
      // ['filter', plate, at, css filter, seconds]
      const [, k, a, css, d] = b
      const [t0] = T(ck, a)
      tlines.push(`tl.to("#${sid}-${k}img", { filter: "${css}", duration: ${Math.max(d, 0.01)}, ease: "sine.inOut" }, ${f2(t0)});`)
    } else if (kind === "stamp") {
      const [, stid, , a, , rot] = b, until = b[8]
      const [t0] = T(ck, a)
      tlines.push(`tl.set("#${sid}-${stid}", { opacity: 0 }, 0); LF.stamp(tl, "#${sid}-${stid}", ${f2(t0)}, ${rot});`)
      sounds.push([pyRound(t0 + 0.2, 2), "click-soft", 0.4])
      if (until) tlines.push(`tl.to("#${sid}-${stid}", { opacity: 0, duration: 0.5 }, ${f2(T(new Clock(chapter, n), until)[0] - 0.45)});`)
    } else if (kind === "drain") {
      const [, k, a, amt] = b
      const [t0] = T(ck, a)
      tlines.push(`tl.to("#${sid}-${k}img", { filter: "saturate(${amt}) brightness(1)", duration: 2.0, ease: "sine.inOut" }, ${f2(t0)});`)
    } else if (kind === "leafout") {
      const [t0] = T(ck, b[1])
      tlines.push(`tl.to("#${sid}-lw", { x: ${leafAway}, duration: 1.3, ease: "sine.inOut" }, ${f2(t0)});`)
    } else if (kind === "leafin") {
      const [t0] = T(ck, b[1])
      tlines.push(`tl.to("#${sid}-lw", { x: 0, duration: 1.3, ease: "sine.out" }, ${f2(t0)});`)
    } else if (kind === "dim") {
      // ['dim', 'low'|'mid', at, on]
      const [, which, a, on] = b
      const [t0] = T(ck, a)
      tlines.push(`tl.to("#${sid}-${which}", { opacity: ${on ? 1 : 0}, duration: 1.2, ease: "sine.inOut" }, ${f2(t0)});`)
    } else if (kind === "sound") {
      const [, a, name, vol] = b
      const [t0] = T(ck, a)
      sounds.push([pyRound(t0, 2), name, vol])
    } else if (kind !== "leaf" && kind !== "full") throw new Error(`scene ${n}: no such beat: ${kind}`)
  }

  // writing and lifting the leaf's lines and the full-frame lines (after the beats, so the clock order holds)
  const ck2 = new Clock(chapter, n)
  for (const [entries, kind] of [[leafLines, "leaf"], [fullLines, "full"]]) {
    ck2.i = 0
    let tm = entries.map(([lid, a, grp]) => [lid, T(ck2, a), grp])
    // never rushed (owner): a page's last line stays whole at least 1.4 s before the page clears; if the voice has already
    // moved on, the next page's writing waits (up to 1.2 s) rather than pushing the last line away
    const wd = (a, e) => Math.max(1.1, Math.min(2.0, (e - a) * 1.2))
    let shift = 0, prevG = null, prevEnd = null
    const out = []
    for (const [lid, [a, e], grp] of tm) {
      if (grp !== prevG) {
        shift = 0
        if (prevEnd !== null) shift = Math.max(0, Math.min(1.2, prevEnd + 1.4 + 0.8 - a))
        prevG = grp
      }
      const a2 = a + shift, e2 = e + shift
      out.push([lid, [a2, e2], grp])
      prevEnd = a2 + wd(a2, e2)
    }
    tm = out
    const gstart = new Map()
    for (const [, [a], grp] of tm) if (!gstart.has(grp)) gstart.set(grp, a)
    const seen = new Map()
    for (const [lid, [a, e], grp] of tm) {
      const d = Math.max(1.1, Math.min(2.0, (e - a) * 1.2))
      tlines.push(`W("${lid}", ${f2(a)}, ${f2(d)});`)
      // signalling (lecture skill): the line being said is lit; the body lines already said settle back a little
      if (kind === "leaf" && spec.signal) {
        const prev = (seen.get(grp) ?? []).filter((p) => BODY.has(p))
        if (prev.length) tlines.push(`tl.to(${pyList(prev.map((p) => "#" + p))}, { opacity: 0.86, duration: 0.5 }, ${f2(a)});`)
      }
      if (!seen.has(grp)) seen.set(grp, [])
      seen.get(grp).push(lid)
    }
    const groupsIds = new Map()
    for (const [lid, , grp] of tm) {
      if (!groupsIds.has(grp)) groupsIds.set(grp, [])
      groupsIds.get(grp).push(lid)
    }
    const src = kind === "leaf" ? groups : fulls
    for (const [gi, ids] of groupsIds) {
      const g = src[gi - 1]
      const until = kind === "leaf" ? g[2] ?? null : g[3] ?? null
      let tLift
      if (until === null || until === undefined) {
        const nxt = gstart.get(gi + 1)
        if (nxt === undefined) continue
        tLift = nxt - 0.85
      } else tLift = typeof until === "number" ? until : T(new Clock(chapter, n), until)[0]
      tlines.push(`LF.lift(tl, ${pyList(ids.map((i) => "#" + i))}, ${f2(tLift)});`)
    }
  }
  for (const [xid, ph] of strikes) {
    const ts = T(new Clock(chapter, n), ph)[0]
    tlines.push(`tl.set("#${xid}", { scaleX: 0 }, 0); tl.to("#${xid}", { scaleX: 1, duration: 0.45, ease: "power2.inOut" }, ${f2(ts)});`)
  }
  tlines.push(...(X.js ?? []))
  sounds.push(...(X.sounds ?? []))
  tlines.push(`tl.set({}, {}, ${f2(dur)});`)
  html += tlines.map((l) => "      " + l).join("\n") + `
      window.__timelines = window.__timelines || {};
      window.__timelines["scene-${two(n)}"] = tl;
    })();
  </script>
</template>
`
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1])
  const counts = new Map()
  for (const i of ids) counts.set(i, (counts.get(i) ?? 0) + 1)
  const dup = [...counts].filter(([, c]) => c > 1).map(([i]) => i).sort()
  if (dup.length) throw new Error(`scene ${n}: the same id is used twice: ${dup.join(", ")}`)
  const folder = path.join(out ?? path.join(chapter, "compositions"), `scene-${two(n)}`)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, "scene.html"), html)
  fs.writeFileSync(path.join(folder, "sounds.json"), JSON.stringify(sounds.map(([at, sound, volume]) => ({ at, sound, volume })), null, 1))
  return dur
}
