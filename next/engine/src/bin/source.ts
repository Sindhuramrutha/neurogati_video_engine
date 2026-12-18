import { chapterArg } from "../places.ts"
import { makeSource } from "../source.ts"

const chapter = chapterArg()
const done = await makeSource(chapter)
console.log(`source: ${done.blocks} blocks, ${done.pictures} pictures (${done.used} used) -> ${chapter}\source\content.md`)
