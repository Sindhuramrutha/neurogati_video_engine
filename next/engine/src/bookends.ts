// The course's intro and outro (plan item 27: identity), made by the app from the course identity: the logo, the
// course and chapter names, in the course's look. compositions/intro/scene.html and compositions/outro/scene.html,
// written by writeRoot when the identity has them on; never edited by agents.
import fs from "node:fs"
import path from "node:path"
import type { Identity } from "./identity.ts"

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)

function bookend(id: "intro" | "outro", seconds: number, logo: string | undefined, top: string, title: string) {
  return `<!doctype html>
<!-- Written by the app (next/engine/src/bookends.ts) from the course identity: do not edit by hand. -->
<html>
  <head><meta charset="utf-8" /></head>
  <body>
    <template>
      <link rel="stylesheet" href="../../assets/identity/look.css" />
      <style>
        #root { position: absolute; inset: 0; overflow: hidden; background: var(--bg, #e9e1d2); color: var(--fg, #202725);
          display: grid; place-items: center; font-family: var(--font-body, Georgia, serif); }
        .wash { position: absolute; inset: -20%; background: radial-gradient(50% 50% at 50% 45%, var(--surface, #f8f1e5) 0%, transparent 70%); }
        .stack { position: relative; display: grid; justify-items: center; gap: 28px; text-align: center; }
        .logo { max-width: 260px; max-height: 200px; opacity: 0; }
        .top { font-size: 34px; letter-spacing: 0.18em; text-transform: uppercase; color: var(--muted, #6c746f); opacity: 0; }
        .title { font-family: var(--font-display, Georgia, serif); font-size: 84px; line-height: 1.1; max-width: 1400px; opacity: 0; }
        .rule { width: 0; height: 4px; border-radius: 2px; background: var(--brand, #246b63); }
      </style>
      <div id="root" data-composition-id="${id}" data-width="1920" data-height="1080" data-duration="${seconds}">
        <div class="wash"></div>
        <div class="stack">
          ${logo ? `<img class="logo" src="../../assets/identity/${esc(path.basename(logo))}" alt="" />` : ""}
          <div class="top">${esc(top)}</div>
          <div class="rule"></div>
          <div class="title">${esc(title)}</div>
        </div>
      </div>
      <script>
        const tl = gsap.timeline({ paused: true });
        tl.to("#root .logo", { opacity: 1, y: 0, duration: 1.0, ease: "power2.out" }, 0.2)
          .to("#root .top", { opacity: 1, duration: 0.9, ease: "power2.out" }, 0.5)
          .to("#root .rule", { width: 240, duration: 1.0, ease: "power2.inOut" }, 0.8)
          .to("#root .title", { opacity: 1, duration: 1.1, ease: "power2.out" }, 1.0)
          .to("#root .stack", { opacity: 0, duration: 0.8, ease: "power1.in" }, ${Math.max(1.5, seconds - 0.9)});
        window.__timelines["${id}"] = tl;
      </script>
    </template>
  </body>
</html>
`
}

/** Writes the intro and outro the identity asks for; returns their lengths (0 when off). */
export function writeBookends(chapter: string, identity: Identity, names: { course: string; chapter: string }) {
  const out = { intro: 0, outro: 0 }
  for (const id of ["intro", "outro"] as const) {
    const setting = identity[id]
    const folder = path.join(chapter, "compositions", id)
    if (!setting.enabled) {
      fs.rmSync(folder, { recursive: true, force: true })
      continue
    }
    fs.mkdirSync(folder, { recursive: true })
    const [top, title] = id === "intro" ? [names.course, names.chapter] : [names.chapter, "Thank you for watching"]
    fs.writeFileSync(path.join(folder, "scene.html"), bookend(id, setting.seconds, identity.logo, top, title))
    out[id] = setting.seconds
  }
  return out
}
