import { factsInWords, factsOf } from "../facts.ts"
import { describeIdentity, readIdentity } from "../../../../engine/src/identity.ts"
import { scenes } from "../../../../engine/src/chapter.ts"
import fs from "node:fs"
import path from "node:path"
import { sceneFolder } from "../../../../engine/src/narration.ts"
import { readPlan } from "../../../../engine/src/plan.ts"
import { readStops } from "../../../../engine/src/stops.ts"
import { imageContent, safeName, sheet, workFolder } from "../media/common.ts"
import { makeDiagram } from "../media/diagrams.ts"
import { lookAtScene } from "../media/eyes.ts"
import { breaksOf } from "../media/lint.ts"
import { playing, surfaces } from "../media/stage.ts"
import { blockVars, hyperframes, lastJson, registryBlocks, searchBlocks } from "../media/hyperframes.ts"
import { cutOut, estimate, generators, makeImage, type Size } from "../media/images.ts"
import { ENTERS, GRADES, KINDS, MOVES, saveBackgrounds, type Backgrounds } from "../../../../engine/src/backdrop.ts"
import { saveSounds, sounds, type Sound } from "../../../../engine/src/sounds.ts"
import { findPictures, keepPicture, pictureSources } from "../media/pictures.ts"
import { schema, type Content, type Tool } from "./kit.ts"

const sceneOf = (chapter: string, v: unknown) => {
  const n = Number(v)
  if (!scenes(chapter).includes(n)) throw new Error(`no scene ${v}`)
  return n
}

export const mediaTools: Tool[] = [
  {
    name: "course_identity",
    description: "The course's identity: its brand (colours, title font, logo: for the frame only, meaning titles, section cards, lower thirds, intro and outro; scene colours and type are yours, taken from the subject), its voice, its music and the finish the app adds over the film.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run: (chapter) => describeIdentity(chapter),
  },
  {
    name: "list_blocks",
    description:
      "Searches HyperFrames' registry of about 450 ready-made, animated pieces to build scenes from: kinetic typography, transitions, backgrounds, textures, maps, data charts, 3D, camera moves, reveals, title cards, lower thirds. Give a few words of what you need (\"map\", \"kinetic type\", \"camera\", \"chart bar\", \"paper texture\"); with no words, the categories and how many each has. Install one with use_block, then adapt it to the scene.",
    input: schema({ search: { type: "string" } }, ["search"]),
    annotations: { readOnlyHint: true },
    run(_, a) {
      const search = String(a.search ?? "").trim()
      if (!search) {
        const counts = new Map<string, number>()
        for (const b of registryBlocks()) for (const t of b.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
        const top = [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 40)
        return `${registryBlocks().length} pieces. Search by need; the commonest tags:\n${top.map(([t, n]) => `${t} (${n})`).join(", ")}`
      }
      const found = searchBlocks(search)
      if (!found.length) return `Nothing matches "${search}": try fewer or other words.`
      return (
        found
          .slice(0, 30)
          .map((b) => `- ${b.name} (${b.kind}): ${b.title}. ${b.description.slice(0, 160)}${b.seconds ? ` (${b.seconds} s)` : ""}`)
          .join("\n") + (found.length > 30 ? `\n(${found.length - 30} more: narrow the search)` : "")
      )
    },
  },
  {
    name: "use_block",
    description: "Installs a registry piece (from list_blocks) into the chapter, its colours and fonts filled from the course's look, and returns the snippet to place it in a scene (its files under compositions/). Adapt it freely.",
    input: schema({ block: { type: "string" }, vars: { type: "object" } }, ["vars"]),
    async run(chapter, a) {
      const block = registryBlocks().find((b) => b.name === a.block)
      if (!block) throw new Error(`no registry piece ${a.block}: list_blocks finds them`)
      const vars = { ...blockVars(block, readIdentity(chapter).look.tokens), ...((a.vars as Record<string, string>) ?? {}) }
      const out = await hyperframes(["add", block.name, "--dir", chapter, "--json", "--no-clipboard", "--vars", JSON.stringify(vars)], chapter)
      const r = lastJson<{ files?: string[]; written?: string[]; snippet?: string }>(out)
      return `Installed ${block.name} (${(r.written ?? r.files ?? []).join(", ")}).\nIts settings from the course's look: ${JSON.stringify(vars)}\nPlace it with:\n${r.snippet ?? out.trim()}`
    },
  },
  {
    name: "find_pictures",
    description:
      "Searches free archives, museums and photo libraries for real pictures of a subject and shows you the candidates, small, each with an id and its credit. Only free licences: public domain, CC0, CC BY, CC BY-SA, and the free-to-use licences of Pexels and Pixabay (modern photographs, good for backgrounds). Name sources to search only some: the museums (met, aic, cleveland, smithsonian), history and medicine (wellcome, europeana, wikimedia), drawings of the body and the cell (servier, bioicons, wikimedia-vector: bioicons and wikimedia-vector are vector drawings whose parts you can colour, take apart and animate), living things (phylopic for silhouettes, inaturalist for photographs), small marks and symbols (iconify), old prints (smk), space (nasa), modern photographs (pexels, pixabay), or everything (openverse). Look, then keep_picture the one that truly shows the subject, or none. A real person or work is only ever shown as their real picture.",
    input: schema({ subject: { type: "string" }, sources: { type: "array", items: { type: "string" } }, count: { type: "integer", minimum: 1, maximum: 12 } }, ["sources", "count"]),
    async run(chapter, a) {
      const r = await findPictures(chapter, String(a.subject), a.sources as string[] | undefined, Number(a.count ?? 8))
      const lines = r.shown.map((s, i) => `${i + 1}. id ${s.candidate.id}: "${s.candidate.title}"${s.candidate.author ? `, ${s.candidate.author}` : ""}. ${s.candidate.source}, ${s.candidate.licence}.`)
      const head = `${r.shown.length} candidate(s) for "${a.subject}" (sources: ${(a.sources as string[] | undefined)?.join(", ") ?? pictureSources().join(", ")}).${r.errors.length ? ` Not answering: ${r.errors.join("; ")}.` : ""}`
      if (!r.shown.length) return head
      const contact = await sheet(r.shown.map((s) => s.file), path.join(workFolder(chapter, "finds"), `${safeName(String(a.subject))}.jpg`), 4, 220)
      return [{ type: "text", text: `${head}\nOn the sheet, left to right, top to bottom:\n${lines.join("\n")}` }, imageContent(contact)] as Content[]
    },
  },
  {
    name: "keep_picture",
    description: "Keeps a candidate from find_pictures full-size in a scene's assets/ under the name you give, and adds its credit to the chapter's credits.",
    input: schema({ candidate: { type: "string" }, scene: { type: "integer" }, name: { type: "string" } }),
    async run(chapter, a) {
      const r = await keepPicture(chapter, String(a.candidate), sceneOf(chapter, a.scene), String(a.name))
      return `Kept: ${r.file} (from the scene folder: assets/${r.file.split("/assets/")[1]}). Credit: ${r.credit}.`
    },
  },
  {
    name: "image_generators",
    description: "The AI image generators and whether each can be used now (its key set): free ones and paid ones with their price per image. Ask the owner once per chapter which to use, with your recommendation.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run: () =>
      generators()
        .map((g) => `- ${g.id}: ${g.name} (${g.model}). ${g.price ? `about $${g.price} an image` : "free"}. ${g.ready ? "Ready." : "No key yet (the owner can add it on the Keys page)."} ${g.about}`)
        .join("\n"),
  },
  {
    name: "estimate_images",
    description: "What a number of images from one generator would cost. Tell the owner before making paid images, and wait for their yes.",
    input: schema({ generator: { type: "string" }, count: { type: "integer", minimum: 1 } }),
    annotations: { readOnlyHint: true },
    run(_, a) {
      const e = estimate(String(a.generator), Number(a.count))
      return e.free ? `${e.count} image(s) from ${e.generator}: free.` : `${e.count} image(s) from ${e.generator} (${e.model}): about $${e.dollars.toFixed(2)}.`
    },
  },
  {
    name: "make_image",
    description:
      "Makes one image with an AI generator from a description and keeps it in a scene's assets/ (PNG). Describe what to show, its style (in the course's look) and its framing; for a background, say it fills the whole frame, edge to edge, with no frame, border, mount or paper edge drawn round it (a style word like “an old plate” or “on paper” draws one). The app removes a free generator's stamp itself. NEVER a real person, a real artwork or a recognisable real thing: those are only shown as their real pictures (find_pictures). Paid generators only after the owner agreed. `references`: up to 3 or 4 pictures of the chapter (paths from the chapter, e.g. a character's sheet) the new one is made from, so a character stays itself from scene to scene: say in the prompt what to keep from each (\"the farmer of the first picture, same face, clothes and colours\"); cloudflare, gemini and openai (not yet tried here) take them.",
    input: schema(
      { generator: { type: "string" }, prompt: { type: "string" }, scene: { type: "integer" }, name: { type: "string" }, size: { type: "string", enum: ["landscape", "portrait", "square"] }, references: { type: "array", items: { type: "string" } } },
      ["size", "references"],
    ),
    async run(chapter, a) {
      const refs = Array.isArray(a.references) ? (a.references as unknown[]).map(String) : []
      const r = await makeImage(chapter, String(a.generator), String(a.prompt), (a.size as Size) ?? "landscape", sceneOf(chapter, a.scene), String(a.name), refs)
      return [{ type: "text", text: `Made with ${r.generator}${r.dollars ? ` (about $${r.dollars})` : ""}: ${r.file}. Look at it:` }, imageContent(r.look)]
    },
  },
  {
    name: "cut_out",
    description:
      "Cuts a picture's subject out of its background (free, on this machine): a PNG with a transparent ground, for the near layers of a parallax background (set_backgrounds, kind layers). Works best on one clear subject on a plain ground: ask make_image for \"on a plain white background\". Returns the cut-out's path.",
    input: schema({ scene: { type: "integer" }, picture: { type: "string" } }),
    async run(chapter, a) {
      const n = sceneOf(chapter, a.scene)
      const file = await cutOut(chapter, n, String(a.picture))
      return `Cut out: ${file} (from the scene folder). Use it as a near layer, fit "contain".`
    },
  },
  {
    name: "set_backgrounds",
    description: [
      "Sets a scene's backgrounds layer: its own composition under the scene, made by the app. A scene has several backgrounds (often 4 or 5), each coming in on a cue as the teaching moves on; the scene itself then draws no ground of its own (its root stays see-through) and holds only what stands on the backgrounds.",
      `Each background: at ("start", a cue name of the script, or seconds), kind (${KINDS.join(", ")}), enter (${ENTERS.join(", ")}; default fade), move (the camera across it: ${MOVES.join(", ")}; pictures default to drift).`,
      "picture: src (a picture in the scene's assets/, the chapter's, or source/pictures/: archive, generated or the source's own), focus (CSS object-position of what matters). layers: a parallax world, layers [{src, depth 0 far..1 near, fit cover|contain, place, size}], the far plate first; near layers are cut-outs (cut_out). gradient: colors (2-4), style linear|radial|mesh, angle. split: colors (2-3) dividing the screen, direction vertical|horizontal|diagonal, ratio. solid: color.",
      `Any background: dim (0-0.85, darkens for words above), blur (px), tint and tintAmount (a colour wash), texture (0-1, paper grain). grade (top level, for every picture of the scene; keep one across the chapter so pictures from anywhere look made alike): ${GRADES.join(", ")}.`,
    ].join("\n"),
    input: schema({ scene: { type: "integer" }, grade: { type: "string" }, backgrounds: { type: "array", items: { type: "object" } } }, ["grade"]),
    run(chapter, a) {
      const n = sceneOf(chapter, a.scene)
      const spec: Backgrounds = { ...(a.grade ? { grade: String(a.grade) } : {}), backgrounds: a.backgrounds as Backgrounds["backgrounds"] }
      const times = saveBackgrounds(chapter, n, spec)
      const list = times.map((t, i) => `${i + 1}. ${t.at.toFixed(1)} s: ${t.kind}, enters ${t.enter}, camera ${t.move}`).join("\n")
      return `Saved compositions/scene-${String(n).padStart(2, "0")}/backgrounds.json; the app made backdrop.html from it:\n${list}\nLook at the scene (look_at_scene) to see them with the scene above.`
    },
  },
  {
    name: "list_sounds",
    description: "The sound effects the app can place (free, credited): each one's name, length and what it is for.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    run: () => sounds().map((s) => `- ${s.name} (${s.seconds} s): ${s.about}`).join("\n") || "No sound library found.",
  },
  {
    name: "set_sounds",
    description:
      "Sets a scene's sound effects, mixed in by the app under the voice: [{at (a cue name or seconds), sound (from list_sounds), volume 0-0.4, default 0.2}]. Few and soft, felt more than heard: a short whoosh with a big move or a background change, a soft pop or chime as something lands. Bass impacts, glitches and alarms are almost never right in a teaching film: they make it tense. Never under every cue; never over the words. An empty list removes them.",
    input: schema({ scene: { type: "integer" }, sounds: { type: "array", items: { type: "object" } } }),
    run(chapter, a) {
      const n = sceneOf(chapter, a.scene)
      const out = saveSounds(chapter, n, (a.sounds as Sound[]) ?? [])
      const list = out.map((x) => `- ${x.at.toFixed(1)} s: ${x.sound} at ${x.volume}`).join("\n")
      return out.length ? `Saved ${out.length} sound(s):\n${list}` : "The scene has no sound effects."
    },
  },
  {
    name: "make_diagram",
    description:
      "Draws a diagram or chart from a Mermaid description (flowchart, timeline, mindmap, sequenceDiagram, pie, xychart-beta, quadrantChart, sankey...) as SVG in the course's colours, into a scene's assets/. Place and animate it in the scene yourself.",
    input: schema({ scene: { type: "integer" }, name: { type: "string" }, mermaid: { type: "string" } }),
    async run(chapter, a) {
      const r = await makeDiagram(chapter, sceneOf(chapter, a.scene), String(a.name), String(a.mermaid))
      const text: Content = { type: "text", text: `Drawn: ${r.file}.` }
      return r.look ? [text, imageContent(r.look)] : [text]
    },
  },
  {
    name: "look_at_standard",
    description: "The chapter's own standard, to look at before a section is built and whenever you judge your work: the style frames the owner approved, and frames of the scenes the owner has approved so far (the pilot first). One small sheet each. Not a list of things to copy: it is how well this chapter is made. A new scene stands beside these, or it is not finished.",
    input: schema({}),
    annotations: { readOnlyHint: true },
    async run(chapter) {
      const out: Content[] = []
      const said: string[] = []
      const lookDir = path.join(chapter, "plan", "look")
      const frames = fs.existsSync(lookDir) ? fs.readdirSync(lookDir).filter((f) => /^frame-.*\.(png|jpe?g)$/i.test(f)).sort().map((f) => path.join(lookDir, f)) : []
      const work = workFolder(chapter, "looks", "standard")
      const plan = readPlan(chapter)
      const stops = readStops(chapter)
      const built = (n: number) => fs.existsSync(path.join(sceneFolder(chapter, n), "scene.html")) && fs.existsSync(path.join(sceneFolder(chapter, n), "cues.json"))
      const approved = (plan?.sections ?? []).filter((s) => stops[`section-${s.n}`]?.state === "approved").flatMap((s) => s.scenes.map((x) => x.n)).filter(built)
      if (frames.length && !approved.length) {
        const newest = Math.max(0, ...fs.readdirSync(lookDir).filter((f) => !/^frame-/i.test(f) && /\.(png|jpe?g|html|md)$/i.test(f)).map((f) => fs.statSync(path.join(lookDir, f)).mtimeMs))
        const old = frames.filter((f) => fs.statSync(f).mtimeMs < newest - 10 * 60_000).map((f) => path.basename(f))
        said.push(`The style frames (plan/look/, ${stops.look?.state === "approved" ? "approved by the owner" : "not approved yet"}): ${frames.map((f) => path.basename(f)).join(", ")}.`)
        if (old.length) said.push(`${old.join(", ")} ${old.length > 1 ? "are" : "is"} older than the look's latest work in plan/look/: if the look changed since, make ${old.length > 1 ? "them" : "it"} again in the look the owner chose, or delete ${old.length > 1 ? "them" : "it"}, so the standard is not a look left behind.`)
        out.push(imageContent(await sheet(frames, path.join(work, "frames.jpg"), Math.min(3, frames.length), 480)))
      }
      const pilot = scenes(chapter).find(built)
      const shown = [...new Set(approved.length ? [approved[0]!, approved[approved.length - 1]!] : pilot ? [pilot] : [])]
      for (const n of shown) {
        const r = await lookAtScene(chapter, n).catch(() => undefined)
        if (!r) continue
        said.push(`Scene ${n} (${approved.includes(n) ? "in a section the owner approved" : "the pilot"}), at its cues.`)
        out.push(imageContent(r.contact))
      }
      if (!out.length) return "Nothing stands yet in this chapter: the look's style frames and the pilot scene will be its standard. Until then, the standard is in the skills and in what the owner chose (plan/choices.md)."
      return [{ type: "text", text: `${said.join("\n")}\nThis is how well this chapter is made. What you build next stands beside it${approved.length > 2 ? ` (the owner has approved scenes ${approved.join(", ")}: look_at_scene shows any of them)` : ""}.` }, ...out]
    },
  },
  {
    name: "look_at_scene",
    description: "Frames of a built scene at every cue (just after the word that brings it), its opening, its last words and across long holds, on one small contact sheet. Or give `at`, seconds into the scene: those frames (up to 20; one or two come larger). With the frames the app says what is plainly broken, if anything: the scene will not play as written, a line cannot be read, a typeface did not load. Those are faults, not matters of taste: mend them. Everything else is yours to judge by looking. Look as often as the work needs; never read full-size frames.",
    input: schema({ scene: { type: "integer" }, at: { type: "array", items: { type: "number" }, maxItems: 20 } }, ["at"]),
    async run(chapter, a) {
      const scene = sceneOf(chapter, a.scene)
      const at = a.at as number[] | undefined
      const r = await lookAtScene(chapter, scene, at)
      const played = [...(playing.get(`${chapter}|${scene}`) ?? [])]
      const [linted, right] = at?.length ? [[] as string[], ""] : await Promise.all([breaksOf(chapter, scene), factsOf(chapter, [scene]).then(factsInWords, () => "")])
      const breaks = [...played, ...linted]
      const gl = surfaces.get(`${chapter}|${scene}`) ?? 0
      if (gl > 12) breaks.push(`it opens ${gl} WebGL surfaces (R.gl, three.js, a shader each): a browser keeps about 16 and silently empties the oldest, so some of its grounds will be blank. Draw several on one surface, or bake the ones that do not move`)
      const broken = [breaks.length ? `It will not play as it is written:\n${breaks.map((b) => `- ${b}`).join("\n")}` : "", right ? `It cannot be read as it is (measured):\n${right}` : ""].filter(Boolean).join("\n")
      return [{ type: "text", text: `The frames, left to right, top to bottom:\n${r.legend.join("\n")}${broken ? `\n\nBroken, to mend now:\n${broken}` : ""}` }, imageContent(r.contact)]
    },
  },
]
