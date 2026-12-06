// The app's skills (21 Nov): written guides the Director reads before each kind of work, the same for every course.
//   next/skills/<id>/SKILL.md   frontmatter (name, description), then the guide
// They ship with the app and are edited in Settings > Skills. The Director's brief names each one by its path, so any
// agent (Claude Code, Codex, Gemini CLI) can read them. They are the only design guide: a course has no second one
// (the owner, 21 Nov).
import fs from "node:fs"
import path from "node:path"
import { repo } from "./places.ts"

export const skillsFolder = path.join(repo, "next", "skills")

/** When the Director reads each skill, in the order of the work (25 Nov: one agent, seven skills, each at its stage;
 *  27 Nov: a library: intake finds what the input and the owner want, and names the skills this chapter reads). */
const order = ["using-the-app", "intake", "teaching", "direction", "scripted-source", "story-and-script", "openings-and-closings", "lecture", "look-and-pictures", "composition", "storyboard-and-motion", "maths-on-screen", "code-on-screen", "finishing", "thumbnails", "improving", "promo"]
const when: Record<string, string> = {
  "using-the-app": "first, in every conversation: how the work is judged, the files, the tools, the stops, how a scene is built",
  intake: "second, before any plan: what the input is, what the owner wants (two or three rounds of questions), and which skills this chapter needs",
  "scripted-source": "when the input already writes its video (voice-over, on-screen text, visuals per unit)",
  "openings-and-closings": "when planning and building the chapter's intro, preview, section openings, recaps and summary",
  lecture: "when the owner chose a lecture, or a mix with lecture pages",
  "maths-on-screen": "when the source has equations, derivations, worked numbers, counts, ratios or tables that are taught",
  "code-on-screen": "when the source teaches programming: before planning (prepare and run the code), and before building",
  teaching: "before planning, and again before the lessons",
  direction: "before planning, before the film map, and when you review",
  "story-and-script": "before the story, the scripts, or mending them",
  "look-and-pictures": "before the look, and before gathering a section's pictures",
  composition: "always: before boarding, before building every scene, and whenever you look at one",
  "storyboard-and-motion": "before boarding and building any scene with an idea to explain: films, lectures and mixes",
  finishing: "when a section's scenes are built, before its stop",
  thumbnails: "when every section is with the owner: the chapter's thumbnail, before make_thumbnail and its stop",
  promo: "only as the course's promo Director: the whole promo, from intake to its render",
  improving: "when the owner points at any problem, or asks to improve or change what is already built",
}

export interface Skill {
  id: string
  name: string
  icon: string
  description: string
  when: string
  text: string
  file: string
}

const front = (text: string) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  const fields: Record<string, string> = {}
  for (const line of (m?.[1] ?? "").split(/\r?\n/)) {
    const kv = /^(\w[\w-]*):\s*(.*)$/.exec(line)
    if (kv) fields[kv[1]!] = kv[2]!.trim()
  }
  return fields
}

/** Every skill, in the order of the work. */
export function listSkills(): Skill[] {
  if (!fs.existsSync(skillsFolder)) return []
  const ids = fs.readdirSync(skillsFolder).filter((d) => fs.existsSync(path.join(skillsFolder, d, "SKILL.md")))
  ids.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b))
  return ids.map((id) => {
    const file = path.join(skillsFolder, id, "SKILL.md")
    const text = fs.readFileSync(file, "utf8")
    const f = front(text)
    // its icon, from its own frontmatter ("icon: 🎓"), so the owner changes it with the skill
    return { id, name: f.name ?? id, icon: f.icon ?? "", description: f.description ?? "", when: when[id] ?? "when its work comes up", text, file }
  })
}

/** Saves the owner's edit of one skill (its whole SKILL.md, frontmatter included). */
export function saveSkill(id: string, text: string) {
  if (!/^[a-z0-9-]+$/.test(id) || !fs.existsSync(path.join(skillsFolder, id, "SKILL.md"))) throw new Error(`no such skill: ${id}`)
  if (!front(text).name) throw new Error("a skill starts with its frontmatter: ---, name: …, description: …, ---")
  fs.writeFileSync(path.join(skillsFolder, id, "SKILL.md"), text.replace(/\r\n/g, "\n").trimEnd() + "\n")
  return { saved: id }
}

/** The lines the Director's brief carries: each skill, when to read it, and where it is. */
export const skillLines = () =>
  listSkills()
    .map((s) => `- **${s.name}**, ${s.when}: \`${s.file.replaceAll("\\", "/")}\``)
    .join("\n")
