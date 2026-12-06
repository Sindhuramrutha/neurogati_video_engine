// Renders the chapter (every scene with a voice, back to back, voices mixed in) with HyperFrames -> renders/.
//   .\next\tools\engine.ps1 render <chapter folder, or <course>/<chapter>> [draft]
import { renderChapter } from "../render.ts"
import { chapterArg } from "../places.ts"

renderChapter(chapterArg(), process.argv[3] === "draft" ? "draft" : "delivery")
