// The Director's tools for the look and for watching its own work: the prop room, a picture of a page.
import { execFile } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { repo } from "../../../../engine/src/places.ts"
import { programs } from "../../../../engine/src/platform.ts"
import { keepRig, propRoom, inProps } from "../../../../engine/src/props.ts"
import { newConversation } from "../decide.ts"
import { directorSettings } from "../director/agents.ts"
import { reportProblem } from "../problems.ts"
import { addCredit, imageContent, readCredits, runFfmpeg, sheet, shoot, small } from "../media/common.ts"
import { isPromo } from "../../../../engine/src/promo.ts"
import { settleThumbnail, thumbnailBase } from "../../../../engine/src/thumbnail.ts"
import { pictureSources } from "../media/sources.ts"
import { schema, type Content, type Tool } from "./kit.ts"

export const craftTools: Tool[] = [
  {
    name: "prop_room",
    description: "What the course's prop room holds: things drawn properly once, for every chapter (a real brain in all its regions from one viewpoint, turning, taken apart). Look here before finding or drawing anything.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run: (chapter) => inProps(chapter) || "The prop room is empty.",
  },
  {
    name: "use_prop",
    description: "Takes props into a scene's assets/ (or, without a scene, into plan/look/ for a style frame), with their credit.",
    input: schema({ props: { type: "array", items: { type: "string" } }, scene: { type: "integer" } }, ["scene"]),
    run(chapter, a) {
      const room = propRoom(chapter)
      const out: string[] = []
      for (const name of a.props as string[]) {
        const [id = "", ...rest] = String(name).split("/")
        const set = room.find((s) => s.id === id)
        const item = set?.items.find((i) => i.file === rest.join("/"))
        if (!set || !item) throw new Error(`no such prop: ${name} (prop_room lists them)`)
        const to = a.scene !== undefined ? path.join(chapter, "compositions", `scene-${String(Number(a.scene)).padStart(2, "0")}`, "assets") : path.join(chapter, "plan", "look")
        fs.mkdirSync(to, { recursive: true })
        const file = path.join(to, `${set.id}-${item.file.replaceAll("/", "-")}`)
        fs.copyFileSync(path.join(set.folder, item.file), file)
        const rel = path.relative(chapter, file).replaceAll("\\", "/")
        if (a.scene !== undefined) addCredit(chapter, { file: rel, scene: Number(a.scene), ...set.credit })
        out.push(rel)
      }
      return `Taken: ${out.join(", ")}.`
    },
  },
  {
    name: "frame_shot",
    description: "Takes a 1920 x 1080 picture of an HTML page of this chapter (a style frame, plan/look/frame-N.html), beside it as PNG, and shows it to you.",
    input: schema({ page: { type: "string" } }),
    async run(chapter, a) {
      const page = path.resolve(chapter, String(a.page))
      if (!page.startsWith(path.resolve(chapter) + path.sep) || !fs.existsSync(page)) throw new Error(`no such page in this chapter: ${a.page}`)
      const out = page.replace(/\.html?$/i, "") + ".png"
      await shoot(page, out, 1920, 1080, 8000)
      const look = await small(out, out.replace(/\.png$/, ".small.jpg"), 960)
      const content: Content[] = [{ type: "text", text: `${path.relative(chapter, out).replaceAll("\\", "/")}:` }, imageContent(look)]
      fs.rmSync(look, { force: true })
      return content
    },
  },
  {
    // the chapter's thumbnail (4 Dec, the owner): one per chapter, made by its own Director when every section is with
    // the owner; YouTube's size, 1280 x 720, under its 2 MB
    name: "make_thumbnail",
    description:
      "Takes the chapter's thumbnail: thumbnail/thumbnail.html (1280 x 720, its pictures beside it in thumbnail/) as a picture named after the chapter, thumbnail/Chapter N - Name - thumbnail.png (a JPEG when the PNG would pass YouTube's 2 MB), and shows it to you full size and as small as it is seen in a list. Read the thumbnails skill first (next/skills/thumbnails/SKILL.md in the app). Then ask_stop \"thumbnail\".",
    input: schema({}),
    async run(chapter) {
      const folder = path.join(chapter, "thumbnail")
      const page = path.join(folder, "thumbnail.html")
      if (!fs.existsSync(page)) throw new Error("no thumbnail/thumbnail.html yet: write it first (the thumbnails skill)")
      // taken under a working name, then given the chapter's own (settleThumbnail: the older picture goes)
      const png = path.join(folder, ".shot.png")
      const jpg = path.join(folder, ".shot.jpg")
      fs.rmSync(jpg, { force: true })
      await shoot(page, png, 1280, 720, 8000)
      let shot = png
      if (fs.statSync(png).size > 2_000_000) {
        await runFfmpeg(["-i", png, "-q:v", "2", "-frames:v", "1", jpg])
        fs.rmSync(png, { force: true })
        shot = jpg
      }
      const named = path.join(folder, `${thumbnailBase(chapter)}${path.extname(shot)}`)
      fs.renameSync(shot, named)
      const file = path.join(chapter, settleThumbnail(chapter) ?? path.relative(chapter, named))
      // as it is seen: full, and the size of a list beside a playing video (about 168 x 94)
      const look = await small(file, path.join(folder, ".look.jpg"), 1280)
      const tiny = await small(file, path.join(folder, ".tiny.jpg"), 168)
      const kb = Math.round(fs.statSync(file).size / 1000)
      const out: Content[] = [{ type: "text", text: `thumbnail/${path.basename(file)} (${kb} KB). Full size, then as small as it is seen in a list:` }, imageContent(look), imageContent(tiny)]
      // the series (6 Dec, the owner: "they can look each other's thumbnail ... consistency ... and complement each other"):
      // the other chapters' thumbnails beside this one, every time, yours first
      const course = path.dirname(chapter)
      const others = fs
        .readdirSync(course)
        .map((d) => path.join(course, d))
        .filter((d) => path.resolve(d) !== path.resolve(chapter) && !isPromo(d) && fs.existsSync(path.join(d, "chapter.json")))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((d) => {
          const t = settleThumbnail(d)
          return t ? path.join(d, t) : undefined
        })
        .filter((f): f is string => !!f)
      let row: string | undefined
      if (others.length) {
        row = await sheet([file, ...others], path.join(folder, ".series.jpg"), Math.min(4, others.length + 1), 400)
        out.push({ type: "text", text: `The series: yours first, then the ${others.length} other chapter thumbnail${others.length === 1 ? "" : "s"} made so far (${others.map((f) => path.basename(path.dirname(path.dirname(f)))).join(", ")}). Keep their frame exactly (the course kit says it); make your main picture and your row of round pictures your own (the thumbnails skill, One series).` }, imageContent(row))
      } else out.push({ type: "text", text: "No other chapter has a thumbnail yet: yours sets the series' frame (the thumbnails skill, One series)." })
      fs.rmSync(look, { force: true })
      fs.rmSync(tiny, { force: true })
      if (row) fs.rmSync(row, { force: true })
      return out
    },
  },
  {
    name: "report_problem",
    description: "Something is wrong with the app itself (a tool fails or misleads, a render differs from the scene, something you need is missing). Say what happened, where, and what you did instead, in three lines at most. It is kept for the people who mend the app; never change the app's own files. Then go on with your work.",
    input: schema({ problem: { type: "string" } }),
    run(chapter, a) {
      reportProblem(chapter, a.problem)
      return "Kept for the people who mend the app. Go on."
    },
  },
  {
    name: "part_done",
    description: "The scenes of this conversation are built, looked at and have their review.md: the app gives the rest of the section (in a new conversation if the app is set so). Write what the next needs to know in plan/boards/section-N.md (two lines) and compositions/_rig/README.md first. Then do what its answer says.",
    input: schema({}),
    run(chapter) {
      // one conversation (the owner, 26 Nov): nothing opens a new one, so the Director goes on itself (27 Nov: chapter 9
      // ended its turn here mid-review, waiting for a conversation that never came, and stood still five hours)
      if (!directorSettings().newConversation) return "Noted. Go on with what is left yourself, in this conversation: there is no new one. End your turn only when you ask a stop or nothing is left."
      newConversation(chapter)
      return "Noted. End your turn now: the app opens the next conversation."
    },
  },
  {
    name: "picture_sources",
    description: "The pictures this chapter's built scenes show that nobody recorded a source for, with their scenes. Found, generated and prop pictures are recorded by themselves; what you cut, crop or compose from them, the source's own figures and what you draw as a file are not: record those with record_source.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run(chapter) {
      const all = pictureSources(chapter)
      const open = all.filter((p) => !p.credits.length)
      return `${all.length - open.length} of ${all.length} pictures shown have a source.${open.length ? `\nNo source recorded:\n${open.map((p) => `- ${p.file} (scene ${p.scenes.join(", ")})`).join("\n")}` : ""}`
    },
  },
  {
    name: "record_source",
    description: "Records where pictures come from. `files`: paths in the chapter (compositions/...). Either `from`: the recorded pictures they were made from (their credits are then theirs); or title, author, source and licence, as the place it came from states them (the source's own figure: the book and its rights holder, licence \"permission needed\" unless the owner has it; drawn by you: \"drawn for this video\"). Only what you know: never guess a licence.",
    input: schema({ files: { type: "array", items: { type: "string" } }, from: { type: "array", items: { type: "string" } }, title: { type: "string" }, author: { type: "string" }, source: { type: "string" }, licence: { type: "string" }, url: { type: "string" } }, ["from", "title", "author", "source", "licence", "url"]),
    run(chapter, a) {
      const files = (a.files as string[]).map((f) => String(f).replaceAll("\\", "/"))
      const from = ((a.from as string[] | undefined) ?? []).map((f) => String(f).replaceAll("\\", "/"))
      for (const f of files) if (path.relative(chapter, path.resolve(chapter, f)).startsWith("..") || !fs.existsSync(path.join(chapter, f))) throw new Error(`no such picture in this chapter: ${f}`)
      const known = new Set(readCredits(chapter).map((c) => c.file))
      const missing = from.filter((f) => !known.has(f))
      if (missing.length) throw new Error(`no source is recorded for ${missing.join(", ")}: record that first`)
      if (!from.length && !(a.source && a.licence)) throw new Error("give `from`, or a source and its licence")
      for (const file of files)
        addCredit(chapter, { file, scene: Number(/scene-(\d+)/.exec(file)?.[1] ?? 0), title: String(a.title ?? ""), author: String(a.author ?? ""), source: String(a.source ?? ""), licence: String(a.licence ?? ""), url: String(a.url ?? ""), ...(from.length ? { from } : {}) })
      return `Recorded for ${files.length}.`
    },
  },
  {
    name: "make_scenes",
    description: "Builds scenes with the app's scene-maker (next/kit/scenes, README in compositions/_rig/SCENE-MAKER.md): a section's spec in the chapter (plan/scenes/section-N.mjs) becomes each scene's scene.html and sounds.json, every beat timed by the voice's words, the leaf written as a page, the camera kept inside each picture. Give the spec's path and, to build only some, their numbers. Run it again after a new voice or an edited spec.",
    input: schema({ spec: { type: "string" }, scenes: { type: "array", items: { type: "integer" } } }, ["scenes"]),
    async run(chapter, a) {
      const spec = path.resolve(chapter, String(a.spec))
      if (path.relative(chapter, spec).startsWith("..") || !fs.existsSync(spec)) throw new Error(`no such spec in this chapter: ${a.spec}`)
      const nums = ((a.scenes as number[] | undefined) ?? []).map((n) => String(Number(n)))
      const made = await new Promise<string>((resolve, reject) =>
        execFile(programs.node, [path.join(repo, "next", "kit", "scenes", "make.mjs"), chapter, spec, ...nums], { cwd: chapter, timeout: 300_000, windowsHide: true, maxBuffer: 8 << 20 },
          (error, stdout, stderr) => (error ? reject(new Error((stderr || stdout || error.message).trim().slice(-2000))) : resolve(stdout.trim()))))
      return made ? `Built:\n${made}\nLook at them (look_at_scene) before going on.` : "Nothing built: no scene in the spec matched."
    },
  },
  {
    name: "keep_rig",
    description: "Keeps a rig (a script in compositions/_rig/ that other scenes and chapters can use: a sea, a soil, a muscle, a stage) for the whole course, with what it does and how it is called, in three lines at most. Every later chapter gets it.",
    input: schema({ file: { type: "string" }, about: { type: "string" } }),
    run(chapter, a) {
      const name = path.basename(String(a.file))
      const from = path.join(chapter, "compositions", "_rig", name)
      if (!/\.js$/.test(name) || !fs.existsSync(from)) throw new Error(`no such rig: compositions/_rig/${name}`)
      keepRig(chapter, name, String(a.about ?? ""))
      return `Kept for the course: ${name}.`
    },
  },
]
