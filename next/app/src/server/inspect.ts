// The Inspector (docs/HOW-FILMS-ARE-MADE.md, 24 Nov): code, no AI, that looks at every second of a section's check, and at
// what its scenes are made of, before any person or agent judges it. It finds what can be measured: moments with nothing
// on screen, pictures that stand still too long, black flashes, scenes that look alike, and one kind of movement or ground
// over and over. Measured on chapters 1 to 5: 84% of backgrounds plain gradients, 63-91% of animations fades, nothing
// moving in up to 65% of a chapter's seconds, and nobody had seen it.
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "../../../engine/src/narration.ts"
import { programs } from "../../../engine/src/platform.ts"
import { readPlan } from "../../../engine/src/plan.ts"
import { track } from "../../../engine/src/processes.ts"
import { readBackgrounds } from "../../../engine/src/backdrop.ts"
import { readSounds } from "../../../engine/src/sounds.ts"
import { scenesIn } from "./made.ts"
import { checkVideo } from "./video.ts"
import { saveText } from "../../../engine/src/safe.ts"

export interface Fault {
  /** Where, in the section's video and in the scene (seconds). */
  scene: number
  at: number
  in: number
  seconds?: number
  kind: "empty" | "still" | "alike" | "fades" | "grounds" | "pictures"
  says: string
}
export interface Inspection {
  section: number
  video: string
  /** What is broken: a frame with nothing on it. */
  faults: Fault[]
  /** What was measured and is no fault by itself (it stands still, it looks like another scene): kept apart from the faults
   *  (30 Nov: "looks like scene 3" was filed among them) */
  notes?: Fault[]
  /** Each scene measured: for the owner's page, where a section thinner than the ones before it shows at a glance
   *  (26 Nov: chapter 10's late scenes had a third of the code and none of the pictures of its early ones, unseen). */
  scenes: { scene: number; seconds: number; empty: number; still: number; fades: number; gradients: number; pictures: number; sounds: number; movements?: number; lines?: number; alike?: { scene: number; by: number } }[]
}

const W = 160
const H = 90
const FPS = 1
/** A run this long is a fault: nothing drawn, or nothing moving (the owner wants calm: a hold may be long, a dead one not). */
const EMPTY_RUN = 2
const STILL_RUN = 6
const r1 = (n: number) => Math.round(n * 10) / 10

interface Look {
  /** Share of the picture with any drawn detail. */
  detail: number
  luma: number
  /** How much changed since the frame before (0-255, the mean). */
  moved: number
}

/** Every frame of a video, small: what is drawn, how light, how much moved; and each scene's own look. */
async function look(file: string, sceneAt: (t: number) => number) {
  const frames: Look[] = []
  // a scene's look: its light and its drawn detail, in a 16 x 9 grid, and its colours
  const grids = new Map<number, { n: number; grid: Float64Array; hue: Float64Array }>()
  await new Promise<void>((resolve, reject) => {
    const p = track(
      spawn(programs.ffmpeg, ["-loglevel", "error", "-i", file, "-vf", `fps=${FPS},scale=${W}:${H}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }),
      10 * 60_000,
    )
    const size = W * H * 3
    let left: Buffer = Buffer.alloc(0)
    let before: Float32Array | undefined
    let err = ""
    const frame = (b: Buffer) => {
      const y = new Float32Array(W * H)
      let sum = 0
      for (let i = 0, k = 0; i < y.length; i++, k += 3) sum += y[i] = 0.299 * b[k]! + 0.587 * b[k + 1]! + 0.114 * b[k + 2]!
      let edges = 0
      const t = frames.length / FPS
      const g = grids.get(sceneAt(t)) ?? { n: 0, grid: new Float64Array(16 * 9 * 2), hue: new Float64Array(24) }
      grids.set(sceneAt(t), g)
      g.n++
      for (let yy = 0; yy < H - 1; yy++)
        for (let xx = 0; xx < W - 1; xx++) {
          const i = yy * W + xx
          const d = Math.abs(y[i]! - y[i + 1]!) + Math.abs(y[i]! - y[i + W]!)
          const cell = Math.floor((yy * 9) / H) * 16 + Math.floor((xx * 16) / W)
          if (d > 24) {
            edges++
            g.grid[cell]! += 1
          }
          g.grid[144 + cell]! += y[i]! / 255
        }
      for (let k = 0; k < b.length; k += 3 * 7) {
        const [R, G, B] = [b[k]!, b[k + 1]!, b[k + 2]!]
        const max = Math.max(R, G, B)
        const min = Math.min(R, G, B)
        // 12 hues when there is colour, 12 steps of grey when there is not
        if (max - min > 24) {
          const h = max === R ? ((G - B) / (max - min) + 6) % 6 : max === G ? (B - R) / (max - min) + 2 : (R - G) / (max - min) + 4
          g.hue[Math.min(11, Math.floor(h * 2))]! += 1
        } else g.hue[12 + Math.min(11, Math.floor((max / 256) * 12))]! += 1
      }
      let moved = 0
      if (before) for (let i = 0; i < y.length; i++) moved += Math.abs(y[i]! - before[i]!)
      frames.push({ detail: edges / (W * H), luma: sum / y.length, moved: before ? moved / y.length : 99 })
      before = y
    }
    p.stdout!.on("data", (d: Buffer) => {
      left = left.length ? Buffer.concat([left, d]) : d
      while (left.length >= size) {
        frame(left.subarray(0, size))
        left = left.subarray(size)
      }
    })
    p.stderr!.on("data", (d: Buffer) => (err += d.toString()))
    p.on("error", reject)
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`the video could not be read: ${err.slice(-300)}`))))
  })
  return { frames, grids }
}

/** The runs of frames where `on` holds, at least `seconds` long. */
function runs(frames: Look[], on: (f: Look) => boolean, seconds: number) {
  const out: { from: number; to: number }[] = []
  for (let i = 0; i < frames.length; i++) {
    if (!on(frames[i]!)) continue
    let j = i
    while (j < frames.length && on(frames[j]!)) j++
    if ((j - i) / FPS >= seconds) out.push({ from: i / FPS, to: j / FPS })
    i = j
  }
  return out
}

const cosine = (a: Float64Array, b: Float64Array) => {
  let [ab, aa, bb] = [0, 0, 0]
  for (let i = 0; i < a.length; i++) {
    ab += a[i]! * b[i]!
    aa += a[i]! * a[i]!
    bb += b[i]! * b[i]!
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0
}
/** How alike two scenes look, 0 to 1: where things are drawn, how light falls, the colours. */
function alike(a: { grid: Float64Array; hue: Float64Array }, b: { grid: Float64Array; hue: Float64Array }) {
  return cosine(a.grid.subarray(0, 144), b.grid.subarray(0, 144)) * 0.4 + cosine(a.grid.subarray(144), b.grid.subarray(144)) * 0.15 + cosine(a.hue, b.hue) * 0.45
}

/** What a scene is made of: the share of its movements that are fades, its backgrounds, its pictures, its sounds. */
export function makeOf(chapter: string, scene: number) {
  const folder = sceneFolder(chapter, scene)
  const read = (f: string) => (fs.existsSync(path.join(folder, f)) ? fs.readFileSync(path.join(folder, f), "utf8") : "")
  const code = read("scene.html") + read("scene.js")
  let [all, fades] = [0, 0]
  const FADE = (body: string) => /opacity/.test(body) && !/scale|rotat|clipPath|clip-path|strokeDash|attr\s*:|motionPath|filter|width|\bd\s*:|onUpdate|skew/.test(body)
  // a scene's own short hands ("show", "hide"): each call is one movement of that kind
  for (const m of code.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*(?:\([^)]*\)|\w+)\s*=>\s*([^;]{0,400}\btl\.[^;]{0,300})/g)) {
    const calls = (code.match(new RegExp(`(?<![\\w.])${m[1]}\\(`, "g")) ?? []).length
    all += calls
    if (FADE(m[2]!)) fades += calls
  }
  for (const m of code.matchAll(/\btl\.(?:to|fromTo|from|set)\(([^;]{0,260})/g)) {
    if (!/duration|\bdur\b/.test(m[1]!)) continue
    all++
    if (FADE(m[1]!)) fades++
  }
  const grounds = readBackgrounds(chapter, scene)?.backgrounds ?? []
  const pictures = new Set([...code.matchAll(/["'(]((?:source|assets|compositions)\/[^"')]+\.(?:png|jpe?g|webp|svg|mp4|webm))/gi)].map((m) => m[1]!))
  for (const g of grounds) for (const s of [g.src, ...(g.layers ?? []).map((l) => l.src)]) if (s) pictures.add(String(s))
  return {
    movements: all,
    lines: (read("scene.html") + read("scene.js") + read("scene.css")).split("\n").filter((l) => l.trim()).length,
    fades: all ? fades / all : 0,
    grounds: grounds.length,
    gradients: grounds.length ? grounds.filter((g) => ["gradient", "solid", "split"].includes(g.kind)).length / grounds.length : 1,
    pictures: pictures.size,
    sounds: readSounds(chapter, scene).length,
  }
}

const file = (chapter: string, section: number) => path.join(chapter, ".director", "checks", `section-${section}.inspection.json`)

/** The last inspection of a section, if it is of the video there is now. */
export function readInspection(chapter: string, section: number): Inspection | undefined {
  try {
    const v = JSON.parse(fs.readFileSync(file(chapter, section), "utf8")) as Inspection
    return v.video === fs.statSync(checkVideo(chapter, section)).mtime.toISOString() ? v : undefined
  } catch {
    return undefined
  }
}

/** Looks at a section's finished video, and at what its scenes are made of. */
export async function inspect(chapter: string, section: number): Promise<Inspection> {
  const video = checkVideo(chapter, section)
  if (!fs.existsSync(video)) throw new Error(`section ${section} has not been checked yet: check_section first`)
  const list = scenesIn(chapter, video, readPlan(chapter)?.sections.find((s) => s.n === section)?.scenes.map((x) => x.n) ?? [])
  const starts: { scene: number; from: number; to: number }[] = []
  let t = 0
  for (const s of list) {
    starts.push({ scene: s.scene, from: t, to: t + s.length })
    t += s.length
  }
  const at = (x: number) => starts.find((s) => x >= s.from && x < s.to) ?? starts.at(-1)!
  const { frames, grids } = await look(video, (x) => at(x)?.scene ?? 0)
  const faults: Fault[] = []
  const notes: Fault[] = []
  const add = (kind: Fault["kind"], from: number, says: string, seconds?: number) => {
    const s = at(from)
    if (s) (kind === "empty" ? faults : notes).push({ scene: s.scene, at: r1(from), in: r1(from - s.from), ...(seconds ? { seconds: r1(seconds) } : {}), kind, says })
  }
  const empty = (f: Look) => f.detail < 0.0045
  for (const r of runs(frames, empty, EMPTY_RUN)) add("empty", r.from, `nothing on screen for ${r1(r.to - r.from)} s`, r.to - r.from)
  for (const r of runs(frames, (f) => f.moved < 0.1, STILL_RUN)) add("still", r.from, `nothing moves for ${r1(r.to - r.from)} s`, r.to - r.from)
  const scenes = starts.map((s, k) => {
    const mine = frames.slice(Math.round(s.from * FPS), Math.round(s.to * FPS))
    const make = makeOf(chapter, s.scene)
    const g = grids.get(s.scene)
    let twin: { scene: number; by: number } | undefined
    for (let j = 0; j < k; j++) {
      const other = grids.get(starts[j]!.scene)
      const by = g && other ? alike(g, other) : 0
      if (by > 0.9 && by > (twin?.by ?? 0)) twin = { scene: starts[j]!.scene, by: Math.round(by * 100) / 100 }
    }
    if (twin) add("alike", s.from, `looks like scene ${twin.scene} (${Math.round(twin.by * 100)}% alike): another staging, ground or palette`)
    return {
      scene: s.scene,
      seconds: r1(s.to - s.from),
      empty: Math.round((100 * mine.filter(empty).length) / Math.max(1, mine.length)),
      still: Math.round((100 * mine.filter((f) => f.moved < 0.1).length) / Math.max(1, mine.length)),
      fades: Math.round(make.fades * 100),
      movements: make.movements,
      lines: make.lines,
      gradients: Math.round(make.gradients * 100),
      pictures: make.pictures,
      sounds: make.sounds,
      ...(twin ? { alike: twin } : {}),
    }
  })
  const out: Inspection = { section, video: fs.statSync(video).mtime.toISOString(), faults: faults.sort((a, b) => a.at - b.at), notes: notes.sort((a, b) => a.at - b.at), scenes }
  saveText(file(chapter, section), JSON.stringify(out, null, 1))
  return out
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`

/** What is broken, in words, for the Director: a frame with nothing on it. What stands still or looks like another scene
 *  is a measurement (the owner's page shows it), never an order: in a lecture both are meant (28 Nov). */
export function inInspection(i: Inspection) {
  return i.faults.filter((f) => f.kind === "empty").map((f) => `- scene ${f.scene}, ${f.in} s in: ${f.says}`).join("\n")

}
