// HyperFrames' colour grades as files: next/config/grades/<grade>.cube, its own bake of its own shader (exactly the same
// colours), at the strength the backgrounds use, and vignette-<amount>.png for the grades that darken the edges. The
// engine applies them to each background picture once (engine/src/backdrop.ts). Run again after updating HyperFrames.
//   .rt\bun\bun.exe next\tools\bake-grades.ts
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { HF_COLOR_GRADING_ACTIVE_EFFECT_KEYS, HF_COLOR_GRADING_PRESETS } from "../vendor/hyperframes/packages/core/src/colorGrading.ts"
import { bakeHfColorGradingCube } from "../vendor/hyperframes/packages/core/src/colorGradingBake.ts"
import { GRADES } from "../engine/src/backdrop.ts"

const repo = path.resolve(import.meta.dir, "..", "..")
const out = path.join(repo, "next", "config", "grades")
fs.mkdirSync(out, { recursive: true })

const INTENSITY = 0.8
const vignettes: Record<string, number> = {}
for (const g of GRADES) {
  const preset = HF_COLOR_GRADING_PRESETS.find((p) => p.id === g)
  if (!preset || g === "neutral") continue
  if (HF_COLOR_GRADING_ACTIVE_EFFECT_KEYS.some((k) => Number((preset.effects as Record<string, unknown> | undefined)?.[k] ?? 0) > 0)) continue // a print effect: no cube holds it
  const vignette = preset.details?.vignette ?? 0
  fs.writeFileSync(path.join(out, `${g}.cube`), bakeHfColorGradingCube({ intensity: INTENSITY, adjust: preset.adjust }, { size: 33 }))
  if (vignette > 0) {
    vignettes[g] = vignette
    // the shader's vignette (runtime/colorGrading.ts) over a 16:9 frame, as black at that strength
    const s = { w: 1920, h: 1080, power: 4.9, mid: 0.65, feather: 0.08 + (0.72 - 0.08) * 0.65 }
    const d = `pow(pow(abs(X/(${s.w}-1)-0.5)*2*${s.w / s.h}\\,${s.power})+pow(abs(Y/(${s.h}-1)-0.5)*2\\,${s.power})\\,1/${s.power})`
    const t = `clip((${d}-${s.mid})/${s.feather}\\,0\\,1)`
    const alpha = `255*${vignette * 0.75}*st(0\\,${t})*ld(0)*(3-2*ld(0))`
    execFileSync(path.join(repo, ".rt", "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"), ["-y", "-v", "error", "-f", "lavfi", "-i", `color=black:s=${s.w}x${s.h}:d=1:r=1,format=rgba`, "-vf", `geq=r=0:g=0:b=0:a='${alpha}'`, "-frames:v", "1", path.join(out, `vignette-${g}.png`)])
  }
  console.log(g, vignette ? `(vignette ${vignette})` : "")
}
