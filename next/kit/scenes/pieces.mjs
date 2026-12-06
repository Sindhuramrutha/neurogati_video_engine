// The pieces a scene's designed graphics are made of, in the course's own hand: words written in, lines drawn on, the path
// with medallions, a strip of paper under a full picture, a full sheet, a tag with its leader, a ring round a part.
// Each returns html (and the timeline lines that move it) for a spec's `extra(K)`, which returns
// { plate: {key: html}, over: html, leaf: html, css: string, js: [lines], sounds: [[t, name, volume]] }.
// Carried over from Chapter 2 of Demystifying-the-Brain (plan/gen/kit.py, kit2.py, kit3.py, section_1.py, 1 Dec).
import fs from "node:fs"
import path from "node:path"
import { pyRound, f2, f0, pyList } from "./clock.mjs"

/** Width and height of a picture file (png, jpeg, webp, gif), read from its header. */
export function imageSize(file) {
  const b = fs.readFileSync(file)
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)]
  if (b.toString("ascii", 0, 3) === "GIF") return [b.readUInt16LE(6), b.readUInt16LE(8)]
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16)
    if (kind === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
    if (kind === "VP8L") { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)] }
    return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i < b.length) {
      if (b[i] !== 0xff) { i++; continue }
      const m = b[i + 1], len = b.readUInt16BE(i + 2)
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]
      i += 2 + len
    }
  }
  throw new Error(`not a picture I can measure: ${file}`)
}

export function pieces(chapter, look) {
  const { ink: INK, gold: GOLD, red: RED, blue: BLUE, pale: PALE, ngold: NGOLD } = look
  const FONTS = { play: `'${look.head}', Georgia, serif`, head: `'${look.head}', Georgia, serif`, gar: `'${look.body}', Georgia, serif`, body: `'${look.body}', Georgia, serif` }
  const FF = { play: `'${look.head}',Georgia,serif`, head: `'${look.head}',Georgia,serif`, gar: `'${look.body}',Georgia,serif`, body: `'${look.body}',Georgia,serif` }
  const isHead = (fam) => fam === "play" || fam === "head"
  const two = (n) => String(n).padStart(2, "0")
  const asset = (n, f) => `compositions/scene-${two(n)}/assets/${f}`
  const cueOf = (K, a) => (typeof a === "number" ? a : Array.isArray(a) ? K.t(a[0], a[1]) : K.t(a))

  // ---------------- plates ----------------
  /** A picture the camera moves over: start [cx, cy, zoom] in its pixels (or, with frac: true, fractions of it).
   *  mode 'leaf' (the part of the frame beside the leaf) or 'full' (the whole frame, the leaf away). */
  function plate(n, src, start = [0.5, 0.5, 0.9], { marks = [], mode, frac = false } = {}) {
    const [w, h] = imageSize(path.join(chapter, "compositions", `scene-${two(n)}`, "assets", src))
    return { src, w, h, start, marks: [...marks], ...(mode ? { mode } : {}), ...(frac ? { frac: true } : {}) }
  }
  const plateFull = (n, src, start, opts = {}) => plate(n, src, start, { ...opts, mode: "full" })

  // ---------------- small pieces ----------------
  /** A line of text; x is its left edge (align left), centre (center) or right edge (right). */
  function txt(id, x, y, text, { size = 46, fam = "gar", italic = true, col = INK, weight = 400, align = "left", extra = "" } = {}) {
    const tx = { left: "0", center: "-50%", right: "-100%" }[align]
    return `<div id="${id}" style="position:absolute;left:${x}px;top:${y}px;transform:translateX(${tx});white-space:nowrap;` +
      `font-family:${FONTS[fam]};font-size:${size}px;font-style:${italic ? "italic" : "normal"};font-weight:${weight};` +
      `color:${col};line-height:1.15;${extra}">${text}</div>`
  }
  const svg = (w, h, inner, id = "", style = "") =>
    `<svg ${id ? `id="${id}"` : ""} viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="position:absolute;left:0;top:0;overflow:visible;${style}">${inner}</svg>`
  const pathEl = (id, d, { col = GOLD, w = 4, dash = "", cap = "round", op = 1 } = {}) =>
    `<path id="${id}" d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="${cap}" stroke-linejoin="round" opacity="${op}"${dash ? ` stroke-dasharray="${dash}"` : ""} pathLength="1"/>`
  const hide = (ids) => `tl.set(${pyList(ids.map((i) => "#" + i))}, { opacity: 0 }, 0);`
  const write = (id, t, d = 0.9) => `W("${id}", ${f2(t)}, ${f2(d)});`
  const fade = (id, t, d = 1.1, to = 1) => `tl.to("#${id}", { opacity: ${to}, duration: ${d}, ease: "sine.inOut" }, ${f2(t)});`
  const draw = (id, t, d = 1.0, ease = "power1.inOut") => `tl.set("#${id}", { opacity: 1 }, ${f2(t)}); LF.draw(tl, "#${id}", ${f2(t)}, ${f2(d)}, "${ease}");`
  const pop = (id, t, d = 1.0) =>
    `tl.fromTo("#${id}", { opacity: 0, scale: 0.88, transformOrigin: "50% 50%" }, { opacity: 1, scale: 1, duration: ${d}, ease: "sine.out", immediateRender: false }, ${f2(t)});`
  /** Moves an element along an SVG path (its centre on the line). */
  const along = (id, pathId, t, d, { ease = "power1.inOut", start = 0, end = 1 } = {}) =>
    `tl.set("#${id}", { opacity: 1 }, ${f2(t)}); tl.fromTo("#${id}", { motionPath: { path: "#${pathId}", align: "#${pathId}", alignOrigin: [0.5, 0.5], start: ${start}, end: ${start} } }, ` +
    `{ motionPath: { path: "#${pathId}", align: "#${pathId}", alignOrigin: [0.5, 0.5], start: ${start}, end: ${end} }, duration: ${d}, ease: "${ease}", immediateRender: false }, ${f2(t)});`
  const dot = (id, r, col, glow) =>
    `<div id="${id}" style="position:absolute;left:0;top:0;width:${2 * r}px;height:${2 * r}px;border-radius:50%;background:${col};${glow ? `box-shadow:0 0 ${r}px ${Math.floor(r / 2)}px ${glow};` : ""}"></div>`
  function arrowhead(id, tip, frm, col, size = 22) {
    const dx = tip[0] - frm[0], dy = tip[1] - frm[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L
    const bx = tip[0] - ux * size, by = tip[1] - uy * size, px = -uy * size * 0.55, py = ux * size * 0.55
    return `<path id="${id}" d="M ${tip[0].toFixed(1)} ${tip[1].toFixed(1)} L ${(bx + px).toFixed(1)} ${(by + py).toFixed(1)} L ${(bx - px).toFixed(1)} ${(by - py).toFixed(1)} Z" fill="${col}"/>`
  }
  /** A picture placed on the page (its height follows its width). */
  const img = (n, id, f, x, y, w, extra = "") =>
    `<img id="${id}" src="${asset(n, f)}" alt="" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:auto;right:auto;bottom:auto;${extra}">`

  // ---------------- colours in a line ----------------
  const R = (s) => `<span class="lf-red">${s}</span>`
  const G = (s) => `<span class="lf-gold">${s}</span>`
  const B = (s) => `<span class="lf-blue">${s}</span>`
  const C = (s, c) => `<span style="color:${c};font-weight:600">${s}</span>`

  // ---------------- the leaf ----------------
  /** A leaf page: one heading, the book's sentences as a paragraph, at most a closing line or two.
   *  body: [[text, cue]]; close: [[text, cue, colour]]. Use it as a beat. */
  function page(head, cue, body, close = [], opts) {
    const lines = [[head, "h", null, cue], ...body.map(([t, p]) => [t, "b", null, p]), ...close.map(([t, p, c]) => [t, "k", c, p])]
    return ["leaf", lines, null, opts ?? {}]
  }

  // ---------------- words, tags, leaders ----------------
  /** Words set into a picture's own quiet space, at full contrast. lines: [[html, px, 'play'|'gar', colour, cue]]; x the
   *  left edge (or the centre with align 'center'); on 'dark' cream type with a dark halo, on 'light' ink with a cream one.
   *  Returns [html, js]. */
  function words(K, id, x, y, lines, { align = "left", on = "dark" } = {}) {
    const halo = on === "dark"
      ? "text-shadow:0 2px 3px rgba(0,0,0,.8),0 0 18px rgba(0,0,0,.65),0 0 36px rgba(0,0,0,.45);"
      : "text-shadow:0 0 3px rgba(251,244,226,1),0 0 14px rgba(251,244,226,.95),0 0 30px rgba(251,244,226,.8);"
    const rows = [], js = []
    let yy = y
    lines.forEach(([html, px, fam, col, at], j) => {
      const tr = align === "center" ? "translate:-50% 0;" : ""
      rows.push(`<div id="${id}${j}" style="position:absolute;left:${x}px;top:${yy}px;${tr}white-space:nowrap;font-family:${FF[fam]};font-size:${px}px;` +
        `font-style:${isHead(fam) ? "normal" : "italic"};font-weight:${isHead(fam) ? 400 : 500};color:${col};line-height:1.12;${halo}">${html}</div>`)
      js.push(`tl.set("#${id}${j}", { opacity: 0 }, 0); W("${id}${j}", ${f2(cueOf(K, at))}, ${f2(Math.min(1.6, 0.035 * html.length + 0.4))});`)
      yy += pyRound(px * 1.22)
    })
    return [rows.join(""), js]
  }
  /** A tag naming a part of a picture (centred on x, y); tagCss(sid) once in the scene's css. */
  const tag = (id, x, y, html, { size = 56, col = INK, bold = true, italic = true, fam = "gar", pad = "10px 30px", bg = "#FBF4E2" } = {}) =>
    `<div id="${id}" class="tg" style="left:${x}px;top:${y}px;font-family:${FF[fam]};font-size:${size}px;color:${col};` +
    `font-style:${italic ? "italic" : "normal"};font-weight:${bold ? 600 : 400};padding:${pad};background:${bg}">${html}</div>`
  const tagCss = (sid) => `#${sid} .tg { position:absolute; translate:-50% -50%; white-space:nowrap; line-height:1.15; border-radius:8px; text-align:center;` +
    ` box-shadow:0 8px 22px rgba(40,25,10,.45); border:2px solid rgba(43,30,20,.55); z-index:6; }` +
    `#${sid} .tg small { display:block; font-size:.74em; font-weight:400; }`
  const showTag = (id, t0, d = 1.1) =>
    `tl.fromTo("#${id}", { opacity: 0, scale: 0.94, y: 14 }, { opacity: 1, scale: 1, y: 0, duration: ${d}, ease: "sine.out", immediateRender: false }, ${f2(t0)});`
  /** A leader from a tag's edge (a) to the exact part it names (b), measured on the picture: svg elements. */
  const lead = (id, a, b, col = INK, w = 5) =>
    `<path id="${id}" d="M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}" stroke="#FBF4E2" stroke-width="${w + 6}" fill="none" stroke-linecap="round" pathLength="1" opacity=".9"/>` +
    `<path id="${id}i" d="M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}" stroke="${col}" stroke-width="${w}" fill="none" stroke-linecap="round" pathLength="1"/>` +
    `<circle id="${id}d" cx="${b[0]}" cy="${b[1]}" r="${w + 5}" fill="${col}" stroke="#FBF4E2" stroke-width="4"/>`
  const showLead = (id, t0, d = 1.0) =>
    `tl.set(["#${id}", "#${id}i"], { opacity: 1, strokeDasharray: 1, strokeDashoffset: 1 }, ${f2(t0)}); ` +
    `tl.to(["#${id}", "#${id}i"], { strokeDashoffset: 0, duration: ${d}, ease: "power1.out" }, ${f2(t0)}); ` +
    `tl.fromTo("#${id}d", { opacity: 0, scale: 0, transformOrigin: "50% 50%" }, { opacity: 1, scale: 1, duration: 0.7, ease: "sine.out", immediateRender: false }, ${f2(t0 + d - 0.2)});`
  const hideLead = (id) => `tl.set(["#${id}", "#${id}i", "#${id}d"], { opacity: 0 }, 0);`
  /** A soft ring round a part of a figure: a cream underlay so it reads on line art, the coloured line over it (svg). */
  const ring = (id, cx, cy, rx, ry, rot = 0, col = "#C9962E", w = 6) =>
    `<ellipse id="${id}u" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${cx} ${cy})" fill="none" stroke="#FBF4E2" stroke-width="${w + 6}" opacity=".85" pathLength="1"/>` +
    `<ellipse id="${id}" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${cx} ${cy})" fill="none" stroke="${col}" stroke-width="${w}" pathLength="1"/>`
  const showRing = (id, t0, d = 1.4) =>
    `tl.set(["#${id}u", "#${id}"], { opacity: 1 }, ${f2(t0)}); LF.draw(tl, "#${id}u", ${f2(t0)}, ${f2(d)}, "sine.inOut"); LF.draw(tl, "#${id}", ${f2(t0)}, ${f2(d)}, "sine.inOut");`
  const hideRing = (id) => `tl.set(["#${id}u", "#${id}"], { strokeDasharray: 1, strokeDashoffset: 1, opacity: 0 }, 0);`

  // ---------------- curves ----------------
  /** Points along a cubic Bézier. */
  function bez(p0, c1, c2, p3, n = 14) {
    const out = []
    for (let i = 0; i <= n; i++) {
      const u = i / n, a = (1 - u) ** 3, b = 3 * u * (1 - u) ** 2, c = 3 * u * u * (1 - u), d = u ** 3
      out.push([pyRound(a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0], 1), pyRound(a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1], 1)])
    }
    return out
  }
  /** An svg circle travelling through points (a signal along a path). */
  function travel(id, pts, t0, d) {
    const step = d / (pts.length - 1)
    const kf = pts.slice(1).map(([x, y]) => `{ attr: { cx: ${x}, cy: ${y} }, duration: ${step.toFixed(3)}, ease: "none" }`).join(", ")
    return `tl.set("#${id}", { attr: { cx: ${pts[0][0]}, cy: ${pts[0][1]} }, opacity: 1 }, ${f2(t0)}); tl.to("#${id}", { keyframes: [${kf}] }, ${f2(t0)}); tl.set("#${id}", { opacity: 0 }, ${f2(t0 + d)});`
  }
  /** A smooth path through points. */
  function smooth(pts) {
    let d = `M ${f0(pts[0][0])} ${f0(pts[0][1])}`
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2
      d += ` Q ${f0(pts[i][0])} ${f0(pts[i][1])} ${f0(mx)} ${f0(my)}`
    }
    return d + ` L ${f0(pts.at(-1)[0])} ${f0(pts.at(-1)[1])}`
  }

  // ---------------- forms over the scene ----------------
  /** The path with medallions (Chapter 1 scene 2's motif, which the owner liked): a torn sheet slides over the frame; an
   *  ink road is drawn station by station; at each a round painted medallion opens and its word is written under the road.
   *  stations: [{img, label, col, at, sub, empty, size, subsize}]; head: [[text, px, colour, cue, 'gar'|'play']]. */
  function medpath(K, name, stations, tIn, { tOut = null, head = [], yRoad = 800, x0 = 150, x1 = 1770, r = null, scene = null, headY = 70 } = {}) {
    const sid = K.sid, n = stations.length, P = `${sid}-${name}`
    // the medallions as large as the road allows (1 Dec: at 96 px they read as small things on an empty page): up to 150,
    // never touching their neighbours
    r = r ?? Math.max(80, Math.min(150, Math.floor(((x1 - x0) / Math.max(1, n - 1)) * 0.42)))
    scene = scene ?? K.n
    const xs = stations.map((_, i) => x0 + ((x1 - x0) * i) / Math.max(1, n - 1))
    const ys = stations.map((_, i) => yRoad + (i % 2 ? -24 : 22))
    const pts = [[-20, yRoad], ...xs.map((x, i) => [x, ys[i]]), [1960, yRoad - 10]]
    const segs = []
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = (bx - ax) * 0.45
      segs.push([`M ${f0(ax)} ${f0(ay)}`, `C ${f0(ax + dx)} ${f0(ay)}, ${f0(bx - dx)} ${f0(by)}, ${f0(bx)} ${f0(by)}`])
    }
    const whole = segs[0][0] + " " + segs.map(([, c]) => c).join(" ")
    const sv = ['<g fill="none" stroke-linecap="round">', `<path id="${P}-pencil" d="${whole}" stroke="rgba(120,100,70,.45)" stroke-width="3" stroke-dasharray="14 12"/>`]
    segs.forEach(([m, c], i) => sv.push(`<path id="${P}-k${i}" pathLength="1" d="${m} ${c}" stroke="${INK}" stroke-width="6"/>`))
    const stem = r + 70
    stations.forEach((s, i) => {
      const x = xs[i], y = ys[i]
      sv.push(`<path id="${P}-st${i}" pathLength="1" d="M ${f0(x)} ${f0(y - 26)} L ${f0(x)} ${f0(y - stem + r - 4)}" stroke="${INK}" stroke-width="3" stroke-opacity=".55"/>`)
      sv.push(`<circle id="${P}-o${i}" cx="${f0(x)}" cy="${f0(y - stem - 8)}" r="${r + 4}" pathLength="1" fill="none" stroke="${INK}" stroke-width="4" stroke-opacity=".7"${s.empty ? ' stroke-dasharray="0.03 0.025"' : ""}/>`)
    })
    sv.push("</g>")
    stations.forEach((s, i) => sv.push(`<circle id="${P}-d${i}" cx="${f0(xs[i])}" cy="${f0(ys[i])}" r="0" fill="${s.col ?? GOLD}" stroke="${INK}" stroke-width="3"/>`))
    const h = [`<svg viewBox="0 0 1920 1080" width="1920" height="1080" style="position:absolute;left:0;top:0;overflow:visible">${sv.join("")}</svg>`]
    const w = Math.trunc((x1 - x0) / Math.max(1, n - 1)) + 40
    stations.forEach((s, i) => {
      const x = xs[i], y = ys[i], cy = y - stem - 8
      if (s.empty) h.push(`<div id="${P}-v${i}" class="mp-q" style="left:${f0(x - r)}px;top:${f0(cy - r)}px;width:${2 * r}px;height:${2 * r}px;line-height:${2 * r}px;font-size:${Math.trunc(r * 1.3)}px">?</div>`)
      else h.push(`<div id="${P}-v${i}" class="mp-v" style="left:${f0(x - r)}px;top:${f0(cy - r)}px;width:${2 * r}px;height:${2 * r}px"><img src="${asset(scene, s.img)}" alt=""></div>`)
      const sz = s.size ?? 52
      h.push(`<div id="${P}-a${i}" class="mp-l" style="left:${f0(x - w / 2)}px;width:${w}px;top:${f0(y + 44)}px;font-size:${sz}px;color:${s.col ?? GOLD};font-weight:600">${s.label}</div>`)
      if (s.sub) h.push(`<div id="${P}-b${i}" class="mp-l" style="left:${f0(x - w / 2)}px;width:${w}px;top:${f0(y + 44 + sz * 1.2)}px;font-size:${s.subsize ?? 42}px;color:${INK};opacity:.9">${s.sub}</div>`)
    })
    let hy = headY
    head.forEach(([text, px, col, , fam = "gar"], j) => {
      h.push(`<div id="${P}-h${j}" class="mp-h" style="top:${hy}px;font-family:${FF[fam]};font-style:${isHead(fam) ? "normal" : "italic"};font-size:${px}px;color:${col}">${text}</div>`)
      hy += pyRound(px * 1.3)
    })
    const over = `<div id="${P}-w" style="position:absolute;inset:0;will-change:transform">` +
      `<div style="position:absolute;left:-130px;top:0;width:90px;height:1080px;background:linear-gradient(to right, rgba(25,15,8,0), rgba(25,15,8,.38))"></div>` +
      `<div id="${P}" class="lf-leaf lf-cream" style="left:-40px;top:0;width:2000px;height:1080px"><div style="position:absolute;left:40px;top:0;width:1920px;height:1080px">${h.join("")}</div></div></div>`
    const css = `#${sid} .mp-v { position:absolute; border-radius:50%; overflow:hidden; box-shadow:0 6px 18px rgba(60,40,15,.28); }` +
      `#${sid} .mp-v img { width:100%; height:100%; display:block; }` +
      `#${sid} .mp-q { position:absolute; text-align:center; font-family:"${look.head}",Georgia,serif; color:${GOLD}; }` +
      `#${sid} .mp-l { position:absolute; text-align:center; white-space:nowrap; font-family:"${look.body}",Georgia,serif; font-style:italic; line-height:1.15; }` +
      `#${sid} .mp-h { position:absolute; left:0; width:1920px; text-align:center; white-space:nowrap; line-height:1.15; }`
    const t0 = cueOf(K, tIn)
    const js = [`LF.deckle($("${P}"), "left", ${(K.n * 5) % 17 + 2}, 0.5);`, `tl.set("#${P}-w", { x: 2240 }, 0);`,
      `tl.set("#${P} path[id*=-k], #${P} path[id*=-st], #${P} circle[id^=${P}-o]", { strokeDasharray: 1, strokeDashoffset: 1 }, 0);`,
      `tl.set("#${P}-pencil", { opacity: 0 }, 0);`, `tl.set("#${P} .mp-v, #${P} .mp-q", { clipPath: "circle(0% at 50% 50%)" }, 0);`,
      `tl.set("#${P} .mp-l, #${P} .mp-h", { opacity: 0, y: 0 }, 0);`,
      `tl.to("#${P}-w", { x: 0, duration: 1.5, ease: "sine.inOut" }, ${f2(t0)});`, `tl.to("#${P}-pencil", { opacity: 1, duration: 0.8 }, ${f2(t0 + 0.8)});`]
    stations.forEach((s, i) => { if (s.empty) js.push(`tl.set("#${P}-o${i}", { strokeDasharray: "0.03 0.025", strokeDashoffset: 0, opacity: 0 }, 0);`) })
    let prev = t0 + 1.0
    stations.forEach((s, i) => {
      const t = Math.max(cueOf(K, s.at), prev + 0.35), d = Math.min(1.0, Math.max(0.3, t - prev - 0.05))
      js.push(`LF.draw(tl, "#${P}-k${i}", ${f2(t - d)}, ${f2(d)}, "power1.inOut");`)
      js.push(`tl.fromTo("#${P}-d${i}", { attr: { r: 0 } }, { attr: { r: 18 }, duration: 0.9, ease: "sine.out", immediateRender: false }, ${f2(t)});`)
      js.push(`LF.draw(tl, "#${P}-st${i}", ${f2(t)}, 0.35, "power1.out");`)
      js.push(`tl.fromTo("#${P}-v${i}", { clipPath: "circle(0% at 50% 50%)" }, { clipPath: "circle(50% at 50% 50%)", duration: 1.2, ease: "sine.out", immediateRender: false }, ${f2(t + 0.3)});`)
      if (s.empty) js.push(`tl.to("#${P}-o${i}", { opacity: 1, duration: 1.1 }, ${f2(t + 0.45)});`)
      else js.push(`LF.draw(tl, "#${P}-o${i}", ${f2(t + 0.45)}, 0.6, "power1.inOut");`)
      js.push(`W("${P}-a${i}", ${f2(t + 0.2)}, 0.6);`)
      if (s.sub) js.push(`W("${P}-b${i}", ${f2(t + 0.7)}, 0.7);`)
      prev = t
    })
    js.push(`LF.draw(tl, "#${P}-k${n}", ${f2(prev + 0.6)}, 1.6, "sine.out");`)
    head.forEach(([text, , , at], j) => js.push(`W("${P}-h${j}", ${f2(cueOf(K, at))}, ${f2(Math.min(1.8, 0.035 * text.length + 0.4))});`))
    if (tOut !== null) js.push(`tl.to("#${P}-w", { x: -2100, duration: 1.5, ease: "sine.inOut" }, ${f2(cueOf(K, tOut))});`)
    return { over, css, js, xs, ys }
  }

  /** A torn strip of paper rising at the foot of a full-frame picture. lines: [[html, cue, px, colour, 'gar'|'play']],
   *  centred, written as they are said. Keep what is above it clear of words. */
  function strip(K, name, lines, tIn, { tOut = null, h = null } = {}) {
    const sid = K.sid, P = `${sid}-${name}`
    const hh = h ?? 70 + lines.reduce((a, l) => a + pyRound(l[2] * 1.28), 0) + 30
    const y = 1080 - hh
    const rows = []
    let yy = 50
    lines.forEach(([html, , px, col, fam = "gar"], j) => {
      rows.push(`<div id="${P}-l${j}" class="st-l" style="top:${yy}px;font-family:${FF[fam]};font-style:${isHead(fam) ? "normal" : "italic"};font-size:${px}px;color:${col}">${html}</div>`)
      yy += pyRound(px * 1.28)
    })
    const over = `<div id="${P}" class="lf-leaf lf-cream st" style="left:0;top:${y}px;width:1920px;height:${hh + 40}px">${rows.join("")}</div>`
    const css = `#${sid} .st { box-shadow:0 -10px 30px rgba(30,20,10,.45); z-index:7; }` +
      `#${sid} .st-l { position:absolute; left:0; width:1920px; text-align:center; white-space:nowrap; line-height:1.15; }`
    const js = [`LF.deckle($("${P}"), "top", ${name.length * 7 + 3}, 1.6);`, `tl.set("#${P}", { y: ${hh + 80} }, 0); tl.set("#${P} .st-l", { opacity: 0 }, 0);`,
      `tl.to("#${P}", { y: 0, duration: 1.2, ease: "sine.out" }, ${f2(cueOf(K, tIn))});`]
    lines.forEach(([html, at], j) => js.push(`W("${P}-l${j}", ${f2(cueOf(K, at))}, ${f2(Math.min(1.8, 0.03 * html.length + 0.5))});`))
    if (tOut !== null) js.push(`tl.to("#${P}", { y: ${hh + 80}, duration: 1.1, ease: "sine.inOut" }, ${f2(cueOf(K, tOut))});`)
    return { over, css, js }
  }

  /** A full sheet over the frame, for one statement, a question, or a portrait with its words. lines: [[html, cue, px,
   *  colour, 'gar'|'play', x centre]] stacked down the page; pic: [src, x, y, w] a framed print on it. */
  function sheet(K, name, lines, tIn, { tOut = null, pic = null, top = null, ground = "cream" } = {}) {
    const sid = K.sid, P = `${sid}-${name}`
    const total = lines.reduce((a, l) => a + pyRound(l[2] * 1.32), 0)
    let yy = top ?? pyRound((1080 - total) / 2 - 10)
    const rows = []
    lines.forEach(([html, , px, col, fam = "gar", xc = 960], j) => {
      const bw = 2 * Math.min(xc, 1920 - xc) - 60
      rows.push(`<div id="${P}-l${j}" class="sh-l" style="left:${xc - Math.floor(bw / 2)}px;width:${bw}px;top:${yy}px;font-family:${FF[fam]};font-style:${isHead(fam) ? "normal" : "italic"};font-size:${px}px;color:${col}">${html}</div>`)
      yy += pyRound(px * 1.32)
    })
    let pich = ""
    if (pic) {
      const [src, x, y, w] = pic
      pich = `<div id="${P}-pic" style="position:absolute;left:${x - 16}px;top:${y - 16}px;padding:16px;background:#FBF6EA;box-shadow:0 14px 30px rgba(40,25,10,.45)">` +
        `<img src="${src}" alt="" style="display:block;width:${w}px;height:auto"></div>`
    }
    const over = `<div id="${P}w" style="position:absolute;inset:0;will-change:transform;z-index:8">` +
      `<div style="position:absolute;left:-130px;top:0;width:90px;height:1080px;background:linear-gradient(to right, rgba(25,15,8,0), rgba(25,15,8,.38))"></div>` +
      `<div id="${P}" class="lf-leaf lf-${ground}" style="left:-40px;top:0;width:2000px;height:1080px"><div style="position:absolute;left:40px;top:0;width:1920px;height:1080px">${pich}${rows.join("")}</div></div></div>`
    const css = `#${sid} .sh-l { position:absolute; text-align:center; white-space:nowrap; line-height:1.15; }`
    const t0 = cueOf(K, tIn)
    const js = [`LF.deckle($("${P}"), "left", ${name.length * 5 + 2}, 0.5);`, `tl.set("#${P}w", { x: 2240 }, 0); tl.set("#${P} .sh-l", { opacity: 0 }, 0);`,
      `tl.to("#${P}w", { x: 0, duration: 1.5, ease: "sine.inOut" }, ${f2(t0)});`]
    if (pic) js.push(`tl.fromTo("#${P}-pic", { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 1.2, ease: "sine.out", immediateRender: false }, ${f2(t0 + 1.0)});`)
    lines.forEach(([html, at], j) => js.push(`W("${P}-l${j}", ${f2(cueOf(K, at))}, ${f2(Math.min(1.8, 0.03 * html.length + 0.5))});`))
    if (tOut !== null) js.push(`tl.to("#${P}w", { x: -2100, duration: 1.5, ease: "sine.inOut" }, ${f2(cueOf(K, tOut))});`)
    return { over, css, js }
  }
  /** Puts html inside a sheet's page (after its own lines). */
  function inset(sh, html) {
    const k = sh.over.lastIndexOf("</div></div></div>")
    sh.over = sh.over.slice(0, k) + html + sh.over.slice(k)
    return sh
  }

  /** A specimen card (a short definition or comparison, framed like a museum label). lines: [[html, px, 'play'|'gar',
   *  colour, cue]]. specCss(sid) once in the scene's css. Returns [html, js]. */
  function specCard(K, id, x, top, lines) {
    const rows = lines.map(([html, px, fam, col], j) =>
      `<div id="${id}${j}" style="font-family:${FF[fam]};font-style:${isHead(fam) ? "normal" : "italic"};font-size:${px}px;color:${col};line-height:1.15;white-space:nowrap">${html}</div>`).join("")
    return [`<div id="${id}" class="spec" style="left:${x}px;top:${top}px">${rows}</div>`,
      [`tl.set("#${id}", { opacity: 0 }, 0); tl.set(${pyList(lines.map((_, j) => "#" + id + j))}, { opacity: 0 }, 0);`,
        `tl.fromTo("#${id}", { opacity: 0, y: -20, rotation: -1 }, { opacity: 1, y: 0, rotation: -1, duration: 1.1, ease: "sine.out", immediateRender: false }, ${f2(cueOf(K, lines[0][4]) - 0.7)});`,
        ...lines.map(([html, , , , at], j) => `W("${id}${j}", ${f2(cueOf(K, at))}, ${f2(Math.min(1.6, 0.04 * html.length + 0.5))});`)]]
  }
  const specCss = (sid) => `#${sid} .spec { position:absolute; translate:-50% 0; padding:18px 34px 20px; background:#FBF4E2; border:3px solid ${INK}; border-radius:6px; text-align:center;` +
    ` box-shadow:0 10px 24px rgba(30,20,10,.55); outline:2px solid rgba(43,30,20,.35); outline-offset:-10px; z-index:6; }`

  /** Joins several extras into one. */
  function merge(...parts) {
    const out = { plate: {}, over: "", leaf: "", css: "", js: [], sounds: [] }
    for (const p of parts) {
      for (const [k, v] of Object.entries(p.plate ?? {})) out.plate[k] = (out.plate[k] ?? "") + v
      out.over += p.over ?? ""
      out.leaf += p.leaf ?? ""
      out.css += p.css ?? ""
      out.js.push(...(p.js ?? []))
      out.sounds.push(...(p.sounds ?? []))
    }
    return out
  }

  return {
    INK, GOLD, RED, BLUE, PALE, NGOLD, CREAM: "#F6ECD6", PALEBLUE: "#A9C4F0", PALEGOLD: "#F0C46A", FONTS,
    plate, plateFull, txt, svg, path: pathEl, hide, write, fade, draw, pop, along, dot, arrowhead, img,
    R, G, B, C, page, words, tag, tagCss, showTag, lead, showLead, hideLead, ring, showRing, hideRing,
    bez, travel, smooth, medpath, strip, sheet, inset, specCard, specCss, merge, cue: cueOf, pyList, f2, pyRound,
  }
}
