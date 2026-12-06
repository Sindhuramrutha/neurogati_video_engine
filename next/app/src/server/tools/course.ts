// The course kit's tools (1 Dec): the course's world, its gallery of discoveries and its threads, to explore from and to
// add to. A creative path between chapters, never a standard to meet (the owner).
import fs from "node:fs"
import path from "node:path"
import { ownerWordsElsewhere, relatedInWords, relatedWork, sceneId } from "../../../../engine/src/sharing.ts"
import { shareOwnerWords } from "../studio.ts"
import { addThread, addToWorld, keepDiscovery, readCourseKit } from "../../../../engine/src/coursekit.ts"
import { imageContent, sheet, workFolder } from "../media/common.ts"
import { lookAtScene } from "../media/eyes.ts"
import { schema, type Content, type Tool } from "./kit.ts"

export const courseTools: Tool[] = [
  {
    name: "course_kit",
    description: "The course kit: what the course's chapters have found so far, to explore from. Its world (palette, papers, type, picture style, recurring materials), its threads (what each chapter taught and the pictures that carried it) and its gallery of discoveries (moments that worked, with a frame of each and why). Material to borrow, transform, continue or answer with something new: not a standard to match. Look at it when you plan, when you board a section, and whenever you want ideas.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    async run(chapter) {
      const kit = readCourseKit(chapter)
      if (!kit.text && !kit.frames.length) return "The course kit is empty: this chapter is among the first. What it finds can start it (add_to_world, add_thread, keep_discovery)."
      const out: Content[] = [{ type: "text", text: `${kit.text}\n\n(The kit's folder: ${kit.folder.replaceAll("\\", "/")}; open a frame there to see it larger.)` }]
      if (kit.frames.length) {
        const shown = kit.frames.slice(-24)
        out.push({ type: "text", text: `The gallery's frames, left to right, top to bottom: ${shown.map((f) => path.basename(f)).join(", ")}` })
        out.push(imageContent(await sheet(shown, path.join(workFolder(chapter, "looks", "course-kit"), "gallery.jpg"), 4, 360)))
      }
      return out
    },
  },
  {
    name: "course_work",
    description: "Work of the course's other chapters that the owner approved, nearest to what you are about to make (`about`: the idea, in a sentence): a sheet of each scene, and where its files are (board, spec, code: you may read them). To learn from, build on, or leave: never a template. Use it before planning a section, and when an idea may already have been shown well.",
    input: schema({ about: { type: "string" } }),
    annotations: { readOnlyHint: true },
    async run(chapter, a) {
      const found = relatedWork(chapter, String(a.about))
      if (!found.length) return "Nothing the owner approved in the other chapters is near this yet."
      const out: Content[] = [{ type: "text", text: relatedInWords(found) }]
      for (const f of found) {
        const kept = path.join(f.chapter, ".director", "looks", sceneId(f.scene), "sheet.jpg")
        const made = path.join(f.chapter, "compositions", sceneId(f.scene), "scene.html")
        // a sheet older than the scene would show work that is no longer there
        const fresh = fs.existsSync(kept) && fs.statSync(kept).mtimeMs >= fs.statSync(made).mtimeMs
        const which = `${path.basename(f.chapter)}, scene ${f.scene}`
        try {
          const picture = fresh ? kept : (await lookAtScene(f.chapter, f.scene)).contact
          out.push({ type: "text", text: `${which}:` }, imageContent(picture))
        } catch {
          out.push({ type: "text", text: `${which}: no picture of it could be made now.` })
        }
      }
      return out
    },
  },
  {
    name: "owner_words",
    description: "What the owner said in the course's other chapters, exactly. With `share`: the owner's own words from your chat, word for word, for the other chapters' Directors (a taste or a problem that may be theirs too; not what is about this chapter only, and nothing of yours added). Notes and answers given in the app are shared by themselves.",
    input: schema({ share: { type: "string" } }, ["share"]),
    run(chapter, a) {
      if (a.share) return shareOwnerWords(chapter, String(a.share)) ? "Shared, in their words." : "Those words were shared already."
      return ownerWordsElsewhere(chapter).join("\n") || "Nothing yet."
    },
  },
  {
    name: "add_to_world",
    description: "Adds to the course's world what this chapter found or grew: a material, a motif, a way pictures are made, a change of palette or paper, a recurring object, with where it lives (a prop, a rig, a file). Optionally `look`: the world for the scene-maker ({ head, body, ink, gold, red, blue, fonts, roles, minPx }), merged into the course's kit/look.json, which every chapter's scene-maker reads when its spec gives none.",
    input: schema({ note: { type: "string" }, look: { type: "object" } }, ["look"]),
    run(chapter, a) {
      addToWorld(chapter, String(a.note ?? ""), a.look as Record<string, unknown> | undefined)
      return "Added to the course's world."
    },
  },
  {
    name: "keep_discovery",
    description: "Keeps a moment that worked in the course's gallery, for later chapters to explore from: a built scene at a second (a frame of it is kept), a short title, the move (what was done, so it can be done again or transformed) and why it worked for the viewer. Keep real discoveries, not every scene.",
    input: schema({ scene: { type: "integer" }, at: { type: "number" }, title: { type: "string" }, move: { type: "string" }, why: { type: "string" } }),
    async run(chapter, a) {
      const scene = Number(a.scene), at = Number(a.at)
      const look = await lookAtScene(chapter, scene, [at])
      const name = keepDiscovery(chapter, { scene, at, title: String(a.title), move: String(a.move), why: String(a.why), frame: look.frames[0] })
      return [{ type: "text", text: `Kept in the course's gallery: ${name}.` }, imageContent(look.contact)]
    },
  },
  {
    name: "add_thread",
    description: "Adds this chapter to one of the course's threads (an idea that runs through chapters: a ladder of creatures, wiring, maps): what it taught under that thread, its terms, and the pictures that carried it (files or descriptions). A thread not there yet is started. A later chapter can pick it up and take it somewhere new.",
    input: schema({ thread: { type: "string" }, taught: { type: "string" }, terms: { type: "string" }, pictures: { type: "string" } }, ["terms", "pictures"]),
    run(chapter, a) {
      addThread(chapter, { thread: String(a.thread), taught: String(a.taught), terms: a.terms as string | undefined, pictures: a.pictures as string | undefined })
      return `Added to the thread "${a.thread}".`
    },
  },
]
