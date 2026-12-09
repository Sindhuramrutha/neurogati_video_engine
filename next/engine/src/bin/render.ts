import { renderChapter } from "../render.ts"
import { chapterArg } from "../places.ts"

renderChapter(chapterArg(), process.argv[3] === "draft" ? "draft" : "delivery")
