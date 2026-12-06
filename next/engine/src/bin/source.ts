// Reads a chapter's source again from its files and settings (chapter.json; picture choices in source/pictures.json).
//   .\next\tools\engine.ps1 source <chapter folder, or <course>/<chapter>>
import { chapterArg } from "../places.ts"
import { makeSource } from "../source.ts"

const chapter = chapterArg()
const done = await makeSource(chapter)
console.log(`source: ${done.blocks} blocks, ${done.pictures} pictures (${done.used} used) -> ${chapter}\source\content.md`)
