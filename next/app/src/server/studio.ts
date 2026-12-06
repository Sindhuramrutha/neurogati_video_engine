// The owner's words given to one Director reach the course's others, exactly as said (2 Dec).
import path from "node:path"
import { keepOwnerWords, otherChapters } from "../../../engine/src/sharing.ts"
import { agentState, tellDirector } from "./director/terminal.ts"

/** Kept for every Director of the course; told now only where one is open (a chapter that is closed or paused is never
 *  opened by it: its Director reads them when it starts). False when those words were kept already. */
export function shareOwnerWords(chapter: string, words: string, where?: string): boolean {
  if (!keepOwnerWords(chapter, words, where)) return false
  for (const other of otherChapters(chapter))
    if (agentState(other).name) tellDirector(other, `The owner said in ${path.basename(chapter)}${where ? ` (${where})` : ""}: "${words.trim()}" If it is true of your chapter too, act on it; if not, go on.`)
  return true
}
