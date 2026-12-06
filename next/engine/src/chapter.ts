// A chapter's scenes, as the planner made them: compositions/scene-NN/ folders holding content.md.
import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "./narration.ts"

export function scenes(chapter: string): number[] {
  const dir = path.join(chapter, "compositions")
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .map((d) => /^scene-(\d+)$/.exec(d)?.[1])
    .filter((n): n is string => !!n && fs.existsSync(path.join(sceneFolder(chapter, Number(n)), "content.md")))
    .map(Number)
    .sort((a, b) => a - b)
}

/** Each scene's files, relative to the chapter. */
export const sceneFiles = (chapter: string, names: readonly string[]) =>
  scenes(chapter).flatMap((n) => names.map((f) => path.relative(chapter, path.join(sceneFolder(chapter, n), f)).replaceAll("\\", "/")))
