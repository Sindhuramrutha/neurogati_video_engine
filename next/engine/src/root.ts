import fs from "node:fs"
import path from "node:path"
import { backdropFile, readBackgrounds, refreshBackdrop } from "./backdrop.ts"
import { writeBookends } from "./bookends.ts"
import { shareIdentity, type Identity } from "./identity.ts"
import { sceneFolder } from "./narration.ts"
import { chapterNames } from "./places.ts"
import { readSounds, resolveSounds, shareSounds } from "./sounds.ts"

const tail = 1.5

export interface Cues {
  readonly audio: string
  readonly duration: number
  readonly cues: Record<string, number>
}

export function readCues(chapter: string, scene: number): Cues | undefined {
  const file = path.join(sceneFolder(chapter, scene), "cues.json")
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Cues) : undefined
}

export const slot = (cues: Cues) => Math.round((cues.duration + tail) * 100) / 100

const host = (id: string, src: string, at: number, length: number, track = 1) =>
  `      <div id="${id}" data-composition-id="${id}" data-composition-src="${src}"\n` +
  `        data-start="${at}" data-duration="${length}" data-track-index="${track}" data-track-kind="graphics"\n` +
  `        data-width="1920" data-height="1080"></div>`

export function timeline(chapter: string) {
  const identity = shareIdentity(chapter)
  const out: { scene: number; start: number; length: number; voice: number }[] = []
  let at = identity.intro.enabled ? identity.intro.seconds : 0
  for (let scene = 1; scene < 1000; scene++) {
    const cues = readCues(chapter, scene)
    if (!cues) {
      if (!fs.existsSync(sceneFolder(chapter, scene))) break
      continue
    }
    out.push({ scene, start: at, length: slot(cues), voice: cues.duration })
    at = Math.round((at + slot(cues)) * 100) / 100
  }
  return out
}

const GSAP = "https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"
const r2 = (n: number) => Math.round(n * 100) / 100

interface Compose {
  only?: readonly number[]
  film?: boolean
  part?: "picture" | "sound"
  end?: "intro" | "outro"
}

function composeRoot(chapter: string, { only, film = !only, part, end }: Compose = {}) {
  const identity = shareIdentity(chapter)
  const both: { intro?: number; outro?: number } = only && !end ? {} : writeBookends(chapter, identity, chapterNames(chapter))
  const ends = end ? { [end]: both[end] } as typeof both : both
  const hosts: string[] = []
  const voices: string[] = []
  const effects: string[] = []
  const spoken: { from: number; to: number }[] = []
  const grounded: string[] = []
  const shown: number[] = []
  let at = 0
  if (ends.intro) {
    hosts.push(host("intro", "compositions/intro/scene.html", 0, ends.intro))
    at = ends.intro
  }
  for (let scene = 1; scene < 1000; scene++) {
    const cues = readCues(chapter, scene)
    if (!cues) {
      if (!fs.existsSync(sceneFolder(chapter, scene))) break
      continue
    }
    if (end || (only && !only.includes(scene))) continue
    const id = `scene-${String(scene).padStart(2, "0")}`
    const length = slot(cues)
    if (readBackgrounds(chapter, scene)) refreshBackdrop(chapter, scene)
    if (readBackgrounds(chapter, scene) && fs.existsSync(backdropFile(chapter, scene))) {
      hosts.push(host(`${id}-bg`, `compositions/${id}/backdrop.html`, at, length, 0))
      grounded.push(id)
    }
    shown.push(scene)
    hosts.push(host(id, `compositions/${id}/scene.html`, at, length))
    voices.push(
      `      <audio id="voice-${id}" class="clip" src="${cues.audio}" data-start="${at}" data-duration="${cues.duration}"\n` +
        `        data-track-index="2" data-volume="1"></audio>`,
    )
    spoken.push({ from: at, to: at + cues.duration })
    if (identity.finish.sounds) {
      try {
        const list = resolveSounds(chapter, scene, readSounds(chapter, scene))
        shareSounds(chapter, list.map((x) => x.file))
        list.forEach((x, k) =>
          effects.push(
            `      <audio id="sfx-${id}-${k + 1}" class="clip" src="assets/sounds/${x.file}" data-start="${r2(at + x.at)}" data-duration="${r2(x.seconds)}" data-track-index="5" data-volume="${x.volume}"></audio>`,
          ),
        )
      } catch {
      }
    }
    at = r2(at + length)
  }
  if (ends.outro) {
    hosts.push(host("outro", "compositions/outro/scene.html", at, ends.outro))
    at = r2(at + ends.outro)
  }
  const logo = identity.logo ? `assets/identity/${path.basename(identity.logo)}` : undefined
  const scenesFrom = ends.intro ?? 0
  const scenesTo = r2(at - (ends.outro ?? 0))
  if (identity.corner.enabled && logo && fs.existsSync(path.join(chapter, logo)) && scenesTo > scenesFrom) {
    const [v, h] = identity.corner.position.split("-") as ["top" | "bottom", "left" | "right"]
    hosts.push(
      `      <img id="corner-logo" class="clip" src="${logo}" alt="" data-start="${scenesFrom}" data-duration="${r2(scenesTo - scenesFrom)}" data-track-index="4"\n` +
        `        style="position: absolute; ${v}: 54px; ${h}: 96px; height: ${identity.corner.size}px; width: auto; opacity: ${identity.corner.opacity}; z-index: 50;" />`,
    )
  }
  const track = identity.music.enabled && identity.music.track ? `assets/identity/${path.basename(identity.music.track)}` : undefined
  if (track && fs.existsSync(path.join(chapter, track))) voices.push(music(track, identity, spoken, at))
  const finish = finishing(!film ? { ...identity, finish: { ...identity.finish, grain: 0 } } : identity, at)
  const ground = grounded.length
    ? `\n    <style>\n      /* scenes with a backgrounds layer draw no ground of their own: the layer under them shows through */\n      ${grounded.map((g) => `[data-composition-id="${g}"], [data-composition-id="${g}"] > [data-hf-inner-root]`).join(", ")} { background: transparent !important; }\n    </style>`
    : ""
  const html = `<!doctype html>
<!-- Written by the engine (next/engine/src/root.ts) from each scene's cues.json: do not edit by hand. -->
<html>
  <head>
    <meta charset="utf-8" />
    <script src="${GSAP}"></script>${part === "sound" ? "" : fontsOf(chapter, shown) + ground}
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${at}" data-width="1920" data-height="1080">
${part === "sound" ? "" : `${hosts.join("\n")}\n${finish.html}`}
${part === "picture" ? "" : `${voices.join("\n")}\n${effects.join("\n")}`}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true });
      ${part === "sound" ? "" : finish.motion}
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`
  return { html, scenes: spoken.length, seconds: at }
}

function fontsOf(chapter: string, shown: readonly number[]) {
  const names = new Set<string>()
  const rigs = path.join(chapter, "compositions", "_rig")
  const files = [
    ...shown.flatMap((scene) => {
      const dir = sceneFolder(chapter, scene)
      return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(html|css|js)$/.test(f)).map((f) => path.join(dir, f)) : []
    }),
    ...(fs.existsSync(rigs) ? fs.readdirSync(rigs).filter((f) => /\.(css|js)$/.test(f)).map((f) => path.join(rigs, f)) : []),
  ]
  for (const file of files) {
    for (const m of fs.readFileSync(file, "utf8").matchAll(/([A-Z][A-Za-z0-9]*(?: [A-Z0-9][A-Za-z0-9]*)*)['"]?\s*,\s*(?:serif|sans-serif|monospace|cursive)/g)) names.add(m[1]!)
  }
  if (!names.size) return ""
  return `
    <style>
      ${[...names].sort().map((n, i) => `.typeface-${i + 1} { font-family: "${n}", sans-serif; }`).join("\n      ")}
    </style>`
}

function music(track: string, identity: Identity, spoken: { from: number; to: number }[], length: number) {
  const open = Math.min(1, identity.music.volume * 2.2)
  const UNDER = 0.2
  const points: { t: number; v: number }[] = [{ t: 0, v: 0 }, { t: 2, v: 1 }]
  for (const s of spoken) points.push({ t: Math.max(0, s.from - 0.6), v: 1 }, { t: s.from + 0.1, v: UNDER }, { t: s.to, v: UNDER }, { t: s.to + 1, v: 1 })
  points.push({ t: Math.max(0, length - 3), v: points.at(-1)!.v }, { t: length, v: 0 })
  const lane = points
    .map((p) => ({ t: r2(p.t), v: p.v }))
    .sort((a, b) => a.t - b.t)
    .filter((p, i, all) => i === 0 || p.t > all[i - 1]!.t)
    .slice(0, 512)
  const automation = JSON.stringify({ version: 1, lanes: [{ target: "volume", points: lane }] }).replace(/"/g, "&quot;")
  return `      <audio id="music" class="clip" src="${track}" data-start="0" data-duration="${length}" data-track-index="3" data-volume="${Math.round(open * 1000) / 1000}"\n        data-automation="${automation}"></audio>`
}

function finishing(identity: Identity, length: number) {
  const { grain, vignette } = identity.finish
  const html: string[] = []
  const motion: string[] = []
  if (vignette > 0)
    html.push(
      `      <div id="finish-vignette" data-motion-blur="off" style="position: absolute; inset: 0; pointer-events: none; z-index: 60; background: radial-gradient(ellipse at center, transparent 52%, rgba(0, 0, 0, ${r2(Math.min(1, vignette) * 0.75)}) 100%);"></div>`,
    )
  if (grain > 0) {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#g)'/></svg>`
    const noise = `url(&quot;data:image/svg+xml;utf8,${encodeURIComponent(svg)}&quot;)`
    html.push(
      `      <div id="finish-grain" data-motion-blur="off" style="position: absolute; inset: 0; pointer-events: none; z-index: 61; mix-blend-mode: overlay; opacity: ${r2(Math.min(1, grain) * 0.5)}; background-image: ${noise}; background-size: 300px 300px;"></div>`,
    )
    const steps = Math.max(1, Math.round(length * 12))
    motion.push(`tl.fromTo("#finish-grain", { backgroundPosition: "0px 0px" }, { backgroundPosition: "${steps * 137}px ${steps * 89}px", duration: ${length}, ease: "steps(${steps})" }, 0);`)
  }
  return { html: html.join("\n"), motion: motion.join("\n      ") }
}

export function writeRoot(chapter: string) {
  const { html, scenes, seconds } = composeRoot(chapter)
  fs.writeFileSync(path.join(chapter, "index.html"), html)
  return { scenes, seconds }
}

export function liveRoot(chapter: string, scenes: readonly number[]) {
  const { html } = composeRoot(chapter, { only: scenes })
  const names = [...new Set([...html.matchAll(/\.typeface-\d+ \{ font-family: "([^"]+)"/g)].map((m) => m[1]!))]
  const links = names.map((n) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css?family=${encodeURIComponent(n).replaceAll("%20", "+")}:300,400,400i,500,500i,600,600i,700,700i,800,900&display=swap">`)
  return html.replace("<head>", `<head>${links.join("")}`)
}

export const pictureRoot = (chapter: string, scene: number, film: boolean) => composeRoot(chapter, { only: [scene], film, part: "picture" })
export const titleRoot = (chapter: string, end: "intro" | "outro") => composeRoot(chapter, { only: [], film: true, part: "picture", end })
export const soundRoot = (chapter: string, scenes?: readonly number[]) => composeRoot(chapter, { ...(scenes ? { only: scenes } : {}), film: !scenes, part: "sound" })
export function titlesOf(chapter: string): ("intro" | "outro")[] {
  const ends: { intro?: number; outro?: number } = writeBookends(chapter, shareIdentity(chapter), chapterNames(chapter))
  return (["intro", "outro"] as const).filter((e) => ends[e])
}
