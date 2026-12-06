// Watch live (25 Nov): what the pages need to play a chapter's scenes as they are now, and to notice when one changed.
import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "../../../engine/src/narration.ts"
import { timeline } from "../../../engine/src/root.ts"

const newest = (dir: string, keep: RegExp) => {
  let t = 0
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (keep.test(f)) t = Math.max(t, fs.statSync(path.join(dir, f)).mtimeMs)
  return t
}

/** Each scene that can be played: its length in seconds, and a mark that changes when it does. */
export function liveScenes(chapter: string) {
  const rigs = newest(path.join(chapter, "compositions", "_rig"), /\.(js|css)$/)
  return timeline(chapter).flatMap((t) => {
    const dir = sceneFolder(chapter, t.scene)
    if (!fs.existsSync(path.join(dir, "scene.html"))) return []
    const own = Math.max(newest(dir, /^(?!backdrop\.html$).*\.(html|js|css)$|^(cues|sounds|backgrounds)\.json$/), newest(path.join(dir, "assets"), /./))
    return [{ scene: t.scene, length: t.length, mark: Math.round(Math.max(own, rigs)) }]
  })
}
