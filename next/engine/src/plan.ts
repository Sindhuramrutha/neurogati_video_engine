import fs from "node:fs"
import path from "node:path"
import { scenes } from "./chapter.ts"
import { sceneFolder } from "./narration.ts"
import { readJson, saveText } from "./safe.ts"

export interface PlannedScene {
  n: number
  title: string
  direction: string
}
export interface Section {
  n: number
  title: string
  purpose: string
  scenes: PlannedScene[]
}
export interface Plan {
  learners: string
  sections: Section[]
}

export interface PlanInput {
  learners: string
  sections: { title: string; purpose: string; scenes: { title: string; direction: string; content: string }[] }[]
}

const planFile = (chapter: string) => path.join(chapter, "plan", "plan.json")

export function readPlan(chapter: string): Plan | undefined {
  return fs.existsSync(planFile(chapter)) ? readJson<Plan>(planFile(chapter)) : undefined
}

export const sectionOf = (plan: Plan, scene: number) => plan.sections.find((s) => s.scenes.some((x) => x.n === scene))

export function writePlan(chapter: string, input: PlanInput): Plan & { changed: number[] } {
  const problems: string[] = []
  if (!input.learners?.trim()) problems.push("learners: who the video is for, 2-3 lines")
  if (!input.sections?.length) problems.push("sections: at least one")
  input.sections?.forEach((s, i) => {
    if (!s.title?.trim()) problems.push(`section ${i + 1}: a title`)
    if (!s.purpose?.trim()) problems.push(`section ${i + 1}: its purpose, 3-4 lines`)
    if (!s.scenes?.length) problems.push(`section ${i + 1}: at least one scene`)
    s.scenes?.forEach((x, j) => {
      if (!x.title?.trim() || !x.direction?.trim() || !x.content?.trim()) problems.push(`section ${i + 1}, scene ${j + 1}: a title, a direction and its content`)
    })
  })
  if (problems.length) throw new Error(`the plan is not complete:\n- ${problems.join("\n- ")}`)
  const total = input.sections.reduce((t, s) => t + s.scenes.length, 0)
  const planOnly = (n: number) => fs.readdirSync(sceneFolder(chapter, n)).every((f) => f === "content.md")
  for (const n of scenes(chapter).filter((n) => n > total && planOnly(n))) fs.rmSync(sceneFolder(chapter, n), { recursive: true, force: true })
  const extra = scenes(chapter).filter((n) => n > total)
  if (extra.length)
    throw new Error(
      `the chapter already has scene folders beyond ${total} (${extra.join(", ")}), holding earlier work. ` +
        `Ask the owner whether to remove them; the plan is not written until they are gone.`,
    )

  let n = 0
  const changed: number[] = []
  const plan: Plan = {
    learners: input.learners.trim(),
    sections: input.sections.map((s, i) => ({
      n: i + 1,
      title: s.title.trim(),
      purpose: s.purpose.trim(),
      scenes: s.scenes.map((x) => {
        n += 1
        const folder = sceneFolder(chapter, n)
        fs.mkdirSync(folder, { recursive: true })
        const file = path.join(folder, "content.md")
        const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : undefined
        if (before !== undefined && before !== x.content.trim() && !planOnly(n)) changed.push(n)
        fs.writeFileSync(file, x.content.trim() + "\n")
        return { n, title: x.title.trim(), direction: x.direction.trim() }
      }),
    })),
  }
  fs.mkdirSync(path.join(chapter, "plan"), { recursive: true })
  saveText(planFile(chapter), JSON.stringify(plan, null, 2) + "\n")
  fs.writeFileSync(path.join(chapter, "plan", "plan.md"), planMarkdown(plan))
  return { ...plan, changed }
}

export function planMarkdown(plan: Plan): string {
  const lines = ["# The plan", "", "**Who it is for:** " + plan.learners, ""]
  for (const s of plan.sections) {
    lines.push(`## Section ${s.n}: ${s.title}`, "", s.purpose, "")
    for (const x of s.scenes) lines.push(`### Scene ${String(x.n).padStart(2, "0")} — ${x.title}`, "", x.direction, "")
  }
  return lines.join("\n")
}
