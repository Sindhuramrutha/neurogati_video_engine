// What the app's buttons do (POST /api/...). Each one is a thin call into the engine; the folder stays the truth.
import crypto from "node:crypto"
import fs from "node:fs"
import type http from "node:http"
import path from "node:path"
import { courseTitle, pipeline, repo } from "../../../engine/src/places.ts"
import { createChapter, createCourse, createPromo, makeSource, readSettings, writeSettings, type ChapterSettings } from "../../../engine/src/source.ts"
import { chapterPath, coursePath, inputFinal, listChapters, textHash } from "./chapters.ts"
import { saveText } from "../../../engine/src/safe.ts"
import { closeApp } from "../../../engine/src/processes.ts"
import { startVoicing } from "./voicing.ts"
import { commandFor, driverOf, installAgent, saveAgentKey } from "./director/agents.ts"
import { prepareDirector } from "../../../engine/src/director.ts"
import { saveInstructions } from "../../../engine/src/identity.ts"
import { closeAgent, escape, reopenedSeen, runAgent } from "./director/terminal.ts"
import { clearProblem } from "./problems.ts"
import { startUpdate } from "./release.ts"
import { clearWork, freshMark } from "./clear.ts"
import { addIdentityFile, changeIdentity, findMusic, keepMusic } from "./identity.ts"
import { saveKey } from "./keys.ts"
import { saveSkill } from "../../../engine/src/skills.ts"
import { saveBackgrounds, type Backgrounds } from "../../../engine/src/backdrop.ts"
import { saveSounds, type Sound } from "../../../engine/src/sounds.ts"
import { sample } from "./samples.ts"
import { addFiles, deleteChapter, deleteCourse, removeFile, renameChapter, renameCourse } from "./manage.ts"
import { decideHere, message, sendNote, takeBack, where } from "./owner.ts"
import { cancelRender, continueRender, deleteRender, pauseRender, setRenderLimits, startPreview, startRender } from "./video.ts"

/** The files the owner may edit in the app: the plan and each scene's words. */
const editable = /^(source\/content\.md|plan\/(plan|taught)\.md|compositions\/scene-\d+\/((content|concept|script|handoff)\.md|scene\.(html|css|js)|backgrounds\.json|sounds\.json))$/

const uploads = path.join(repo, ".rt", "tmp", "uploads")

/** A request's body, refused past `most` bytes (an upload may be a large deck; anything else is small). */
async function body(req: http.IncomingMessage, most = 20 * 2 ** 20): Promise<Buffer> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += (part as Buffer).length
    if (size > most) throw new Error(`too large: at most ${Math.round(most / 2 ** 20)} MB`)
    parts.push(part as Buffer)
  }
  return Buffer.concat(parts)
}
const json = async <T>(req: http.IncomingMessage) => JSON.parse((await body(req)).toString("utf8") || "{}") as T

/** An uploaded file, kept until a chapter takes it: its id is "<random>/<file name>". */
async function upload(req: http.IncomingMessage, name: string) {
  const safe = path.basename(name).replace(/[^\w.\- ]/g, "_")
  if (/\.(doc|ppt|rtf|odt|odp|key|pages)$/i.test(safe)) throw new Error(`${safe}: save it as .docx or .pptx first, and give that`)
  if (!/\.(pptx|docx|pdf|md|markdown|txt|png|jpe?g|gif|webp|svg)$/i.test(safe)) throw new Error("PowerPoint (.pptx), Word (.docx), PDF, Markdown or text files, and their pictures")
  const id = `${crypto.randomBytes(6).toString("hex")}/${safe}`
  fs.mkdirSync(path.join(uploads, path.dirname(id)), { recursive: true })
  fs.writeFileSync(path.join(uploads, id), await body(req, 300 * 2 ** 20))
  return { upload: id }
}

const uploaded = (id: string) => {
  const file = path.resolve(uploads, id)
  if (!file.startsWith(uploads + path.sep) || !fs.existsSync(file)) throw new Error(`no such upload: ${id}`)
  return file
}

export async function action(req: http.IncomingMessage, route: string, query: URLSearchParams) {
  switch (route) {
    case "/api/upload":
      return upload(req, query.get("name") ?? "")
    case "/api/course/new": {
      const { title } = await json<{ title: string }>(req)
      return { course: createCourse(title) }
    }
    case "/api/new": {
      // a chapter of an existing course (its id), from its files
      const { course, name, uploads: ids = [], keep = false } = await json<{ course: string; name: string; uploads: string[]; keep: boolean }>(req)
      coursePath(course)
      const done = await createChapter(courseTitle(course), name, ids.map(uploaded), keep)
      for (const id of ids) fs.rmSync(path.join(uploads, path.dirname(id)), { recursive: true, force: true })
      return { id: path.relative(pipeline, done.chapter).replaceAll("\\", "/"), ...done }
    }
    // the course's promo (4 Dec): its folder made once; its Director is started from its own page, as a chapter's is
    case "/api/course/promo": {
      const { course } = await json<{ course: string }>(req)
      const done = await createPromo(path.basename(coursePath(course)))
      return { id: path.relative(pipeline, done.chapter).replaceAll("\\", "/"), existed: done.existed }
    }
    case "/api/settings": {
      const { id, ...change } = await json<{ id: string } & Partial<ChapterSettings>>(req)
      const chapter = chapterPath(id)
      const settings = { ...readSettings(chapter) }
      if (change.slides) settings.slides = change.slides
      if (change.slideRange === null) delete settings.slideRange
      else if (change.slideRange) settings.slideRange = change.slideRange
      writeSettings(chapter, settings)
      return makeSource(chapter) // the settings change what is read
    }
    // a chapter's files, its name, and deleting it; a course's name, and deleting it once it is empty
    case "/api/chapter/files": {
      const { id, add = [], remove } = await json<{ id: string; add?: string[]; remove?: string }>(req)
      if (remove) return removeFile(chapterPath(id), remove)
      const done = await addFiles(chapterPath(id), add.map(uploaded))
      for (const u of add) fs.rmSync(path.join(uploads, path.dirname(u)), { recursive: true, force: true })
      return done
    }
    case "/api/input/final": {
      // the owner's mark that the input is final, with the text it was given for (Files)
      const { id, final } = await json<{ id: string; final: boolean }>(req)
      const chapter = chapterPath(id)
      const mark = path.join(chapter, "source", "final.json")
      if (!final) return fs.rmSync(mark, { force: true }), { final: null }
      const text = fs.existsSync(path.join(chapter, "source", "content.md")) ? fs.readFileSync(path.join(chapter, "source", "content.md"), "utf8") : ""
      if (!text.trim()) throw new Error("there is no text yet to mark final: add or extract the files first")
      saveText(mark, JSON.stringify({ at: new Date().toISOString(), hash: textHash(text) }, null, 2))
      return { final: inputFinal(chapter) }
    }
    case "/api/chapter/rename": {
      const { id, title } = await json<{ id: string; title: string }>(req)
      return renameChapter(chapterPath(id), title)
    }
    case "/api/chapter/delete":
      return deleteChapter(chapterPath((await json<{ id: string }>(req)).id))
    case "/api/course/rename": {
      const { course, title } = await json<{ course: string; title: string }>(req)
      return renameCourse(coursePath(course), title)
    }
    case "/api/course/delete": {
      const { course, all } = await json<{ course: string; all?: boolean }>(req)
      return deleteCourse(coursePath(course), all)
    }
    case "/api/write": {
      const { id, path: file, text, base } = await json<{ id: string; path: string; text: string; base?: string }>(req)
      const chapter = chapterPath(id)
      if (!editable.test(file)) throw new Error(`not a file the app edits: ${file}`)
      // refused when the file changed since the owner began editing it (the Director rewrote it meanwhile): saving would
      // silently throw its new text away
      const full = path.join(chapter, file)
      const now = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : ""
      const same = (a: string) => a.replace(/\r\n/g, "\n").trim()
      if (base !== undefined && same(now) !== same(base))
        throw new Error("This text changed while you were editing it (the Director rewrote it). Copy your edits, close the editor to see the new text, and edit again.")
      // the backgrounds and the sounds are checked (and the backdrop made again) before they are kept
      const layer = /^compositions\/scene-(\d+)\/(backgrounds|sounds)\.json$/.exec(file)
      if (layer) {
        let data: unknown
        try {
          data = JSON.parse(text)
        } catch (e) {
          throw new Error(`Not valid JSON: ${(e as Error).message}`)
        }
        if (layer[2] === "backgrounds") saveBackgrounds(chapter, Number(layer[1]), data as Backgrounds)
        else saveSounds(chapter, Number(layer[1]), data as Sound[])
        return { saved: file }
      }
      fs.writeFileSync(full, text.replace(/\r\n/g, "\n"))
      return { saved: file }
    }
    // the course's identity (by the course's id)
    case "/api/identity": {
      const { course, ...change } = await json<{ course: string } & Record<string, unknown>>(req)
      return changeIdentity(coursePath(course), change)
    }
    // the owner's instructions for every chapter of a course: in each one's brief at once (an agent reads them from its
    // next conversation on)
    case "/api/course/instructions": {
      const { course, text } = await json<{ course: string; text: string }>(req)
      const folder = coursePath(course)
      saveInstructions(folder, text)
      for (const c of listChapters()) if (path.dirname(chapterPath(c.id)) === folder) prepareDirector(chapterPath(c.id))
      return { saved: true }
    }
    case "/api/identity/file": {
      const kind = query.get("kind") === "logo" ? "logo" : "music"
      return addIdentityFile(coursePath(query.get("course") ?? ""), kind, query.get("name") ?? "", await body(req))
    }
    case "/api/voice/sample":
      return sample(await json(req))
    case "/api/music/search":
      return findMusic((await json<{ query: string }>(req)).query)
    case "/api/music/keep": {
      const { course, found } = await json<{ course: string; found: Parameters<typeof keepMusic>[1] }>(req)
      return keepMusic(coursePath(course), found)
    }
    // the owner's keys (never sent back unmasked)
    case "/api/keys": {
      const { service, key, slot } = await json<{ service: string; key: string; slot?: number | "new" }>(req)
      return saveKey(service, key, slot === "new" || (typeof slot === "number" && slot >= 0) ? slot : 0)
    }
    // the app's skills, edited in Settings
    case "/api/skills": {
      const { id, text } = await json<{ id: string; text: string }>(req)
      return saveSkill(id, text)
    }
    // the chapter's terminal (Director page): open an agent in it, or press Esc
    case "/api/terminal/agent": {
      const { id, agent, fresh = false, clear = false, intention = "" } = await json<{ id: string; agent: string; fresh?: boolean; clear?: boolean; intention?: string }>(req)
      const d = driverOf(agent)
      if (!d?.find()) throw new Error(`${d?.name ?? agent} is not on this machine: install it from Settings > Agents`)
      const chapter = chapterPath(id)
      // a fresh start that also deletes the past work: the agent running here is closed first, so nothing writes
      // while the work goes; then the new conversation opens on an empty chapter (and plans on Opus again)
      if (fresh && clear) {
        await closeAgent(chapter)
        clearWork(chapter)
      }
      // after a clear, the first agent opened starts a new conversation even when asked to continue: the old one
      // remembers the deleted work
      // and a chapter no agent was ever started in (no plan yet) starts one too, so it is told its job (27 Nov: Continue,
      // the page's default, opened an agent on a new chapter and told it nothing)
      const started = path.join(chapter, ".director", "started")
      const never = !fs.existsSync(started) && !fs.existsSync(path.join(chapter, "plan", "plan.json"))
      const anew = fresh || never || fs.existsSync(freshMark(chapter))
      fs.rmSync(freshMark(chapter), { force: true })
      fs.mkdirSync(path.dirname(started), { recursive: true })
      fs.writeFileSync(started, new Date().toISOString() + "\n")
      // the owner's first words to the Director (27 Nov: "a first intention prompt, so it knows from the beginning where
      // we are going"): kept in plan/intention.md (after a clear, which empties plan/), and sent with its job
      const said = intention.replace(/\r\n/g, "\n").trim()
      if (said) {
        fs.mkdirSync(path.join(chapter, "plan"), { recursive: true })
        fs.writeFileSync(path.join(chapter, "plan", "intention.md"), said + "\n")
      }
      return runAgent(chapter, commandFor(d, chapter, anew), anew, undefined, said)
    }
    // a clean board: the chapter's past work deleted (the agent running in its terminal closed first)
    case "/api/chapter/clear": {
      const chapter = chapterPath((await json<{ id: string }>(req)).id)
      await closeAgent(chapter)
      return clearWork(chapter)
    }
    case "/api/terminal/close":
      return closeAgent(chapterPath((await json<{ id: string }>(req)).id)).then(() => ({ closed: true }))
    case "/api/terminal/reopened-seen":
      reopenedSeen(chapterPath((await json<{ id: string }>(req)).id))
      return { seen: true }
    // the film's render: the owner's limits, pause and continue, and deleting an old video (Video page)
    case "/api/render/limits": {
      const { browsers, freeGb } = await json<{ browsers?: number; freeGb?: number }>(req)
      return setRenderLimits({ ...(browsers !== undefined ? { browsers } : {}), ...(freeGb !== undefined ? { freeGb } : {}) })
    }
    case "/api/render/pause":
      return pauseRender(chapterPath((await json<{ id: string }>(req)).id))
    case "/api/render/cancel": {
      const { id } = await json<{ id: string }>(req)
      return cancelRender(chapterPath(id))
    }
    case "/api/render/continue":
      return continueRender(chapterPath((await json<{ id: string }>(req)).id))
    case "/api/render/delete": {
      const { id, file } = await json<{ id: string; file: string }>(req)
      return deleteRender(chapterPath(id), file)
    }
    case "/api/update":
      // the latest release: the app closes, updates and opens again (next/update.ps1)
      return startUpdate()
    case "/api/problems/clear": {
      const { id } = await json<{ id?: string }>(req)
      clearProblem(id)
      return { cleared: true }
    }
    case "/api/terminal/escape":
      return escape(chapterPath((await json<{ id: string }>(req)).id))
    // an agent's API key, used instead of its login (Settings > Agents)
    case "/api/agents/key": {
      const { agent, key } = await json<{ agent: string; key: string }>(req)
      return saveAgentKey(agent, key ?? "")
    }
    // an agent the app installs for this project (.rt/agents), from Settings > Agents
    case "/api/agents/install":
      return installAgent((await json<{ agent: string }>(req)).agent).then(() => ({ installed: true }))
    // the video
    case "/api/note": {
      const { id, at, section, text, whole } = await json<{ id: string; at?: number; section?: number; text: string; whole?: boolean }>(req)
      return sendNote(chapterPath(id), text, section, at, whole)
    }
    // where a moment is, and the message a note there becomes: shown to the owner before it is sent
    case "/api/where": {
      const { id, at, section, whole = false } = await json<{ id: string; at?: number; section?: number; whole?: boolean }>(req)
      const w = where(chapterPath(id), section, at)
      return { where: w, ...message(w, whole) }
    }
    // the owner's decision at a stop, and taking an approval back
    case "/api/decide": {
      const { id, stop, approved, words } = await json<{ id: string; stop: string; approved: boolean; words?: string }>(req)
      return decideHere(chapterPath(id), stop, approved, words)
    }
    case "/api/decide/back": {
      const { id, stop } = await json<{ id: string; stop: string }>(req)
      return takeBack(chapterPath(id), stop)
    }
    // start.ps1 -Stop, before it ends the app by force: nothing is then taken for a failure
    case "/api/close":
      closeApp()
      return { closing: true }
    case "/api/voice/again": {
      // the scenes whose voice failed (or was never made), spoken again
      const { id } = await json<{ id: string }>(req)
      return startVoicing(chapterPath(id))
    }
    case "/api/preview": {
      const { id, section } = await json<{ id: string; section: number }>(req)
      return startPreview(chapterPath(id), Number(section))
    }
    case "/api/render": {
      const { id, quality, size } = await json<{ id: string; quality: "draft" | "delivery"; size?: string }>(req)
      return startRender(chapterPath(id), quality === "draft" ? "draft" : "delivery", size)
    }
    default:
      throw new Error(`no such action: ${route}`)
  }
}
