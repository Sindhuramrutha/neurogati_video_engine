import { mayHelp, ownerWordsElsewhere } from "../../../../engine/src/sharing.ts"
import fs from "node:fs"
import path from "node:path"
import { scenes } from "../../../../engine/src/chapter.ts"
import { readNarration, sceneFolder } from "../../../../engine/src/narration.ts"
import { readPlan, sectionOf, writePlan, type PlanInput } from "../../../../engine/src/plan.ts"
import { askStop, readStops, validStop, sectionPut } from "../../../../engine/src/stops.ts"
import { voiced } from "../../../../engine/src/voice.ts"
import { skillsFolder } from "../../../../engine/src/skills.ts"
import { decide, newConversation } from "../decide.ts"
import { previews } from "../video.ts"
import { inputFinal, thumbnailOf } from "../chapters.ts"
import { startVoicing, voicingState } from "../voicing.ts"
import { schema, type Tool } from "./kit.ts"
import { readSettings, writeSettings } from "../../../../engine/src/source.ts"
import { recordingOf, recordingReport, speechStretches } from "../../../../engine/src/recording.ts"

const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined)
const id = (n: number) => `scene-${String(n).padStart(2, "0")}`
const has = (chapter: string, n: number, f: string) => fs.existsSync(path.join(sceneFolder(chapter, n), f))
const sceneNumber = (chapter: string, v: unknown) => {
  const n = Number(v)
  if (!Number.isInteger(n) || !scenes(chapter).includes(n)) throw new Error(`no scene ${v}: the scenes are ${scenes(chapter).join(", ") || "not planned yet"}`)
  return n
}
const words = (text: string) => text.replace(/\{[^}]*\}/g, "").split(/\s+/).filter(Boolean).length

function status(chapter: string) {
  const plan = readPlan(chapter)
  const stops = readStops(chapter)
  const stop = (k: string) => (stops[k] ? `${stops[k]!.state}${stops[k]!.words ? ` ("${stops[k]!.words}")` : ""}` : "not asked")
  const lines = [`# ${path.basename(chapter)}`, ""]
  const said = ownerWordsElsewhere(chapter)
  if (said.length) lines.push("What the owner said in the other chapters, in their words (where it is true of this one too, act on it):", ...said.slice(-12), "")
  lines.push(`Source: ${fs.existsSync(path.join(chapter, "source", "content.md")) ? "read (source/content.md)" : "NOT READ: ask the owner to add the files in the app"}`)
  const final = inputFinal(chapter)
  lines.push(
    final?.current
      ? `Input: the owner marked it final (${final.at.slice(0, 10)}).`
      : final
        ? `Input: the owner marked it final (${final.at.slice(0, 10)}), but the text has changed since: it may still be in their hands.`
        : "Input: not marked final by the owner yet: they may still be editing it.",
  )
  if (!plan) {
    const intention = path.join(chapter, "plan", "intention.md")
    const choices = path.join(chapter, "plan", "choices.md")
    if (fs.existsSync(intention)) lines.push("", `The owner's intention, given when they started you:\n${fs.readFileSync(intention, "utf8").trim()}`)
    lines.push(
      "Plan: none yet.",
      "",
      fs.existsSync(choices)
        ? "Next: plan/choices.md holds the owner's answers; ask what is still open, then write_plan in the frame they chose."
        : "Next: intake (the intake skill): read the source and its pictures, see what kind of input it is and what it seems to want, then ask the owner two or three rounds of questions (each with options and your recommendation) before any plan; write plan/choices.md.",
    )
    return lines.join("\n")
  }
  lines.push(`Plan: ${plan.sections.length} sections, ${scenes(chapter).length} scenes. Stop "plan": ${stop("plan")}.`, "")
  for (const s of plan.sections) {
    lines.push(`## Section ${s.n}: ${s.title}   (stop "section-${s.n}": ${stop(`section-${s.n}`)})`)
    for (const x of s.scenes) {
      const marks = [
        has(chapter, x.n, "concept.md") && "concept",
        has(chapter, x.n, "script.md") && "script",
        has(chapter, x.n, "handoff.md") && "handoff",
        has(chapter, x.n, "script.md") && voiced(chapter, x.n) && "voice",
        has(chapter, x.n, "scene.html") && "visuals",
        has(chapter, x.n, "review.md") && "reviewed",
      ].filter(Boolean)
      lines.push(`- ${id(x.n)} ${x.title}: ${marks.join(", ") || "planned"}`)
    }
    lines.push("")
  }
  const v = voicingState(chapter)
  lines.push(`Stop "scripts": ${stop("scripts")}.` + (v ? ` Voice: ${v.running ? `speaking (${v.done.length} done, ${v.waiting.length} waiting)` : `${v.done.length} spoken${v.failed.length ? `, ${v.failed.length} failed` : ""}`}.` : ""))
  const all = scenes(chapter)
  const next = (() => {
    if (stops.plan?.state !== "approved") return stops.plan ? 'wait for the owner to approve the plan (or record their words with owner_decided)' : 'ask_stop "plan"'
    if (!fs.existsSync(path.join(chapter, "plan", "story.md")) && all.some((n) => !has(chapter, n, "script.md"))) return "the story (story-and-script skill): plan/story.md"
    if (all.some((n) => !has(chapter, n, "concept.md"))) return "section by section: the lesson (teaching skill) and every scene's concept"
    if (all.some((n) => !has(chapter, n, "script.md"))) return "section by section: the scripts, heard back as someone who knows nothing, and mended"
    if (stops.scripts?.state !== "approved") return stops.scripts ? "wait for the owner to approve the scripts" : 'review every script, then ask_stop "scripts"'
    if (all.some((n) => !voiced(chapter, n))) return "the voice is being made (voice_status); then build the visuals, one section at a time"
    if (!all.some((n) => has(chapter, n, "scene.html")) && stops.look?.state !== "approved") return stops.look ? "wait for the owner to approve the look" : 'the film map (direction skill), the look book and its style frames (look-and-pictures skill), one pilot scene, then ask_stop "look"'
    if (all.some((n) => !has(chapter, n, "scene.html"))) return "each section's visuals, in DIRECTOR.md's order: the chapter's standard looked at again (look_at_standard), its board, pictures, scenes (each looked at as it is built), check_section for what is broken, then its stop"
    const open = plan.sections.find((s) => stops[`section-${s.n}`]?.state !== "approved")
    const todo = plan.sections.find((s) => !sectionPut(stops, s.n))
    if (todo) return `section ${todo.n}: look through its scenes yourself against the chapter's standard, check_section for what is broken, then ask_stop "section-${todo.n}"`
    if (!stops.thumbnail) return `the chapter's thumbnail (read the thumbnails skill first: ${path.join(skillsFolder, "thumbnails", "SKILL.md").replaceAll("\\", "/")}): thumbnail/thumbnail.html, make_thumbnail, then ask_stop "thumbnail"`
    if (stops.thumbnail.state === "changes") return 'the thumbnail, as the owner asked (make_thumbnail), then ask_stop "thumbnail" again'
    if (open) return `wait for the owner's answer on section ${open.n}'s visuals`
    return "every section is approved: the video is made when the owner asks for it (render); until then, nothing more"
  })()
  lines.push("", `Next: ${next}.`)
  return lines.join("\n")
}

export const chapterTools: Tool[] = [
  {
    name: "chapter_status",
    description: "Where the chapter stands: the source, the plan's sections and scenes (what each has), the owner's stops, the voice, and what comes next. Call it first, and whenever you resume.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run: (chapter) => status(chapter),
  },
  {
    name: "read_source",
    description: "The chapter's source (source/content.md) with line numbers: what the video teaches, nothing more. Read it in parts with from_line and lines (at most 400 a call).",
    input: schema({ from_line: { type: "integer", minimum: 1 }, lines: { type: "integer", minimum: 1, maximum: 400 } }, ["from_line", "lines"]),
    annotations: { readOnlyHint: true },
    run(chapter, a) {
      const text = read(path.join(chapter, "source", "content.md"))
      if (!text) throw new Error("the source is not read yet: the owner adds the files in the app (Source)")
      const all = text.split("\n")
      const from = Number(a.from_line ?? 1)
      const part = all.slice(from - 1, from - 1 + Number(a.lines ?? 400))
      return `${part.map((l, i) => `${from + i}\t${l}`).join("\n")}\n\n(lines ${from}-${from + part.length - 1} of ${all.length})`
    },
  },
  {
    name: "search_source",
    description: "Finds the source's paragraphs that contain every word of the query (any case), with their line numbers. The only place to look things up: the video teaches the source and nothing outside it.",
    input: schema({ query: { type: "string" } }),
    annotations: { readOnlyHint: true },
    run(chapter, a) {
      const text = read(path.join(chapter, "source", "content.md")) ?? ""
      const terms = String(a.query).toLowerCase().split(/\s+/).filter(Boolean)
      const hits: string[] = []
      let line = 1
      for (const para of text.split(/\n\s*\n/)) {
        if (terms.every((t) => para.toLowerCase().includes(t))) hits.push(`line ${line}:\n${para.trim()}`)
        line += para.split("\n").length + 1
      }
      return hits.length ? hits.slice(0, 20).join("\n\n") + (hits.length > 20 ? `\n\n(${hits.length - 20} more)` : "") : "Nothing in the source matches."
    },
  },
  {
    name: "list_pictures",
    description:
      "The source's pictures that belong to the lesson: those the final text (source/content.md, as the owner edited it) still marks, with their sizes. Look at one with your file tools. A picture in source/pictures/ that the final text does not mark was removed by the owner: never use it.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run(chapter) {
      const list = JSON.parse(read(path.join(chapter, "source", "pictures.json")) ?? "[]") as { file: string; use: boolean; size?: string }[]
      const final = read(path.join(chapter, "source", "content.md")) ?? ""
      const used = list.filter((p) => p.use && final.includes(p.file))
      const removed = list.filter((p) => p.use && !final.includes(p.file)).length
      const note = removed ? `\n\n(${removed} more picture(s) are in source/pictures/ but the owner removed them from the text: they are not part of the lesson. Never use, show or ask about them.)` : ""
      return (used.length ? used.map((p) => `source/${p.file}${p.size ? `  (${p.size})` : ""}`).join("\n") : "No pictures in the final text.") + note
    },
  },
  {
    name: "write_plan",
    description:
      "Writes the plan: who it is for, then the sections (a title, and 3-4 lines on what each covers and why), each with its scenes (a title, 2-3 lines of direction, and its share of the source in the source's own words, with its [picture: pictures/...] marks). Scenes are numbered through the chapter. Writing it again replaces it. Then ask_stop \"plan\".",
    input: schema({
      learners: { type: "string" },
      sections: {
        type: "array",
        items: schema({
          title: { type: "string" },
          purpose: { type: "string" },
          scenes: { type: "array", items: schema({ title: { type: "string" }, direction: { type: "string" }, content: { type: "string" } }) },
        }),
      },
    }),
    run(chapter, a) {
      const plan = writePlan(chapter, a as unknown as PlanInput)
      const help = mayHelp(chapter, plan.sections.map((s) => `${s.title} ${s.scenes.map((x) => x.title).join(" ")}`).join(" "), 5)
      const warn = plan.changed.length
        ? `\nCareful: scene(s) ${plan.changed.join(", ")} already hold work (a concept, script, voice or build) and now have a different share of the source. Read each one and redo what no longer matches.`
        : ""
      return `The plan is written: ${plan.sections.length} sections, ${plan.sections.reduce((t, s) => t + s.scenes.length, 0)} scenes (plan/plan.md, compositions/scene-NN/content.md). The owner sees it in the app.${warn}${help ? `\n${help}` : ""}`
    },
  },
  {
    name: "read_plan",
    description: "The plan as written (plan/plan.md), and what has been taught so far (plan/taught.md).",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run: (chapter) => [read(path.join(chapter, "plan", "plan.md")) ?? "No plan yet.", read(path.join(chapter, "plan", "taught.md")) ?? ""].join("\n\n---\n\n"),
  },
  {
    name: "read_scene",
    description: "Everything a scene has: its content (share of the source), concept, script, hand-off, cue times and review.",
    input: schema({ scene: { type: "integer" } }),
    annotations: { readOnlyHint: true },
    run(chapter, a) {
      const n = sceneNumber(chapter, a.scene)
      const folder = sceneFolder(chapter, n)
      const plan = readPlan(chapter)
      const s = plan && sectionOf(plan, n)
      const x = s?.scenes.find((y) => y.n === n)
      const parts = [`# ${id(n)}${x ? `: ${x.title}` : ""}${s ? ` (section ${s.n}: ${s.title})` : ""}`, x ? `Direction: ${x.direction}` : ""]
      for (const f of ["content.md", "concept.md", "script.md", "handoff.md", "cues.json", "review.md"]) {
        const t = read(path.join(folder, f))
        if (t) parts.push(`## ${f}\n${t.trim()}`)
      }
      return parts.filter(Boolean).join("\n\n")
    },
  },
  {
    name: "write_scene",
    description:
      "Writes one of a scene's files: concept (what it is for, what the viewer must understand, how it gets there), script (only what the teacher says, with {cue-name} marks before the words they belong to; about 300-450 words), or handoff (where it ended, the idea it closed on, what it promised). A changed script is spoken again with voice_again (once the owner has approved the scripts: no need to ask them).",
    input: schema({ scene: { type: "integer" }, file: { type: "string", enum: ["concept", "script", "handoff"] }, text: { type: "string" } }),
    run(chapter, a) {
      const n = sceneNumber(chapter, a.scene)
      const text = String(a.text ?? "").trim()
      if (!text) throw new Error("the text is empty")
      const file = path.join(sceneFolder(chapter, n), `${a.file}.md`)
      const notes: string[] = []
      if (a.file === "script") {
        if (!/\{[a-z0-9-]+\}/i.test(text)) throw new Error("a script needs its cue marks: {cue-name} just before the word where something appears or changes on screen")
        const count = words(text)
        if (count < 200 || count > 600) notes.push(`it is ${count} spoken words (a scene is usually 300-450)`)
        if (/^#|\*\*|\[F\d/m.test(text)) notes.push("headings, bold and [F#] marks are never spoken: plain paragraphs read best")
      }
      fs.writeFileSync(file, text + "\n")
      if (a.file === "script") {
        const spoken = readNarration(file)
        notes.unshift(`${spoken.words.length} words, ${spoken.cues.length} cues`)
      }
      return `Written: ${path.relative(chapter, file).replaceAll("\\", "/")}${notes.length ? ` (${notes.join("; ")})` : ""}.`
    },
  },
  {
    name: "voice_again",
    description:
      "Speaks again, now, the scenes whose script changed since their voice (or only the scenes you name): yours to do once the owner has approved the scripts, without asking them again. A built scene is moved to its new voice by code where it can be; the app tells you which ones you must time again.",
    input: schema({ scenes: { type: "array", items: { type: "integer" } } }, []),
    run(chapter, a) {
      const s = readStops(chapter).scripts
      if (s?.state !== "approved" && !s?.before) throw new Error('the owner has not approved the scripts yet: ask_stop "scripts" first (approving them starts the voice)')
      const only = Array.isArray(a.scenes) && a.scenes.length ? (a.scenes as unknown[]).map((n) => sceneNumber(chapter, n)) : undefined
      const stale = scenes(chapter).filter((n) => fs.existsSync(path.join(sceneFolder(chapter, n), "script.md")) && !voiced(chapter, n) && (!only || only.includes(n)))
      if (!stale.length) return `Nothing to speak again: ${only ? `scene${only.length === 1 ? "" : "s"} ${only.join(", ")} already speak${only.length === 1 ? "s" : ""}` : "every scene already speaks"} its script as it is now.`
      const v = startVoicing(chapter, only)
      return `Speaking again: scene${stale.length === 1 ? "" : "s"} ${stale.join(", ")} (${v.waiting.length} waiting in all). voice_status shows how it goes; the app tells you when a built scene needs timing again.`
    },
  },
  {
    name: "write_taught",
    description: "Writes plan/taught.md: every scene's headline, a 'you are here' mark, and what has been taught so far.",
    input: schema({ text: { type: "string" } }),
    run(chapter, a) {
      fs.mkdirSync(path.join(chapter, "plan"), { recursive: true })
      fs.writeFileSync(path.join(chapter, "plan", "taught.md"), String(a.text).trim() + "\n")
      return "Written: plan/taught.md."
    },
  },
  {
    name: "ask_stop",
    description: 'Asks the owner to look and approve, at one of their stops: "plan", "scripts", "look" (the look book, its style frames, one pilot scene), "section-N" (that section\'s visuals), or "thumbnail" (the chapter\'s thumbnail, made with make_thumbnail). Say in note what to look at. Nothing goes on past the stop until they answer, here in your chat: then record their words with owner_decided.',
    input: schema({ stop: { type: "string" }, note: { type: "string" } }),
    run(chapter, a) {
      const stop = String(a.stop)
      if (!validStop(stop)) throw new Error('a stop is "plan", "scripts", "look", "section-N" or "thumbnail"')
      if (stop.startsWith("section-") && previews(chapter)[`check-${stop.slice(8)}`]?.state === "making")
        return `Section ${stop.slice(8)} is still being looked through: what is broken in it, if anything, is written here in a moment. Mend that first, then ask this stop again. (The owner has not been asked yet.)`
      if (stop === "thumbnail" && !thumbnailOf(chapter))
        return "There is no thumbnail yet: write thumbnail/thumbnail.html and make_thumbnail first. (The owner has not been asked.)"
      askStop(chapter, stop, String(a.note ?? ""))
      if (stop.startsWith("section-")) newConversation(chapter)
      if (stop === "thumbnail") return 'The owner is asked to approve the thumbnail; the app shows it on the Video page. Tell them in your chat, then end your turn: nothing more is asked, and no render unless the owner asks for one.'
      return `The owner is asked to approve "${stop}"; the app shows it. Tell them in your chat too${stop.startsWith("section-") ? ", then go on with what the app tells you next (or end your turn if nothing is said)" : ""}.`
    },
  },
  {
    name: "owner_decided",
    description: "Records the owner's decision at a stop, as they gave it in your chat: approved, or changes wanted (their words). Approving the scripts starts the voice for every scene that has a script.",
    input: schema({ stop: { type: "string" }, approved: { type: "boolean" }, words: { type: "string" } }, ["words"]),
    run(chapter, a) {
      const d = decide(chapter, String(a.stop), Boolean(a.approved), String(a.words ?? ""))
      return `Recorded: "${d.stop}" ${d.state}.${d.voicing ? ` ${d.voicing}.` : ""}`
    },
  },
  {
    name: "voice_status",
    description: "The voice: which scenes are spoken (their length and cue count), which are waiting or being spoken, and any that failed.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run(chapter) {
      const v = voicingState(chapter)
      const lines = scenes(chapter).map((n) => {
        const cues = read(path.join(sceneFolder(chapter, n), "cues.json"))
        if (cues && voiced(chapter, n)) {
          const c = JSON.parse(cues) as { duration: number; cues: Record<string, number> }
          return `${id(n)}: spoken, ${c.duration.toFixed(0)} s, ${Object.keys(c.cues).length} cues`
        }
        if (!has(chapter, n, "script.md")) return `${id(n)}: no script`
        if (v?.running && (v.speaking ?? []).includes(n)) return `${id(n)}: being spoken now`
        if (v?.running && v.waiting.includes(n)) return `${id(n)}: waiting its turn`
        return `${id(n)}: not spoken (the scripts are not approved, or changed since, or the course's voice changed)`
      })
      if (v?.failed.length) lines.push("", ...v.failed.map((f) => `${id(f.scene)} failed: ${f.error}`))
      if (recordingOf(chapter) && scenes(chapter).length && scenes(chapter).every((n) => has(chapter, n, "script.md")))
        try {
          lines.push("", recordingReport(chapter))
        } catch (e) {
          lines.push("", `The recording could not be placed: ${(e as Error).message}`)
        }
      return lines.join("\n")
    },
  },
  {
    name: "set_narration",
    description:
      'Makes a recording the narration, when the owner says so: the voice of every scene is then its piece of that recording, cut in the pauses between scenes, not a voice the app speaks. Give `recording`: a sound file of the chapter (as read_source lists it, e.g. "source/inputs/story.wav"); `recording: ""` goes back to the course\'s voice. Then every scene\'s script must be exactly the recording\'s words, in order, nothing left out or added (cue marks are free); the scenes together cover the whole recording. voice_status then says how the words sit on it and where the script may differ from what is read.',
    input: schema({ recording: { type: "string" } }),
    run(chapter, a) {
      const rec = String(a.recording ?? "").trim().replaceAll("\\", "/")
      const settings = readSettings(chapter)
      if (!rec) {
        delete settings.narration
        writeSettings(chapter, settings)
        return "The narration is the course's voice again; the scenes are spoken again when the voice runs."
      }
      const file = path.resolve(chapter, rec)
      if (!file.startsWith(path.resolve(chapter) + path.sep) || !fs.existsSync(file)) throw new Error(`no file ${rec} in the chapter`)
      if (!/\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|webm|mp4|mov|mkv)$/i.test(file)) throw new Error(`${rec} is not a recording`)
      const heard = speechStretches(file)
      settings.narration = { recording: path.relative(chapter, file).replaceAll("\\", "/") }
      writeSettings(chapter, settings)
      const clock = `${Math.floor(heard.total / 60)}:${String(Math.round(heard.total % 60)).padStart(2, "0")}`
      return `The narration is now ${settings.narration.recording} (${clock}, ${heard.stretches.length} stretches of speech between pauses). Write every scene's script as exactly its words, in order, each scene ending where the reader pauses; once the scripts are approved the voice cuts each scene's piece of it, and voice_status says how it fits.`
    },
  },
]
