// Diagrams and charts (plan item 27): a Mermaid description (flowchart, timeline, mindmap, sequence, pie, xychart,
// quadrant, sankey...) drawn as SVG in the course's colours, by the project's own headless Chrome. The SVG goes in
// the scene's assets/ for the Director to place and animate; a PNG copy is shown to it to look at.
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { readIdentity } from "../../../../engine/src/identity.ts"
import { repo } from "../../../../engine/src/places.ts"
import { anyChrome } from "../../../../engine/src/platform.ts"
import { safeName, sceneAssets, small, workFolder } from "./common.ts"

function chrome(): string {
  const found = anyChrome()
  if (found) return found
  throw new Error("the renderer's Chrome is not here: run the installer again")
}

function runChrome(args: string[], profile: string) {
  return new Promise<string>((resolve, reject) => {
    let out = ""
    const child = spawn(chrome(), ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, ...args], { windowsHide: true })
    child.stdout.on("data", (d: Buffer) => (out += d.toString()))
    child.on("error", reject)
    const timer = setTimeout(() => child.kill(), 60000)
    child.on("exit", () => (clearTimeout(timer), resolve(out)))
  })
}

const mermaidJs = () => path.join(repo, "next", "node_modules", "mermaid", "dist", "mermaid.min.js")

/** Draws a Mermaid description into the scene's assets/<name>.svg; returns it and a picture to look at. */
export async function makeDiagram(chapter: string, scene: number, name: string, description: string) {
  const t = readIdentity(chapter).look.tokens
  const vars = {
    background: t["--bg"] ?? "#ffffff",
    primaryColor: t["--surface"] ?? "#f8f1e5",
    primaryTextColor: t["--fg"] ?? "#202725",
    primaryBorderColor: t["--brand"] ?? "#246b63",
    lineColor: t["--muted"] ?? "#6c746f",
    secondaryColor: t["--accent"] ?? "#31776f",
    tertiaryColor: t["--accent-2"] ?? "#8a6549",
    fontFamily: t["--font-body"] ?? "Georgia, serif",
    fontSize: "22px",
  }
  const work = workFolder(chapter, "diagrams")
  const page = path.join(work, `${safeName(name)}.html`)
  fs.writeFileSync(
    page,
    `<!doctype html><html><head><meta charset="utf-8"><script src="file:///${mermaidJs().replaceAll("\\", "/")}"></script></head>
<body style="margin:0;background:${vars.background}"><div id="out"></div><pre id="err"></pre>
<script>
mermaid.initialize({ startOnLoad: false, theme: "base", themeVariables: ${JSON.stringify(vars)}, securityLevel: "strict" });
mermaid.render("d", ${JSON.stringify(description)}).then(r => { document.getElementById("out").innerHTML = r.svg })
  .catch(e => { document.getElementById("err").textContent = "MERMAID-ERROR: " + (e.message || e) });
</script></body></html>`,
  )
  const profile = path.join(work, "chrome")
  const dom = await runChrome(["--allow-file-access-from-files", "--virtual-time-budget=10000", "--dump-dom", `file:///${page.replaceAll("\\", "/")}`], profile)
  const failed = /MERMAID-ERROR: ([\s\S]*?)<\/pre>/.exec(dom)?.[1]
  if (failed) throw new Error(`the description did not draw: ${failed.trim().slice(0, 400)}`)
  const svg = /<div id="out">([\s\S]*?<\/svg>)/.exec(dom)?.[1]
  if (!svg) throw new Error("the diagram did not draw (no SVG came back); check the Mermaid description")
  const file = path.join(sceneAssets(chapter, scene), `${safeName(name)}.svg`)
  fs.writeFileSync(file, svg.replace(/&nbsp;/g, "&#160;"))
  // a picture of it, to look at
  const view = path.join(work, `${safeName(name)}-view.html`)
  fs.writeFileSync(view, `<!doctype html><html><body style="margin:0;display:grid;place-items:center;height:100vh;background:${vars.background}">${svg}</body></html>`)
  const png = path.join(work, `${safeName(name)}.png`)
  await runChrome(["--allow-file-access-from-files", "--window-size=1600,900", `--screenshot=${png}`, `file:///${view.replaceAll("\\", "/")}`], profile)
  const look = fs.existsSync(png) ? await small(png, path.join(work, `${safeName(name)}-look.jpg`), 960) : undefined
  return { file: path.relative(chapter, file).replaceAll("\\", "/"), look }
}
