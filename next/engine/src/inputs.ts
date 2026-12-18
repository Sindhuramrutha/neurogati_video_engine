import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { programs } from "./platform.ts"
import { speechStretches } from "./recording.ts"

export const isRecording = (file: string) => /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i.test(file)
export const isVideo = (file: string) => /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(file)
export const isLink = (file: string) => /\.(url|webloc)$/i.test(file)
export const isMedia = (file: string) => isRecording(file) || isVideo(file) || isLink(file)

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`

function probe(file: string) {
  const all = spawnSync(programs.ffmpeg, ["-hide_banner", "-i", file], { encoding: "utf8", windowsHide: true }).stderr ?? ""
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(all)
  const size = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(all)
  return {
    seconds: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : undefined,
    size: size ? `${size[1]} x ${size[2]} px` : undefined,
    sound: /Audio:/.test(all),
  }
}

export function linkOf(file: string): string | undefined {
  const text = fs.readFileSync(file, "utf8")
  return /^URL=(.+)$/m.exec(text)?.[1]?.trim() ?? /<string>(https?:[^<]+)<\/string>/.exec(text)?.[1]?.trim()
}

async function pageText(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (Explainer; reads a page it was given)" } })
  if (!res.ok) throw new Error(`the page answered ${res.status}`)
  const html = await res.text()
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim()
  const body = html
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 2)
    .join("\n\n")
  return { title, text: body.slice(0, 30_000) }
}

export async function readMedia(chapter: string, input: string, pictures: string): Promise<{ lines: string[]; stills: string[] }> {
  const file = path.join(chapter, input)
  const name = path.basename(input)
  if (isLink(file)) {
    const url = linkOf(file)
    if (!url) return { lines: [`[link: ${input} -- no address could be read in it]`, ""], stills: [] }
    try {
      const page = await pageText(url)
      return { lines: [`[link: ${url}${page.title ? ` -- "${page.title}"` : ""}; its text as read, below]`, "", page.text, "", `[end of ${url}]`, ""], stills: [] }
    } catch (e) {
      return { lines: [`[link: ${url} -- not read (${(e as Error).message}); open it yourself if it is needed]`, ""], stills: [] }
    }
  }
  const p = probe(file)
  if (isRecording(file)) {
    const heard = p.seconds ? speechStretches(file) : undefined
    const talk = heard ? heard.stretches.reduce((t, [a, b]) => t + b - a, 0) : 0
    return {
      lines: [
        `[recording: ${input} -- ${p.seconds ? clock(p.seconds) : "length unknown"}${heard ? `, ${heard.stretches.length} stretches of speech (${Math.round((100 * talk) / heard.total)}% of it spoken)` : ""}. Nothing here has heard it: ask the owner what it is (the story read aloud, to be the narration itself? an interview? notes?) and for its words if they are not among these files. If it is the narration: set_narration.]`,
        "",
      ],
      stills: [],
    }
  }
  const stills: string[] = []
  if (p.seconds && p.size) {
    const base = name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40)
    for (let i = 1; i <= 4; i++) {
      const out = path.join(pictures, `${base}-still-${i}.jpg`)
      const r = spawnSync(programs.ffmpeg, ["-y", "-v", "error", "-ss", ((p.seconds * i) / 5).toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "3", out], { windowsHide: true, timeout: 60_000 })
      if (r.status === 0 && fs.existsSync(out)) stills.push(path.relative(path.dirname(pictures), out).replaceAll("\\", "/"))
    }
  }
  return {
    lines: [
      `[video: ${input} -- ${p.seconds ? clock(p.seconds) : "length unknown"}${p.size ? `, ${p.size}` : ""}${p.sound ? ", with sound" : ", silent"}; ${stills.length} stills from it below. Nothing here has watched it: ask the owner what it is for (footage to show? its sound as the narration: set_narration?).]`,
      "",
    ],
    stills,
  }
}

const INDIC = /[ऀ-෿]/u

export function indicPdfNote(input: string, text: string): string | undefined {
  const letters = [...text].filter((c) => /\p{L}/u.test(c))
  if (letters.length < 40 || letters.filter((c) => INDIC.test(c)).length < letters.length / 2) return undefined
  return `[${input} is in an Indian script: a PDF's text often comes out of it with broken letters (joined letters split, vowel signs lost). The text below is as read; read the PDF's pages themselves (your Read tool, with pages) and trust them over it.]`
}
