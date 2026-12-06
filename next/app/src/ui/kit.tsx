// What every page of the app builds from: the chapter's shape as the server sends it, reading and acting on the
// server, and the common pieces (icons, empty states, notices, choices, markdown).
import katex from "katex"
import { marked } from "marked"
import type { ComponentChildren } from "preact"
import { useEffect, useState } from "preact/hooks"

/* ---- what the server sends ------------------------------------------------------------- */

export type Stage = "content" | "concept" | "script" | "voice" | "built" | "reviewed"
export interface CourseRow {
  id: string
  title: string
  chapters: number
}
export interface ChapterRow {
  id: string
  courseId: string
  course: string
  name: string
  /** "promo": the course's promo (4 Dec), not a chapter */
  kind?: "promo"
  /** its thumbnail, when made (6 Dec: the course's thumbnails seen side by side) */
  thumbnail?: { file: string; at: string } | null
  stage: string
  scenes: number
  minutes: number
  /** the stops that wait for the owner, and what is going on */
  waiting: string[]
  agent: AgentState
  making: number
  voicing: boolean
  /** scenes built, beside the stage (which is the least-made scene's) */
  built?: number
  /** a Director the app opened again by itself after it restarted */
  reopened?: { at: string; agent: string }
}
/** What is open in a chapter's terminal. */
export interface AgentState {
  name?: string
  working?: boolean
  asking?: boolean
  limit?: string
  waiting?: number
  quiet?: number
}
export interface Scene {
  n: number
  title?: string
  stage: Stage
  /** the Director's direction for the scene, from the plan */
  direction?: string
  content?: string
  concept?: string
  script?: string
  handoff?: string
  review?: string
  seconds?: number
  cues: number
  /** what it is made of, once built: lines of code, movements, pictures */
  made?: { lines: number; movements: number; pictures: number }
  /** its build: the files in its folder besides its words (paths inside the folder) */
  files?: { path: string; bytes: number; unused?: boolean }[]
}
export interface Stop {
  state: "waiting" | "approved" | "changes"
  asked: string
  decided?: string
  words?: string
  note?: string
  before?: { decided?: string; words?: string }
}
export interface Section {
  n: number
  title: string
  purpose: string
  scenes: number[]
}
export interface Note {
  id: string
  at?: number
  section?: number
  scene?: number
  sceneAt?: number
  text: string
  state: "open" | "done"
  created: string
  reply?: string
}
export interface Chapter {
  id: string
  names: { chapter: string; course: string }
  courseId: string
  folder: string
  stage: string
  settings?: Settings
  source: { content?: string; original?: string; pictures: { file: string; use: boolean; size?: string }[]; final?: { at: string; current: boolean } | null }
  plan?: string
  taught?: string
  learners?: string
  sections: Section[]
  scenes: Scene[]
  videos: string[]
  /** What the Inspector (code) found in each section's video. */
  /** the newest whole video: what changed since it was made */
  whole?: { at: string; from: string; changed: string[] }
  stops: Record<string, Stop>
  voicing?: { running: boolean; done: number[]; waiting: number[]; speaking?: number[]; failed: { scene: number; error: string }[] }
  /** scenes spoken in another voice than the course's now */
  respeak?: number[]
  /** scenes whose script changed since they were spoken */
  rewritten?: number[]
  render?: { running: boolean; quality: string; started: string; ended?: string; file?: string; error?: string; done?: number; of?: number; step?: "sound" | "joining" }
  /** Sections' videos: the one there is (`at`, `stale`, what `changed`), also while a newer one is made or has failed;
   *  `before`: the version before it, for the owner still watching it. */
  previews: Record<
    string,
    {
      state: "ready" | "making" | "failed"
      error?: string
      started?: string
      ahead?: number
      done?: number
      of?: number
      at?: string
      changed?: string[]
    }
  >
  notes: Note[]
  handover: string[]
  thumbnail: { file: string; at: string } | null
  activity: { time: string; tool: string; ok: boolean; args?: Record<string, unknown>; error?: string }[]
  spent: number
  deepseek: number
  agent: AgentState
  reopened?: { at: string; agent: string }
  /** every full video, newest first */
  minutes: number
  renders?: { file: string; at: string; started?: string; quality: string; size?: string; sizeMb: number; seconds?: number; scenes?: number }[]
}
export interface Settings {
  inputs?: string[]
  slides?: "dissolve" | "keep"
  slideRange?: [number, number]
}

/* ---- the server -------------------------------------------------------------------------- */

export const get = async <T,>(url: string): Promise<T> => {
  const r = await fetch(url)
  if (!r.ok) throw new Error((await r.json()).error ?? r.statusText)
  return r.json()
}
/** An action (POST); the engine does the work. */
export const post = async <T,>(url: string, body: unknown): Promise<T> => {
  const r = await fetch(url, {
    method: "POST",
    headers: body instanceof Blob ? {} : { "content-type": "application/json" },
    body: body instanceof Blob ? body : JSON.stringify(body),
  })
  const data = await r.json()
  if (!r.ok) throw new Error(data.error ?? r.statusText)
  return data
}

/** A button's work: busy while it runs, its error kept to show. */
export function useAction() {
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const run = async (label: string, work: () => Promise<unknown>) => {
    setBusy(label)
    setError(undefined)
    try {
      await work()
    } catch (e) {
      setError(String((e as Error).message ?? e))
    } finally {
      setBusy(undefined)
    }
  }
  return { busy, error, run }
}

/** What is on disk, read again every few seconds. */
export function useLive<T>(url: string | undefined, every = 5000) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!url) return
    let alive = true
    let last = ""
    let loading = false
    // drawn again only when something changed (the chapter came every 5 s and redrew every page), and never a second
    // request while one is still on its way
    const load = () => {
      if (loading) return
      loading = true
      get<T>(url)
        .then((d) => {
          const text = JSON.stringify(d)
          if (alive && text !== last) {
            last = text
            setData(d)
          }
          if (alive) setError(undefined)
        })
        .catch((e) => alive && setError(String(e.message ?? e)))
        .finally(() => (loading = false))
    }
    load()
    const timer = setInterval(load, every)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [url])
  return { data, error }
}

/* ---- words ------------------------------------------------------------------------------- */

export const fileUrl = (id: string, p: string, name?: string) => `/file?id=${encodeURIComponent(id)}&path=${encodeURIComponent(p)}${name ? `&name=${encodeURIComponent(name)}` : ""}`
/** A chapter's thumbnail as it is saved: "Chapter 2 - The Evolving Brain - thumbnail.png" (6 Dec). */
export const thumbnailName = (chapter: string, file: string) => `${chapter.replace(/[\\/:*?"<>|]+/g, " -").replace(/\s+/g, " ").trim()} - thumbnail.${file.split(".").pop()}`
// equations, as the reader writes them ($…$ in a line, $$…$$ on their own), drawn with KaTeX (27 Nov: they showed as
// flat text). A $ opens only before a non-space and closes only after one, not before a digit: "$5 and $10" stays text.
const tex = (s: string, display: boolean) => {
  try {
    return katex.renderToString(s, { displayMode: display, throwOnError: false, strict: false })
  } catch {
    return s
  }
}
marked.use({
  extensions: [
    {
      name: "mathBlock",
      level: "block",
      start: (src: string) => src.indexOf("$$"),
      tokenizer(src: string) {
        const m = /^\$\$([\s\S]+?)\$\$(?:\n|$)/.exec(src)
        return m ? { type: "mathBlock", raw: m[0], text: m[1]!.trim() } : undefined
      },
      renderer: (t) => `<div class="math">${tex(String(t.text), true)}</div>`,
    },
    {
      name: "mathInline",
      level: "inline",
      start: (src: string) => src.indexOf("$"),
      tokenizer(src: string) {
        const m = /^\$\$([^$]+?)\$\$/.exec(src) ?? /^\$(?=\S)([^$\n]*?\S)\$(?!\d)/.exec(src)
        return m ? { type: "mathInline", raw: m[0], text: m[1]!, display: m[0].startsWith("$$") } : undefined
      },
      renderer: (t) => tex(String(t.text), Boolean((t as { display?: boolean }).display)),
    },
  ],
})
export const md = (text?: string) => ({ __html: text ? (marked.parse(text, { async: false }) as string) : "" })
/** The source's picture marks ("[picture: pictures/x.png -- 978 x 1460 px]") as the pictures themselves. */
export const withPictures = (id: string, text: string) =>
  text.replace(/\[picture: ([^\]\s]+)(?: -- [^\]]*)?\]/g, (_, file: string) => `![](${fileUrl(id, `source/${file}`)})`)
export const clock = (s?: number) => {
  if (!s) return ""
  const t = Math.round(s)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`
}
/** How long ago, in a word or two. */
export const ago = (iso?: string) => {
  if (!iso) return ""
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000))
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`
}
/** A moment as a date and time: "24 Nov, 09:44". */
export const when = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "")
/** Asks before something is deleted for good: the word DELETE is typed. */
export function DeleteDialog({ title, what, act, close }: { title: string; what: string; act: () => Promise<unknown>; close: () => void }) {
  const [typed, setTyped] = useState("")
  const { busy, error, run } = useAction()
  const go = () => typed === "DELETE" && run("Deleting…", async () => (await act(), close()))
  return (
    <div class="dialog-back" onClick={close}>
      <div class="dialog" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        <p>
          {what} <b>For good: there is no bin.</b>
        </p>
        <input
          autofocus
          value={typed}
          placeholder="Type DELETE"
          onInput={(e) => setTyped((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => (e.key === "Enter" ? go() : e.key === "Escape" ? close() : undefined)}
        />
        <div class="actions">
          <button class="btn btn-danger" disabled={!!busy || typed !== "DELETE"} onClick={go}>
            <Icon name="trash" size={13} /> {busy ?? "Delete"}
          </button>
          <button class="btn" disabled={!!busy} onClick={close}>
            Cancel
          </button>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    </div>
  )
}

/** A stop's name, as the owner knows it. */
export const stopName = (stop: string) => (stop === "plan" ? "The plan" : stop === "scripts" ? "The scripts" : stop === "look" ? "The look" : stop === "thumbnail" ? "The thumbnail" : `Section ${stop.slice(8)}`)
/** What an agent is doing, in a few words. */
export const agentLine = (a?: AgentState) =>
  !a?.name ? "No agent is open" : a.limit ? `${a.name} stopped at its usage limit (until ${a.limit})` : a.asking ? `${a.name} asks you something` : a.working ? `${a.name} is working` : a.quiet ? `${a.name} has done nothing for ${a.quiet >= 120 ? `${Math.floor(a.quiet / 60)} h` : `${a.quiet} min`}` : `${a.name} is open`
export const stageLabel: Record<string, string> = {
  new: "new",
  source: "source read",
  content: "planned",
  concept: "concept",
  script: "scripted",
  voice: "spoken",
  built: "built",
  reviewed: "reviewed",
  video: "video",
}

/* ---- pieces ------------------------------------------------------------------------------ */

const paths = {
  identity: `<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>`,
  source: `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h4"/>`,
  script: `<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>`,
  video: `<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m10 9 5 3-5 3V9z"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  refresh: `<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>`,
  down: `<path d="m6 9 6 6 6-6"/>`,
  right: `<path d="M5 12h14M12 5l7 7-7 7"/>`,
  left: `<path d="M19 12H5M12 19l-7-7 7-7"/>`,
  play: `<path d="m7 4 13 8-13 8V4z"/>`,
  stop: `<rect x="6" y="6" width="12" height="12" rx="1"/>`,
  edit: `<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>`,
  check: `<path d="M20 6 9 17l-5-5"/>`,
  alert: `<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>`,
  film: `<rect x="2" y="2" width="20" height="20" rx="2.5"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>`,
  trash: `<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>`,
  note: `<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>`,
  director: `<path d="M4 11h16v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="m4 11-.9-3.6a1.5 1.5 0 0 1 1.1-1.8l12.6-3.1a1.5 1.5 0 0 1 1.8 1.1L19.5 7z"/><path d="m8.5 5.3 2.2 3.3M13.6 4l2.2 3.3"/>`,
  next: `<path d="m9 6 6 6-6 6"/>`,
  gear: `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>`,
  upload: `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>`,
  course: `<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>`,
  sparkle: `<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`,
} as const
export type IconName = keyof typeof paths

export function Icon({ name, size = 16, stroke = 2 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={stroke}
      stroke-linecap="round"
      stroke-linejoin="round"
      dangerouslySetInnerHTML={{ __html: paths[name] }}
    />
  )
}

/** A page's band (the old app's stage head): its icon, its title, where it stands in one line, and its own actions.
 *  It wears the page's colour (--accent). */
export function Band({ icon, eyebrow, title, line, children }: { icon: IconName; eyebrow?: string; title: string; line?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <header class="band">
      <span class="band-icon">
        <Icon name={icon} size={22} stroke={2.2} />
      </span>
      <div class="band-text">
        {eyebrow && <small>{eyebrow}</small>}
        <h1>{title}</h1>
        {line && <p>{line}</p>}
      </div>
      {children && <div class="band-actions">{children}</div>}
    </header>
  )
}

/** Nothing here yet: what would be here, and how it gets made. */
export function Empty({ title, icon, children }: { title: string; icon?: IconName; children?: ComponentChildren }) {
  return (
    <div class="empty">
      {icon && (
        <span class="empty-icon">
          <Icon name={icon} size={22} stroke={2.2} />
        </span>
      )}
      <h3>{title}</h3>
      {children && <div class="empty-body">{children}</div>}
    </div>
  )
}

export function Notice({ tone, children }: { tone: "ok" | "warn" | "bad"; children: ComponentChildren }) {
  return <div class={`notice ${tone}`}>{children}</div>
}

/** A row of choices, one on (the parts of a layer, a scene's files). */
export function Seg<T extends string>({ items, on, pick, disabled }: { items: [T, string][]; on: T; pick: (k: T) => void; disabled?: (k: T) => boolean }) {
  return (
    <div class="seg">
      {items.map(([k, label]) => (
        <button class={k === on ? "on" : ""} disabled={disabled?.(k)} onClick={() => pick(k)}>
          {label}
        </button>
      ))}
    </div>
  )
}
