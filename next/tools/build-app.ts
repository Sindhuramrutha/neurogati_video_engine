// Builds the app (next/app) into next/build/app/: the local server (server.js, with the engine's parts it uses) and
// the pages (ui/: app.js, index.html, styles.css).
//   bun next/tools/build-app.ts        (run through: .\next\tools\app.ps1 build)
import path from "node:path"
import { cp, mkdir, readdir, rm, stat } from "node:fs/promises"

const repo = path.resolve(import.meta.dir, "..", "..")
const app = path.join(repo, "next/app")
const out = path.join(repo, "next/build/app")

const fail = (result: Awaited<ReturnType<typeof Bun.build>>, what: string) => {
  if (result.success) return
  for (const log of result.logs) console.error(log)
  throw new Error(`building ${what} failed`)
}

// the app that is open loads some of its parts later: those of earlier builds stay for two days (25 Nov: a build while it was
// open took them away)
for (const dir of [path.join(out, "chunks"), path.join(out, "ui", "chunks")])
  for (const f of await readdir(dir).catch(() => [] as string[])) if ((await stat(path.join(dir, f))).mtimeMs < Date.now() - 2 * 86400_000) await rm(path.join(dir, f), { force: true })
// the server: our own files bundled; node:* and any library stay imports, resolved at run time
fail(
  await Bun.build({
    entrypoints: [path.join(app, "src/server/main.ts")],
    outdir: out,
    target: "node",
    format: "esm",
    splitting: true,
    sourcemap: "linked",
    naming: { entry: "server.js", chunk: "chunks/[name]-[hash].js" },
    plugins: [
      {
        name: "own-code-only",
        setup: (b) => b.onResolve({ filter: /^[^./]/ }, (a) => (path.isAbsolute(a.path) ? undefined : { path: a.path, external: true })),
      },
    ],
  }),
  "the server",
)
// the pages: everything bundled for the browser (Preact, marked)
fail(
  await Bun.build({
    entrypoints: [path.join(app, "src/ui/app.tsx")],
    outdir: path.join(out, "ui"),
    target: "browser",
    format: "esm",
    minify: true,
    sourcemap: "linked",
    // the file viewers (decks, Word, PDF) are their own chunks, loaded only when a file is opened
    splitting: true,
    naming: { entry: "app.js", chunk: "chunks/[name]-[hash].js" },
  }),
  "the pages",
)
await mkdir(path.join(out, "ui"), { recursive: true })
for (const f of ["index.html", "styles.css"]) await cp(path.join(app, "src/ui", f), path.join(out, "ui", f))
// pdf.js reads PDFs in a worker of its own, served beside the pages
await cp(path.join(repo, "next/node_modules/pdfjs-dist/build/pdf.worker.min.mjs"), path.join(out, "ui", "pdf.worker.min.mjs"))
// the Director's terminal draws with xterm.js, whose own stylesheet sits beside the app's
await cp(path.join(repo, "next/node_modules/@xterm/xterm/css/xterm.css"), path.join(out, "ui", "xterm.css"))
// equations in the text as read are drawn with KaTeX: its stylesheet and fonts, beside the pages
await cp(path.join(repo, "next/node_modules/katex/dist/katex.min.css"), path.join(out, "ui", "katex", "katex.min.css"))
await cp(path.join(repo, "next/node_modules/katex/dist/fonts"), path.join(out, "ui", "katex", "fonts"), { recursive: true })
console.log(`built -> ${path.relative(repo, out)}`)
