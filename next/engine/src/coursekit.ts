// The course kit (1 Dec): what holds a course's chapters together, for each chapter's Director to explore from and add to.
// Not a standard and not rules (the owner: "giving them a creative exploration path"):
//   courses/<course>/kit/world.md     the course's world: its palette, papers, type, picture style, recurring materials
//   courses/<course>/kit/look.json    that world for the scene-maker (fonts, inks), read when a spec gives none
//   courses/<course>/kit/gallery.md   discoveries: moments that worked in any chapter, a frame of each and why it worked
//   courses/<course>/kit/gallery/     their frames
//   courses/<course>/kit/threads.md   threads: what each chapter taught, its terms and the pictures that carried them
// Chapters only add (a Director changes nothing outside its chapter but through these).
import fs from "node:fs"
import path from "node:path"

export const kitOf = (chapter: string) => path.join(path.dirname(chapter), "kit")
const chapterName = (chapter: string) => path.basename(chapter)
const today = () => new Date().toISOString().slice(0, 10)

const HEAD: Record<string, string> = {
  "world.md": "# The course's world\n\nThe palette, papers, type and picture style of this course, and its recurring materials (props, rigs, motifs): the world every chapter plays in, and grows. Not rules: a place to explore from.\n",
  "gallery.md": "# Discoveries\n\nMoments that worked, in any chapter of this course: a frame, the move, and why it worked. Borrow a move, transform it, or answer it with something new.\n",
  "threads.md": "# Threads\n\nWhat each chapter taught, its terms and the pictures that carried them, so a later chapter can pick a thread up and take it somewhere new.\n",
}

function file(chapter: string, name: string) {
  const f = path.join(kitOf(chapter), name)
  if (!fs.existsSync(f)) {
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, HEAD[name] ?? "")
  }
  return f
}
const append = (f: string, text: string) => fs.appendFileSync(f, (fs.readFileSync(f, "utf8").endsWith("\n\n") ? "" : "\n") + text.trim() + "\n")

/** All of the course kit as text, and its gallery's frames (newest last). */
export function readCourseKit(chapter: string) {
  const kit = kitOf(chapter)
  const part = (name: string) => (fs.existsSync(path.join(kit, name)) ? fs.readFileSync(path.join(kit, name), "utf8").trim() : "")
  const look = part("look.json")
  const text = [part("world.md"), look ? `## The world, for the scene-maker (kit/look.json)\n\n${look}` : "", part("threads.md"), part("gallery.md")].filter(Boolean).join("\n\n---\n\n")
  const dir = path.join(kit, "gallery")
  const frames = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f)).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs) : []
  return { text, frames, folder: kit }
}

/** Something added to the course's world; `look` (fonts, inks, roles, minPx) merged into kit/look.json. */
export function addToWorld(chapter: string, note: string, look?: Record<string, unknown>) {
  if (note.trim()) append(file(chapter, "world.md"), `## ${today()}, from ${chapterName(chapter)}\n\n${note.trim()}\n`)
  if (look && Object.keys(look).length) {
    const f = path.join(kitOf(chapter), "look.json")
    const was = fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as Record<string, unknown>) : {}
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, JSON.stringify({ ...was, ...look }, null, 2) + "\n")
  }
}

/** A discovery kept in the course's gallery, with a frame of it (a picture file the app made). Returns the frame's name. */
export function keepDiscovery(chapter: string, d: { scene: number; at: number; title: string; move: string; why: string; frame?: string }) {
  const name = `${chapterName(chapter)}-scene-${String(d.scene).padStart(2, "0")}-${d.at.toFixed(1).replace(".", "_")}${d.frame ? path.extname(d.frame) : ".jpg"}`
  if (d.frame) {
    fs.mkdirSync(path.join(kitOf(chapter), "gallery"), { recursive: true })
    fs.copyFileSync(d.frame, path.join(kitOf(chapter), "gallery", name))
  }
  append(file(chapter, "gallery.md"), `## ${d.title.trim()}\n\n*${chapterName(chapter)}, scene ${d.scene}, at ${d.at.toFixed(1)} s*${d.frame ? ` · frame: \`gallery/${name}\`` : ""}\n\n**The move:** ${d.move.trim()}\n\n**Why it worked:** ${d.why.trim()}\n`)
  return name
}

/** A thread: what a chapter taught under it, its terms, the pictures that carried it. */
export function addThread(chapter: string, t: { thread: string; taught: string; terms?: string; pictures?: string }) {
  const f = file(chapter, "threads.md")
  const entry = `- **${chapterName(chapter)}:** ${t.taught.trim()}${t.terms?.trim() ? ` Terms: ${t.terms.trim()}.` : ""}${t.pictures?.trim() ? ` Pictures: ${t.pictures.trim()}.` : ""}`
  const text = fs.readFileSync(f, "utf8")
  const heading = `## ${t.thread.trim()}`
  const at = text.split("\n").findIndex((l) => l.trim().toLowerCase() === heading.toLowerCase())
  if (at < 0) return append(f, `${heading}\n\n${entry}\n`)
  // under its thread, after the thread's last entry
  const lines = text.split("\n")
  let end = at + 1
  while (end < lines.length && !lines[end].startsWith("## ")) end++
  while (end > at + 1 && !lines[end - 1].trim()) end--
  lines.splice(end, 0, entry)
  fs.writeFileSync(f, lines.join("\n"))
}
