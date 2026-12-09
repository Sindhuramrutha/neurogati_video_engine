import { chapterTools } from "./chapter.ts"
import type { Tool } from "./kit.ts"
import { craftTools } from "./craft.ts"
import { courseTools } from "./course.ts"
import { mediaTools } from "./media.ts"
import { videoTools } from "./video.ts"

export type { Content, Tool } from "./kit.ts"
export const tools: Tool[] = [...chapterTools, ...craftTools, ...courseTools, ...mediaTools, ...videoTools]
