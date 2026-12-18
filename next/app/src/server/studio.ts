import path from "node:path"
import { keepOwnerWords, otherChapters } from "../../../engine/src/sharing.ts"
import { agentState, tellDirector } from "./director/terminal.ts"

export function shareOwnerWords(chapter: string, words: string, where?: string): boolean {
  if (!keepOwnerWords(chapter, words, where)) return false
  for (const other of otherChapters(chapter))
    if (agentState(other).name) tellDirector(other, `The owner said in ${path.basename(chapter)}${where ? ` (${where})` : ""}: "${words.trim()}" If it is true of your chapter too, act on it; if not, go on.`)
  return true
}
