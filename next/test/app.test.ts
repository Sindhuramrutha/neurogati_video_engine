// The app's own tests (25 Nov): what a member of the team relies on, on Windows, macOS and Linux. Run: bun test next/test
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

// the work goes to a temporary home, never to a real one
const home = fs.mkdtempSync(path.join(os.tmpdir(), "explainer-test-"))
process.env.EXPLAINER_HOME = home
afterAll(() => fs.rmSync(home, { recursive: true, force: true }))
const demo = path.join(import.meta.dir, "..", "demo")

const { courses, pipeline, repo } = await import("../engine/src/places.ts")
const { createChapter, makeSource, readSettings } = await import("../engine/src/source.ts")
const { readNarration, cueTimes } = await import("../engine/src/narration.ts")
const { ensureDemo } = await import("../engine/src/demo.ts")
const platform = await import("../engine/src/platform.ts")
const { AssetSink, extractDocument } = await import("../engine/src/reader/extraction.js")
const { saveInstructions } = await import("../engine/src/identity.ts")
const { skillLines } = await import("../engine/src/skills.ts")

const text = (chapter: string) => fs.readFileSync(path.join(chapter, "source", "content.md"), "utf8")
const pictures = (chapter: string) => JSON.parse(fs.readFileSync(path.join(chapter, "source", "pictures.json"), "utf8")) as { file: string; use: boolean }[]

describe("where the work lives", () => {
  test("in the folder it is told", () => {
    expect(pipeline).toBe(home)
    expect(courses).toBe(path.join(home, "courses"))
    expect(fs.existsSync(path.join(repo, "next", "app", "main.cjs"))).toBe(true)
  })
})

describe("every kind of input", () => {
  test("the sample course is made where there is none, once", async () => {
    expect((await ensureDemo()).length).toBe(3)
    expect(await ensureDemo()).toEqual([])
  })
  for (const [kind, name] of [["PowerPoint", "sky-powerpoint"], ["Word", "sky-word"], ["Markdown", "sky-markdown"]] as const)
    test(`${kind}: its headings, its points, its numbers and its picture`, () => {
      const chapter = path.join(courses, "sample-course", name)
      const t = text(chapter)
      for (const said of ["Why the sky is blue", "Light as waves", "Why sunsets are red", "450 nanometres", "one over the fourth power"]) expect(t).toContain(said)
      expect(t).toMatch(/^#+ Why sunsets are red/m)
      expect(t).toMatch(/^- .*[Ss]hort waves are scattered/m)
      expect(pictures(chapter).length).toBe(1)
      expect(t).toContain("[picture: pictures/")
      expect(fs.existsSync(path.join(chapter, "source", pictures(chapter)[0]!.file))).toBe(true)
      expect(fs.existsSync(path.join(chapter, "DIRECTOR.md"))).toBe(true)
    })
  test("Markdown: its table, its numbered list, its quote; no front matter; its picture once though given beside it", () => {
    const t = text(path.join(courses, "sample-course", "sky-markdown"))
    expect(t).toContain("Colour | Wavelength")
    expect(t).toMatch(/^- 1\. Short waves/m)
    expect(t).toContain("the red of another's evening")
    expect(t).not.toContain("title:")
    expect(t.match(/\[picture:/g)?.length).toBe(1)
  })
  test("a picture the owner leaves out stays out when the files are read again", async () => {
    const chapter = path.join(courses, "sample-course", "sky-word")
    const list = pictures(chapter)
    list[0]!.use = false
    fs.writeFileSync(path.join(chapter, "source", "pictures.json"), JSON.stringify(list))
    await makeSource(chapter)
    expect(text(chapter)).not.toContain("[picture:")
  })
  const bits = (name: string, content: string | Buffer) => (fs.writeFileSync(path.join(home, name), content), path.join(home, name))
  const read = (file: string) => extractDocument(file, new AssetSink(path.join(home, "pics"), home))
  test("Markdown on its own: hard-wrapped lines joined, emphasis and links plain, Obsidian's picture, a missing picture said", async () => {
    fs.copyFileSync(path.join(demo, "sky.png"), path.join(home, "my sky.png"))
    const { blocks } = await read(bits("a.md", "﻿# One\n\nA line that is\nwrapped, with **weight**, a [link](https://x.y) and `code`.\n\n- top\n  - under\n\n![[my sky.png|300]]\n\n![gone](missing.png)\n\n```js\nlet x = 1\n```\n"))
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "paragraph", "list_item", "list_item", "figure", "paragraph", "paragraph"])
    expect(blocks[1]!.text.replace(/\s+/g, " ")).toBe("A line that is wrapped, with weight, a link and code.")
    expect(blocks[5]!.text).toContain("missing.png")
    expect(blocks[6]!.text).toContain("let x = 1")
  })
  test("a picture outside the file's own folder is never read", async () => {
    const dir = path.join(home, "inner")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(home, "secret.png"), fs.readFileSync(path.join(demo, "sky.png")))
    fs.writeFileSync(path.join(dir, "b.md"), "![x](../secret.png)")
    expect((await read(path.join(dir, "b.md"))).blocks[0]!.kind).toBe("paragraph")
  })
  test("old and locked files say what to do", async () => {
    await expect(read(bits("old.doc", "x"))).rejects.toThrow("save it from Word as .docx")
    await expect(read(bits("old.ppt", "x"))).rejects.toThrow("save it from PowerPoint as .pptx")
    await expect(read(bits("locked.docx", Buffer.from("d0cf11e0a1b11ae1", "hex")))).rejects.toThrow("password")
    await expect(read(bits("thing.xyz", "x"))).rejects.toThrow("no reader")
  })
})

describe("a script", () => {
  const script = (s: string) => {
    const f = path.join(home, "script.md")
    fs.writeFileSync(f, s)
    return readNarration(f)
  }
  test("its cues and rests are never spoken", () => {
    const n = script("The {sun}sun is **white**.\n\n{rest}Blue {sky}light scatters. {rest-3}So.")
    expect(n.spoken).toBe("The sun is white.\n\nBlue light scatters. So.")
    expect(n.cues).toEqual([{ name: "sun", word: 1 }, { name: "sky", word: 5 }])
    expect(n.rests).toEqual([{ word: 4, seconds: 2.5 }, { word: 7, seconds: 3 }])
  })
  test("a cue is timed by the word after it", () => {
    const n = script("One two {three}three four")
    expect(cueTimes(n, ["One", "two", "three", "four"].map((t, i) => ({ text: t, start_ms: i * 500 })))).toEqual({ three: 1 })
  })
})

describe("this machine", () => {
  test("a program is found by its name, and one that is not here is not", () => {
    expect(platform.which(["definitely-not-a-program-xyz", "git"])).toBeTruthy()
    expect(platform.which(["definitely-not-a-program-xyz"])).toBeUndefined()
  })
  test("a program's children are seen, and it ends with all of them", async () => {
    const node = fs.existsSync(platform.programs.node) ? platform.programs.node : process.execPath
    const parent = spawn(node, ["-e", `require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "the-child"], { stdio: "ignore" }); setInterval(() => {}, 1000)`], { stdio: "ignore" })
    let seen: string[] = []
    for (let i = 0; i < 20 && !seen.length; i++) {
      await new Promise((r) => setTimeout(r, 300))
      seen = platform.childrenOf(parent.pid!).filter((l) => l.includes("the-child"))
    }
    expect(seen.length).toBe(1)
    const gone = new Promise((r) => parent.once("exit", r))
    platform.endTree(parent.pid!)
    await gone
    await new Promise((r) => setTimeout(r, 500))
    expect(platform.childrenOf(parent.pid!).length).toBe(0)
  }, 30_000)
  test("a line of the shell keeps a path with spaces whole", () => {
    expect(platform.runLine("/a b/node", "/c d/x.mjs", "--continue")).toContain(`"/c d/x.mjs" --continue`)
  })
})

describe("what the Director reads", () => {
  test("the course's instructions are in every chapter's brief", async () => {
    const { prepareDirector } = await import("../engine/src/director.ts")
    const chapter = path.join(courses, "sample-course", "sky-markdown")
    saveInstructions(path.join(courses, "sample-course"), "- Teach it calmly, $& and all.")
    prepareDirector(chapter)
    expect(fs.readFileSync(path.join(chapter, "DIRECTOR.md"), "utf8")).toContain("- Teach it calmly, $& and all.")
    expect(readSettings(chapter).title).toBe("Why the sky is blue (Markdown)")
  })
  test("no other agent can be started, and every skill is named", () => {
    const deny = JSON.parse(fs.readFileSync(path.join(courses, "sample-course", "sky-markdown", ".claude", "settings.json"), "utf8")).permissions.deny as string[]
    for (const t of ["Agent", "Task", "Workflow"]) expect(deny).toContain(t)
    for (const s of ["teaching", "direction", "story-and-script", "look-and-pictures", "composition", "storyboard-and-motion", "finishing", "using-the-app"]) expect(skillLines()).toContain(s)
  })
  test("a Director changes only its own chapter, and reaches neither the keys nor a browser of its own", () => {
    const chapter = path.join(courses, "sample-course", "sky-markdown")
    const guard = path.join(repo, "next", "tools", "director-guard.mjs")
    const refused = (tool: string, input: object) =>
      Bun.spawnSync([process.execPath, guard, chapter], { stdin: Buffer.from(JSON.stringify({ tool_name: tool, tool_input: input, cwd: chapter })), env: { ...process.env, BUN_BE_BUN: "1" } }).exitCode === 2
    // its own work
    expect(refused("Write", { file_path: path.join(chapter, "compositions", "scene-01", "scene.js"), content: "x" })).toBe(false)
    expect(refused("Bash", { command: "rm -rf compositions/scene-01/tmp; ls plan" })).toBe(false)
    expect(refused("Bash", { command: "hyperframes lint compositions/scene-01/scene.html --json" })).toBe(false)
    expect(refused("Read", { file_path: path.join(repo, "next", "skills", "teaching", "SKILL.md") })).toBe(false)
    // not its own
    expect(refused("Write", { file_path: path.join(repo, "next", "skills", "teaching", "SKILL.md"), content: "x" })).toBe(true)
    // (the test's own courses are in the system's temp folder, which is a Director's to use: the repository stands for "elsewhere")
    expect(refused("Edit", { file_path: path.join(repo, "README.md"), new_string: "x" })).toBe(true)
    expect(refused("Bash", { command: `rm -rf "${path.join(repo, "next", "skills").replaceAll("\\", "/")}"` })).toBe(true)
    expect(refused("Read", { file_path: path.join(pipeline, "runtime-data", "app", "keys.json") })).toBe(true)
    expect(refused("Bash", { command: "npx hyperframes check --json" })).toBe(true)
    expect(refused("Bash", { command: "git push origin main" })).toBe(true)
    expect(refused("Bash", { command: "nvidia-smi" })).toBe(true)
  })
  test("the scene-maker comes with a Director, and builds a scene from its spec timed by the voice", async () => {
    const chapter = path.join(courses, "sample-course", "sky-markdown")
    for (const f of ["leaf.js", "leaf-cream.jpg", "SCENE-MAKER.md"]) expect(fs.existsSync(path.join(chapter, "compositions", "_rig", f))).toBe(true)
    const assets = path.join(chapter, "compositions", "scene-01", "assets")
    fs.mkdirSync(assets, { recursive: true })
    fs.copyFileSync(path.join(demo, "sky.png"), path.join(assets, "sky.png"))
    fs.mkdirSync(path.join(chapter, "assets", "voice"), { recursive: true })
    const said = "Why is the sky blue on a clear day".split(" ").map((text, i) => ({ text, start_ms: 500 + i * 400, duration_ms: 350 }))
    fs.writeFileSync(path.join(chapter, "assets", "voice", "scene-01.words.json"), JSON.stringify({ words: said, duration_ms: 4000 }))
    fs.mkdirSync(path.join(chapter, "plan", "scenes"), { recursive: true })
    fs.writeFileSync(path.join(chapter, "plan", "scenes", "section-1.mjs"), `export default ({ plate, page, G }) => [{
      n: 1, plates: { A: plate(1, "sky.png", [0.5, 0.5, 1], { frac: true }) },
      beats: [["cam", "A", 0.2, 3, [0.5, 0.4, 1.1]], page("The sky", "Why", [[\`is \${G("blue")}\`, "blue"]])],
    }]`)
    const { make } = await import("../kit/scenes/make.mjs")
    expect((await make(chapter, "plan/scenes/section-1.mjs")).map(([n]: [number]) => n)).toEqual([1])
    const html = fs.readFileSync(path.join(chapter, "compositions", "scene-01", "scene.html"), "utf8")
    expect(html).toContain('data-duration="5.50"') // the voice's 4 s and a breath
    expect(html).toContain('W("s01-g1l1", 2.10') // "blue" is the fifth word: 0.5 + 4 x 0.4 s
    expect(html).toContain('<span class="lf-gold">blue</span>')
  })
  test("the course kit gathers what chapters found, and the scene-maker draws in the course's world", async () => {
    const { addThread, addToWorld, keepDiscovery, readCourseKit } = await import("../engine/src/coursekit.ts")
    const chapter = path.join(courses, "sample-course", "sky-markdown")
    addThread(chapter, { thread: "Light", taught: "Blue light scatters most.", terms: "scattering" })
    addThread(chapter, { thread: "Colour", taught: "White light holds every colour." })
    addThread(chapter, { thread: "light", taught: "Sunsets are red: the long path scatters the blue away." })
    const threads = fs.readFileSync(path.join(courses, "sample-course", "kit", "threads.md"), "utf8")
    expect(threads.indexOf("Sunsets")).toBeGreaterThan(threads.indexOf("Blue light")) // under its own thread, not after Colour
    expect(threads.indexOf("Sunsets")).toBeLessThan(threads.indexOf("## Colour"))
    keepDiscovery(chapter, { scene: 1, at: 2.5, title: "The sky in a glass", move: "a torch through milky water", why: "the blue is seen, not said" })
    addToWorld(chapter, "Cream paper and a deep blue ink.", { ink: "#123456" })
    const kit = readCourseKit(chapter)
    expect(kit.text).toContain("The sky in a glass")
    expect(kit.text).toContain("#123456")
    const { make } = await import("../kit/scenes/make.mjs")
    await make(chapter, "plan/scenes/section-1.mjs")
    expect(fs.readFileSync(path.join(chapter, "compositions", "scene-01", "scene.html"), "utf8")).toContain('"ink":"#123456"')
  })
  test("a picture made from a credited one carries its credit, and one nobody recorded is named", async () => {
    const { pictureSources } = await import("../app/src/server/media/sources.ts")
    const { craftTools } = await import("../app/src/server/tools/craft.ts")
    const chapter = path.join(home, "courses", "sample-course", "sources")
    const at = path.join(chapter, "compositions", "scene-01")
    fs.mkdirSync(path.join(at, "assets"), { recursive: true })
    for (const f of ["found", "crop", "mystery"]) fs.writeFileSync(path.join(at, "assets", `${f}.png`), f)
    const p = (f: string) => `compositions/scene-01/assets/${f}.png`
    fs.writeFileSync(path.join(at, "scene.html"), `<img src="${p("crop")}"><img src="${p("mystery")}">`)
    fs.writeFileSync(path.join(chapter, "credits.json"), JSON.stringify([{ file: p("found"), scene: 1, title: "A hydra", author: "A", source: "Commons", licence: "CC BY 4.0", url: "" }]))
    const tool = (n: string) => craftTools.find((t) => t.name === n)!
    expect(await tool("picture_sources").run(chapter, {})).toContain("0 of 2")
    expect(() => tool("record_source").run(chapter, { files: [p("crop")], from: [p("mystery")] })).toThrow(/no source is recorded/)
    await tool("record_source").run(chapter, { files: [p("crop")], from: [p("found")] })
    const after = pictureSources(chapter)
    expect(after.find((x) => x.file === p("crop"))!.credits.map((c) => c.title)).toEqual(["A hydra"])
    const said = String(await tool("picture_sources").run(chapter, {}))
    expect(said).toContain("1 of 2")
    expect(said).toContain("mystery.png (scene 1)")
  })
  test("chapters share what the owner approved and said, and an approval taken back is shared no more", async () => {
    const { approvedWork, keepOwnerWords, otherChapters, ownerWordsElsewhere, relatedWork } = await import("../engine/src/sharing.ts")
    const { decideStop, askAgain } = await import("../engine/src/stops.ts")
    const course = path.join(home, "courses", "shared-course")
    const make = (name: string, scenes: string[]) => {
      const chapter = path.join(course, name)
      scenes.forEach((title, i) => {
        const at = path.join(chapter, "compositions", `scene-0${i + 1}`)
        fs.mkdirSync(at, { recursive: true })
        fs.writeFileSync(path.join(at, "scene.html"), title)
      })
      fs.mkdirSync(path.join(chapter, "plan"), { recursive: true })
      fs.writeFileSync(path.join(chapter, "plan", "plan.json"), JSON.stringify({ learners: "", sections: [{ n: 1, title: "One", purpose: "", scenes: scenes.map((title, i) => ({ n: i + 1, title, direction: "", content: "" })) }] }))
      return chapter
    }
    const a = make("chapter-a", ["A chemical synapse", "Counting sheep"])
    const b = make("chapter-b", ["Elsewhere"])
    expect(otherChapters(b)).toEqual([a])
    expect(approvedWork(b)).toEqual([]) // nothing is shared before the owner approves it
    decideStop(a, "section-1", true)
    expect(relatedWork(b, "how a synapse passes a signal").map((s) => s.title)).toEqual(["A chemical synapse"])
    expect(approvedWork(a)).toEqual([]) // its own work is not another chapter's
    askAgain(a, "section-1")
    expect(approvedWork(b)).toEqual([])
    expect(keepOwnerWords(a, " no pale text, even a single bit ", "section 1")).toBe(true)
    expect(keepOwnerWords(a, "no pale text, even a single bit")).toBe(false)
    expect(ownerWordsElsewhere(b)).toEqual(['- chapter-a, section 1: "no pale text, even a single bit"'])
    expect(ownerWordsElsewhere(a)).toEqual([])
  })
  test("a state file is written whole, and a damaged one is named", async () => {
    const { readJson, saveText } = await import("../engine/src/safe.ts")
    const file = path.join(home, "state", "stops.json")
    saveText(file, '{"plan":"approved"}\n')
    saveText(file, '{"plan":"approved","look":"waiting"}\n')
    expect(readJson<{ look: string }>(file).look).toBe("waiting")
    expect(fs.readdirSync(path.dirname(file))).toEqual(["stops.json"]) // nothing left beside it
    fs.writeFileSync(file, '{"plan":"appr')
    expect(() => readJson(file)).toThrow(/stops\.json is damaged/)
  })
  test("no chapter of anyone ships with the app", () => {
    const shipped = fs.readdirSync(demo).filter((f) => !/^(demo\.json|sky\.png|why-the-sky-is-blue\.(md|docx|pptx))$/.test(f))
    expect(shipped).toEqual([])
  })
})
