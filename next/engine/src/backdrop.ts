// A scene's backgrounds layer (the owner, 21 Nov: "every scene will have a dedicated part for just its background...
// a single scene should have even 4-5 backgrounds"). The Director chooses the backgrounds in
// compositions/scene-NN/backgrounds.json; the app makes them into their own composition, backdrop.html, played under
// the scene: each background from its cue, entering with a transition, the camera moving across it, pictures
// graded alike. The scene above it draws no ground of its own.
//   backgrounds.json   { grade?, backgrounds: [{ at, kind, ... }] }   the Director's (tool set_backgrounds), or the owner's
//   backdrop.html      made from it by the app: do not edit
import { execFileSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { repo } from "./places.ts"
import { programs } from "./platform.ts"
import { sceneFolder } from "./narration.ts"
import { readCues, slot } from "./root.ts"
import { saveText } from "./safe.ts"

export const MOVES = ["still", "push-in", "pull-out", "pan-left", "pan-right", "pan-up", "pan-down", "drift"] as const
export const ENTERS = ["fade", "cut", "wipe-left", "wipe-right", "wipe-up", "wipe-down", "iris", "zoom"] as const
export const KINDS = ["picture", "layers", "gradient", "split", "solid"] as const
/** HyperFrames' colour-grading presets (media-treatment --capability presets), for pictures. */
export const GRADES = ["none", "neutral", "warm-daylight", "clean-studio", "soft-boost", "bright-pop", "deep-contrast", "muted-editorial", "vintage-wash", "mono-clean", "mono-fade", "night-lift", "two-ink-print", "editorial-halftone"] as const

/** The grades as files (tools/bake-grades.ts): HyperFrames' own bake of its shader, so the colours are exactly its own. */
const gradesFolder = path.join(repo, "next", "config", "grades")
const cube = (g: string) => path.join(gradesFolder, `${g}.cube`)

/**
 * A background picture graded once, beside the chapter's other assets; its path from the chapter folder. Graded live,
 * HyperFrames' WebGL shader ran on every frame: drawn on the processor (tools/hyperframes-gate.mjs) it took three cores,
 * and five minutes of film over an hour (24 Nov). The picture is kept lossless.
 */
function gradedPicture(chapter: string, rel: string, g: string) {
  const src = path.join(chapter, rel)
  const { mtimeMs, size } = fs.statSync(src)
  const name = crypto.createHash("sha1").update(`${rel}|${Math.round(mtimeMs)}|${size}|${g}|${fs.statSync(cube(g)).size}`).digest("hex").slice(0, 16)
  const out = path.posix.join("assets", "graded", `${name}.png`)
  const full = path.join(chapter, out)
  if (!fs.existsSync(full)) {
    fs.mkdirSync(path.dirname(full), { recursive: true })
    const part = full.replace(/\.png$/, ".part.png")
    execFileSync(programs.ffmpeg, ["-y", "-v", "error", "-i", src, "-vf", `format=rgba,lut3d=file=${g}.cube:interp=tetrahedral`, "-sws_flags", "accurate_rnd+full_chroma_int", "-frames:v", "1", part], { cwd: gradesFolder, windowsHide: true, timeout: 60_000 })
    fs.renameSync(part, full)
  }
  return out
}

/** The edge darkening some grades have, as a picture over it. */
function vignette(chapter: string, g: string) {
  const file = path.join(gradesFolder, `vignette-${g}.png`)
  if (!fs.existsSync(file)) return ""
  const out = path.posix.join("assets", "graded", `vignette-${g}.png`)
  if (!fs.existsSync(path.join(chapter, out))) {
    fs.mkdirSync(path.join(chapter, "assets", "graded"), { recursive: true })
    fs.copyFileSync(file, path.join(chapter, out))
  }
  return `<img class="bd-img" src="${out}" alt="" />`
}

export interface Layer {
  src: string
  /** 0 the far plate (moves least), 1 the nearest (moves most). */
  depth: number
  /** "cover" fills the frame (a plate); "contain" keeps the whole picture (a cut-out). */
  fit?: "cover" | "contain"
  /** CSS object-position, e.g. "50% 100%" to stand a cut-out on the bottom edge. */
  place?: string
  /** Size of a contained layer, as a share of the frame's height (0.2-1.2). */
  size?: number
}
export interface Background {
  /** When it comes in: "start", a cue name of the scene's script, or seconds into the scene. */
  at: string | number
  kind: (typeof KINDS)[number]
  enter?: (typeof ENTERS)[number]
  move?: (typeof MOVES)[number]
  /** picture: the file (in the scene's assets/, the chapter's assets/, or source/pictures/). */
  src?: string
  /** picture: CSS object-position of what matters in it, e.g. "30% 40%". */
  focus?: string
  layers?: Layer[]
  /** gradient: 2-4 colours; split: 2-3 colours. */
  colors?: string[]
  style?: "linear" | "radial" | "mesh"
  angle?: number
  direction?: "vertical" | "horizontal" | "diagonal"
  /** split: where the first part ends (0.2-0.8 of the frame). */
  ratio?: number
  /** solid */
  color?: string
  /** Darken it, for the words above (0-0.85). */
  dim?: number
  /** Soften it (px of blur), so the scene above stands out. */
  blur?: number
  /** A colour wash over it, and how strong (0-1). */
  tint?: string
  tintAmount?: number
  /** Paper or film texture over it (0-1). */
  texture?: number
  /** A picture's own grade, instead of the scene's. */
  grade?: string
}
export interface Backgrounds {
  /** One grade for every picture of the scene (keep one across the chapter, so pictures from anywhere look made alike). */
  grade?: string
  backgrounds: Background[]
}

const id = (n: number) => `scene-${String(n).padStart(2, "0")}`
export const backgroundsFile = (chapter: string, scene: number) => path.join(sceneFolder(chapter, scene), "backgrounds.json")
export const backdropFile = (chapter: string, scene: number) => path.join(sceneFolder(chapter, scene), "backdrop.html")

export function readBackgrounds(chapter: string, scene: number): Backgrounds | undefined {
  const file = backgroundsFile(chapter, scene)
  if (!fs.existsSync(file)) return undefined
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Backgrounds
  } catch {
    return undefined
  }
}

const colour = /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|[a-z]+)$/i
const clamp = (v: number | undefined, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

/** A picture's path from the chapter folder (as the page loads it), or an error naming where it was looked for. */
function picture(chapter: string, scene: number, src: string) {
  const clean = src.replace(/\\/g, "/").replace(/^\.\//, "")
  for (const rel of [path.posix.join("compositions", id(scene), clean), clean]) {
    const full = path.join(chapter, rel)
    if (!path.resolve(full).startsWith(path.resolve(chapter))) break
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return rel
  }
  throw new Error(`no picture ${src} (looked in compositions/${id(scene)}/ and the chapter folder)`)
}

/** Checks a scene's backgrounds and resolves each one's time; throws with every problem at once. */
export function resolveBackgrounds(chapter: string, scene: number, spec: Backgrounds) {
  const cues = readCues(chapter, scene)
  if (!cues) throw new Error(`${id(scene)} has no voice yet: its backgrounds are timed to its cues. Set them once voice_status says it is spoken (the app is voicing the scripts one scene at a time)`)
  const length = slot(cues)
  const problems: string[] = []
  if (!Array.isArray(spec.backgrounds) || !spec.backgrounds.length) throw new Error("give at least one background")
  if (spec.grade && !GRADES.includes(spec.grade as (typeof GRADES)[number])) problems.push(`grade "${spec.grade}" is not one of: ${GRADES.join(", ")}`)
  const out = spec.backgrounds.map((b, i) => {
    const n = `background ${i + 1}`
    let at = 0
    if (typeof b.at === "number") at = b.at
    // "start" is the scene's start, unless the script has a cue of that name and this is a later background (23 Nov:
    // chapter 1 scene 2's cue {start}, at 24 s, was read as 0)
    else if (b.at === undefined || b.at === "" || (b.at === "start" && (i === 0 || cues.cues.start === undefined))) at = 0
    else if (/^\d+(\.\d+)?$/.test(String(b.at))) at = Number(b.at)
    else if (cues.cues[String(b.at)] !== undefined) at = cues.cues[String(b.at)]!
    else problems.push(`${n}: no cue {${b.at}} (the scene's cues: ${Object.keys(cues.cues).join(", ")})`)
    if (at < 0 || at >= length) problems.push(`${n}: ${at.toFixed(1)} s is outside the scene (0-${length.toFixed(1)} s)`)
    if (!KINDS.includes(b.kind)) problems.push(`${n}: kind "${b.kind}" is not one of: ${KINDS.join(", ")}`)
    if (b.enter && !ENTERS.includes(b.enter)) problems.push(`${n}: enter "${b.enter}" is not one of: ${ENTERS.join(", ")}`)
    if (b.move && !MOVES.includes(b.move)) problems.push(`${n}: move "${b.move}" is not one of: ${MOVES.join(", ")}`)
    if (b.grade && !GRADES.includes(b.grade as (typeof GRADES)[number])) problems.push(`${n}: grade "${b.grade}" is not one of: ${GRADES.join(", ")}`)
    const r: Background & { t: number; files: string[] } = { ...b, t: Math.round(at * 100) / 100, files: [] }
    try {
      if (b.kind === "picture") r.files = [picture(chapter, scene, String(b.src ?? ""))]
      if (b.kind === "layers") {
        if (!b.layers?.length) problems.push(`${n}: layers needs its layers (far plate first)`)
        r.files = (b.layers ?? []).map((l) => picture(chapter, scene, String(l.src ?? "")))
      }
    } catch (e) {
      problems.push(`${n}: ${(e as Error).message}`)
    }
    const cols = b.kind === "solid" ? [b.color ?? ""] : b.kind === "gradient" || b.kind === "split" ? (b.colors ?? []) : []
    if (b.kind === "gradient" && (cols.length < 2 || cols.length > 4)) problems.push(`${n}: a gradient takes 2 to 4 colours`)
    if (b.kind === "split" && (cols.length < 2 || cols.length > 3)) problems.push(`${n}: a split takes 2 or 3 colours`)
    for (const c of cols) if (!colour.test(c.trim())) problems.push(`${n}: "${c}" is not a colour`)
    if (b.tint && !colour.test(b.tint.trim())) problems.push(`${n}: tint "${b.tint}" is not a colour`)
    return r
  })
  if (problems.length) throw new Error(problems.join("\n"))
  out.sort((a, b) => a.t - b.t)
  out[0]!.t = 0 // the first one holds from the scene's start
  return { list: out, length }
}

/* ---- the composition ------------------------------------------------------------------------ */

/** A paper/film texture: tileable fractal noise, as an SVG data address. */
const NOISE = `url("data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 1.4 -0.2'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>`,
)}")`

function groundCss(b: Background) {
  const c = b.kind === "solid" ? [b.color!] : (b.colors ?? [])
  if (b.kind === "solid") return `background: ${c[0]};`
  if (b.kind === "gradient") {
    const style = b.style ?? "linear"
    if (style === "radial") return `background: radial-gradient(ellipse at 50% 45%, ${c.join(", ")});`
    if (style === "mesh") {
      const spots = ["18% 22%", "82% 18%", "75% 85%", "20% 80%"]
      return `background: ${c
        .slice(1)
        .map((x, i) => `radial-gradient(ellipse 70% 70% at ${spots[i]}, ${x} 0%, transparent 70%)`)
        .join(", ")}, ${c[0]};`
    }
    return `background: linear-gradient(${clamp(b.angle, 0, 360, 135)}deg, ${c.join(", ")});`
  }
  // split: hard edges between the colours
  const ratio = clamp(b.ratio, 0.2, 0.8, 0.5) * 100
  const dir = b.direction ?? "vertical"
  const stops =
    c.length === 3
      ? `${c[0]} 0 ${ratio * 0.66}%, ${c[1]} ${ratio * 0.66}% ${ratio * 1.33}%, ${c[2]} ${ratio * 1.33}% 100%`
      : `${c[0]} 0 ${ratio}%, ${c[1]} ${ratio}% 100%`
  const angle = dir === "vertical" ? 90 : dir === "horizontal" ? 180 : clamp(b.angle, 0, 360, 105)
  return `background: linear-gradient(${angle}deg, ${stops});`
}

/** One background's markup: a frame that enters, a mover inside it (the camera), what is shown, and its washes. */
function markup(chapter: string, pre: string, b: Background & { t: number; files: string[] }, i: number, grade: string | undefined) {
  const g = b.grade ?? grade
  // baked into the picture once, or (the print effects, a picture that could not be baked) graded live by HyperFrames
  let edge = ""
  const grade1 = (rel: string) => {
    if (!g || g === "none" || g === "neutral") return { src: rel, live: "" }
    try {
      if (fs.existsSync(cube(g))) {
        const src = gradedPicture(chapter, rel, g)
        edge = vignette(chapter, g)
        return { src, live: "" }
      }
    } catch (e) {
      console.error(`grading ${rel} (${g}): ${(e as Error).message.slice(0, 200)}`)
    }
    return { src: rel, live: ` data-color-grading="${esc(JSON.stringify({ preset: g, intensity: 0.8 }))}"` }
  }
  const blur = b.blur ? ` filter: blur(${clamp(b.blur, 0, 40, 0)}px);` : ""
  let inner = ""
  if (b.kind === "picture") {
    const p = grade1(b.files[0]!)
    inner = `<img class="bd-img" src="${esc(p.src)}" alt="" style="object-position: ${esc(b.focus ?? "50% 50%")};${blur}"${p.live} />${edge}`
  } else if (b.kind === "layers")
    inner = (b.layers ?? [])
      .map((l, k) => {
        const fit = l.fit ?? (k === 0 ? "cover" : "contain")
        const size = clamp(l.size, 0.2, 1.2, 1) * 100
        const style = fit === "cover" ? `object-fit: cover; object-position: ${esc(l.place ?? "50% 50%")};` : `object-fit: contain; object-position: ${esc(l.place ?? "50% 100%")}; height: ${size}%; top: auto; bottom: 0;`
        const p = grade1(b.files[k]!)
        return `<div class="bd-layer" data-depth="${clamp(l.depth, 0, 1, k === 0 ? 0 : 1)}"><img class="bd-img" src="${esc(p.src)}" alt="" style="${style}${k === 0 ? blur : ""}"${p.live} />${k === 0 ? edge : ""}</div>`
      })
      .join("")
  else inner = `<div class="bd-ground" style="${groundCss(b)}"></div>`
  const washes = [
    b.tint ? `<div class="bd-wash" style="background: ${b.tint}; opacity: ${clamp(b.tintAmount, 0, 1, 0.35)}; mix-blend-mode: multiply;"></div>` : "",
    b.dim ? `<div class="bd-wash" style="background: #000; opacity: ${clamp(b.dim, 0, 0.85, 0)};"></div>` : "",
    b.texture ? `<div class="bd-wash bd-texture" style="opacity: ${clamp(b.texture, 0, 1, 0)};"></div>` : "",
  ].join("")
  return `    <div class="bd ${pre}-${i}"><div class="bd-move">${inner}</div>${washes}</div>`
}

/** The timeline: each background enters at its time (just ahead of its word) and the camera moves across it until
 *  the next one has covered it; then it is hidden, so only what shows is drawn. */
function motion(pre: string, list: (Background & { t: number })[], length: number) {
  const r = (n: number) => Math.round(n * 100) / 100
  const lines: string[] = []
  const lead = 0.35 // a transition lands with its word, not after it
  const span = (k: number) => (list[k]!.enter === "cut" ? 0 : list[k]!.enter === "fade" || !list[k]!.enter ? 0.9 : 1.0)
  list.forEach((b, i) => {
    const sel = `".${pre}-${i}"` // classes: ids inside a composition are rewritten when it is mounted
    const start = i === 0 ? 0 : Math.max(0, b.t - lead)
    const d = i === 0 ? 0 : span(i)
    const next = list[i + 1]
    const end = next ? Math.max(start + d, next.t - lead) + span(i + 1) : length
    // entry
    if (i > 0) {
      lines.push(`tl.set(${sel}, { opacity: 0 }, 0);`)
      const e = b.enter ?? "fade"
      if (e === "cut") lines.push(`tl.set(${sel}, { opacity: 1 }, ${r(b.t)});`)
      else if (e === "fade") lines.push(`tl.fromTo(${sel}, { opacity: 0 }, { opacity: 1, duration: ${d}, ease: "sine.inOut" }, ${r(start)});`)
      else if (e === "zoom") {
        lines.push(`tl.fromTo(${sel}, { opacity: 0, scale: 1.18 }, { opacity: 1, scale: 1, duration: ${d}, ease: "power3.out" }, ${r(start)});`)
      } else {
        const from =
          e === "iris" ? "circle(0% at 50% 50%)" : e === "wipe-left" ? "inset(0 0 0 100%)" : e === "wipe-right" ? "inset(0 100% 0 0)" : e === "wipe-up" ? "inset(100% 0 0 0)" : "inset(0 0 100% 0)"
        const to = e === "iris" ? "circle(75% at 50% 50%)" : "inset(0 0 0 0)"
        lines.push(`tl.set(${sel}, { opacity: 1, clipPath: "${from}" }, ${r(start)});`)
        lines.push(`tl.to(${sel}, { clipPath: "${to}", duration: ${d}, ease: "power3.inOut" }, ${r(start)});`)
      }
    }
    // the camera, from its entry until it is covered
    const mv = b.move ?? (b.kind === "picture" || b.kind === "layers" ? "drift" : "still")
    const dur = r(Math.max(0.5, end - start))
    const k = `.${pre}-${i}`
    if (mv !== "still") {
      if (b.kind === "layers") {
        // parallax: each layer moves by its depth
        const [x0, x1, y0, y1, s0, s1] = cam(mv)
        lines.push(
          `gsap.utils.toArray("${k} .bd-layer").forEach((el) => { const z = Number(el.dataset.depth || 0); ` +
            `tl.fromTo(el, { xPercent: ${x0} * (0.3 + z), yPercent: ${y0} * (0.3 + z), scale: 1 + (${s0} - 1) * (0.5 + z) + 0.04 * z }, ` +
            `{ xPercent: ${x1} * (0.3 + z), yPercent: ${y1} * (0.3 + z), scale: 1 + (${s1} - 1) * (0.5 + z) + 0.04 * z, duration: ${dur}, ease: "sine.inOut" }, ${r(start)}); });`,
        )
      } else {
        const [x0, x1, y0, y1, s0, s1] = cam(mv)
        lines.push(`tl.fromTo("${k} .bd-move", { xPercent: ${x0}, yPercent: ${y0}, scale: ${s0} }, { xPercent: ${x1}, yPercent: ${y1}, scale: ${s1}, duration: ${dur}, ease: "sine.inOut" }, ${r(start)});`)
      }
    }
    // hidden once the next one has fully covered it
    if (next) lines.push(`tl.set(${sel}, { opacity: 0 }, ${r(Math.min(length, end + 0.05))});`)
  })
  return lines.join("\n      ")
}

/** A camera move: x from/to, y from/to (percent of the frame), scale from/to. */
function cam(m: (typeof MOVES)[number]): [number, number, number, number, number, number] {
  switch (m) {
    case "push-in":
      return [0, 0, 0, 0, 1.02, 1.14]
    case "pull-out":
      return [0, 0, 0, 0, 1.14, 1.02]
    case "pan-left":
      return [3.5, -3.5, 0, 0, 1.1, 1.1]
    case "pan-right":
      return [-3.5, 3.5, 0, 0, 1.1, 1.1]
    case "pan-up":
      return [0, 0, 3, -3, 1.1, 1.1]
    case "pan-down":
      return [0, 0, -3, 3, 1.1, 1.1]
    case "drift":
      return [-1.2, 1.2, 0.6, -0.6, 1.05, 1.09]
    default:
      return [0, 0, 0, 0, 1, 1]
  }
}

/** Writes backdrop.html from a scene's backgrounds; returns each background's time, for the Director. */
export function writeBackdrop(chapter: string, scene: number, spec: Backgrounds) {
  const { list, length } = resolveBackgrounds(chapter, scene, spec)
  const cid = `${id(scene)}-bg`
  const sel = `[data-composition-id="${cid}"]`
  const pre = `bd${String(scene).padStart(2, "0")}` // ids unique across the scenes mounted together
  const html = `<!-- Written by the app (next/engine/src/backdrop.ts) from backgrounds.json: do not edit by hand. -->
<template>
  <div data-composition-id="${cid}" data-width="1920" data-height="1080" data-duration="${length}">
    <style>
      ${sel} { position: absolute; inset: 0; overflow: hidden; background: #000; }
      ${sel} .bd { position: absolute; inset: 0; overflow: hidden; }
      ${sel} .bd-move, ${sel} .bd-layer { position: absolute; inset: 0; will-change: transform; }
      ${sel} .bd-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
      ${sel} .bd-ground { position: absolute; inset: -4%; }
      ${sel} .bd-wash { position: absolute; inset: 0; pointer-events: none; }
      ${sel} .bd-texture { background-image: ${NOISE}; background-size: 256px 256px; mix-blend-mode: multiply; }
    </style>
${list.map((b, i) => markup(chapter, pre, b, i, spec.grade)).join("\n")}
    <script>
      (function () {
      const tl = gsap.timeline({ paused: true });
      ${motion(pre, list, length)}
      tl.set({}, {}, ${length});
      window.__timelines = window.__timelines || {};
      window.__timelines["${cid}"] = tl;
      })();
    </script>
  </div>
</template>
`
  fs.writeFileSync(backdropFile(chapter, scene), html)
  return list.map((b) => ({ at: b.t, kind: b.kind, enter: b.enter ?? (b.t === 0 ? "-" : "fade"), move: b.move ?? (b.kind === "picture" || b.kind === "layers" ? "drift" : "still") }))
}

/** Saves a scene's backgrounds (checked first) and makes its backdrop. */
export function saveBackgrounds(chapter: string, scene: number, spec: Backgrounds) {
  const times = writeBackdrop(chapter, scene, spec)
  saveText(backgroundsFile(chapter, scene), JSON.stringify(spec, null, 2) + "\n")
  return times
}

/** Remakes a scene's backdrop from its backgrounds.json (after the owner edits it, or the voice changed); quiet when
 *  it has none or they no longer fit (the Director is told by chapter_status). */
export function refreshBackdrop(chapter: string, scene: number): string | undefined {
  const spec = readBackgrounds(chapter, scene)
  if (!spec) return undefined
  try {
    writeBackdrop(chapter, scene, spec)
    return undefined
  } catch (e) {
    return (e as Error).message
  }
}
