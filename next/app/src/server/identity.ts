// The Identity layer's server side (plan item 27): a course's identity, read and changed from the app (its voice,
// look, logo with intro and outro, and music), free music found through Openverse, and how each agent connects as
// a chapter's Director. The identity itself: next/engine/src/identity.ts.
import fs from "node:fs"
import path from "node:path"
import { antigravityConfig, toolCommand } from "../../../engine/src/director.ts"
import { identityFolder, instructionLines, readIdentity, readInstructions, saveIdentity, themes, type Identity } from "../../../engine/src/identity.ts"
import { engineOf } from "../../../engine/src/voices.ts"
import { getJson, safeName } from "./media/common.ts"


/** A course's identity, for its page. `course`: the course's folder (any chapter's works too). */
export function identityView(course: string) {
  const i = readIdentity(course)
  const folder = identityFolder(course)
  return {
    identity: i,
    folder,
    themes: themes(),
    instructions: readInstructions(course),
    lines: instructionLines(),
    tracks: i.music.tracks.map((t) => ({ ...t, present: fs.existsSync(path.join(folder, t.file)) })),
  }
}

/** How to connect your own agent as a chapter's Director. */
export const connection = (chapter: string) => ({
  folder: chapter,
  phrase: "Be the Director of this chapter.",
  tools: toolCommand(chapter),
  antigravity: antigravityConfig(chapter),
})

/** Changes part of the identity; the look's theme fills its tokens unless tokens are given. */
export function changeIdentity(chapter: string, change: Partial<Identity> & { theme?: Identity["look"]["theme"] }) {
  const i = readIdentity(chapter)
  if (change.voice) {
    const v = { ...i.voice, ...change.voice }
    const engine = engineOf(v.engine)
    if (!engine) throw new Error(`no voice engine ${v.engine}`)
    if (engine.voices.length && !engine.voices.some((x) => x.id === v.voice)) throw new Error(`${engine.name} has no voice "${v.voice}"`)
    if (!(v.speed >= 0.7 && v.speed <= 1.3)) throw new Error("the pace is between 0.7 and 1.3")
    if (v.pauses) {
      const p = v.pauses
      const within = (x: unknown, lo: number, hi: number) => typeof x === "number" && x >= lo && x <= hi
      if (!within(p.sentence, 0.2, 2.5) || !within(p.turn, 0.2, 3) || !within(p.paragraph, 0.3, 4)) throw new Error("the pauses are between 0.2 and 4 seconds")
    }
    i.voice = v
  }
  if (change.theme) i.look = { theme: change.theme, tokens: change.theme === "custom" ? i.look.tokens : (themes()[change.theme] ?? i.look.tokens) }
  if (change.look?.tokens) i.look = { theme: "custom", tokens: { ...i.look.tokens, ...change.look.tokens } }
  if (change.intro) i.intro = { ...i.intro, ...change.intro }
  if (change.outro) i.outro = { ...i.outro, ...change.outro }
  if (change.music) i.music = { ...i.music, ...change.music, tracks: i.music.tracks }
  if (change.corner) i.corner = { ...i.corner, ...change.corner }
  if (change.finish) {
    const f = { ...i.finish, ...change.finish }
    const level = (x: unknown) => Math.min(1, Math.max(0, Number(x) || 0))
    i.finish = { grain: level(f.grain), vignette: level(f.vignette), sounds: !!f.sounds }
  }
  if (change.logo === "") delete i.logo
  saveIdentity(chapter, i)
  return identityView(chapter)
}

/** A logo or a track of the owner's own, uploaded into the identity folder. */
export function addIdentityFile(chapter: string, kind: "logo" | "music", name: string, bytes: Buffer) {
  const ext = path.extname(name).toLowerCase()
  const ok = kind === "logo" ? [".png", ".jpg", ".jpeg", ".svg", ".webp"] : [".mp3", ".wav", ".m4a", ".ogg"]
  if (!ok.includes(ext)) throw new Error(`a ${kind} is ${ok.join(", ")}`)
  const folder = identityFolder(chapter)
  const rel = kind === "logo" ? `logo${ext}` : `music/${safeName(path.basename(name, ext))}${ext}`
  fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true })
  fs.writeFileSync(path.join(folder, rel), bytes)
  const i = readIdentity(chapter)
  if (kind === "logo") i.logo = rel
  else {
    i.music.tracks = [...i.music.tracks.filter((t) => t.file !== rel), { file: rel, title: path.basename(name, ext), credit: "the owner's own" }]
    i.music.track ??= rel
  }
  saveIdentity(chapter, i)
  return identityView(chapter)
}

interface Found {
  id: string
  title: string
  creator: string
  licence: string
  page: string
  url: string
  seconds: number
  source: string
}

/** Free-licence music (CC0, CC BY, CC BY-SA; no NC, no ND) through Openverse. */
export async function findMusic(query: string): Promise<Found[]> {
  const data = await getJson<{ results?: Record<string, unknown>[] }>("https://api.openverse.org/v1/audio/", {
    q: query,
    license: "cc0,by,by-sa,pdm",
    category: "music",
    page_size: 12,
  })
  return (data.results ?? []).map((r) => ({
    id: String(r.id),
    title: String(r.title ?? ""),
    creator: String(r.creator ?? ""),
    licence: `${String(r.license ?? "").toUpperCase()} ${String(r.license_version ?? "")}`.trim(),
    page: String(r.foreign_landing_url ?? ""),
    url: String(r.url ?? ""),
    seconds: Math.round(Number(r.duration ?? 0) / 1000),
    source: String(r.source ?? "Openverse"),
  }))
}

/** Keeps a found track in the course's music, with its credit. */
export async function keepMusic(chapter: string, found: Found) {
  const reply = await fetch(found.url, { headers: { "user-agent": "ExplainerApp/1.0 (open-source educational video tool)" }, signal: AbortSignal.timeout(120000) })
  if (!reply.ok) throw new Error(`the track would not download (${reply.status})`)
  const ext = path.extname(new URL(found.url).pathname) || ".mp3"
  const rel = `music/${safeName(found.title)}${ext}`
  const folder = identityFolder(chapter)
  fs.mkdirSync(path.join(folder, "music"), { recursive: true })
  fs.writeFileSync(path.join(folder, rel), Buffer.from(await reply.arrayBuffer()))
  const i = readIdentity(chapter)
  i.music.tracks = [...i.music.tracks.filter((t) => t.file !== rel), { file: rel, title: found.title, credit: `${found.creator ? `by ${found.creator}, ` : ""}${found.source}, ${found.licence}${found.page ? `, ${found.page}` : ""}` }]
  i.music.track ??= rel
  saveIdentity(chapter, i)
  return identityView(chapter)
}

/** A file in a course's identity folder, for the pages (the logo, a track to hear). */
export function identityFile(chapter: string, rel: string) {
  const folder = identityFolder(chapter)
  const file = path.resolve(folder, rel)
  if (!file.startsWith(folder + path.sep) || !fs.existsSync(file)) throw new Error("no such file")
  return file
}

