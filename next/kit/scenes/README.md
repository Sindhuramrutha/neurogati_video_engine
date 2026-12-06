# The scene-maker

The app's own way of building a scene, so no chapter has to invent one. It was carried over on 1 Dec from the way
Chapter 2 of Demystifying-the-Brain was made (its `plan/gen/gen.py`). A scene is written as a **spec**: the pictures it
shows, and **beats** keyed to the words the voice says. The `make_scenes` tool turns a section's specs into each scene's
`scene.html` and `sounds.json`.

Think of it as a place to explore from, not a template. It holds the forms this course has already found (the picture
under a moving camera, the leaf written in ink, the path with medallions, the sheet, the strip, tags and leaders,
rings), ready to try, combine, vary and push further. When a scene asks for something none of them can do, invent it,
and if it is worth having again, make it a piece and keep it (`keep_rig`) so the next chapter can explore from there.

It also takes care of the plumbing, so your attention goes to the idea:
- **Every time comes from the voice.** A beat names a phrase the voice says, never a second.
- **The camera never shows past a picture's edge** for the part of the frame it must fill.
- **The leaf is composed as a page.** Lines are sized to fit, a short page is set larger, and no line falls below the
  course's smallest size.
- **Nothing is rushed.** Pictures change by slow cross-fades, and a page's last line stays whole 1.4 s before it clears.
- **One id, one thing.** A scene that uses an id twice is refused.

It never decides what a scene shows. The picture, what is acted out on it, and the words are yours (the skills).

## Running it

Write a section's specs in `plan/scenes/section-N.mjs`, then call `make_scenes` with
`{ "spec": "plan/scenes/section-N.mjs" }`, adding `"scenes": [5, 6]` to build only some of them.
Run it again after a new voice (the timings follow the words) or an edited spec.

Every scene needs its voice first (`assets/voice/scene-NN.words.json`). Pictures go in the scene's `assets/`.

## A spec

```js
// plan/scenes/section-3.mjs
export const look = {}            // optional: the course's fonts and inks (see "The look")
export default function (kit) {
  const { plate, plateFull, page, G, R, medpath, sheet, strip, merge } = kit
  return [
    {
      n: 15,                                   // the scene's number
      leaf: "cream", leaf_w: 840,              // the leaf's paper and width (a wider leaf for pages heavy with sentences)
      plates: {                                // the pictures, each under its own camera
        A: plate(15, "hydra-micrograph.jpg", [900, 640, 0.95]),         // start: [cx, cy, zoom] in its pixels
        B: plateFull(15, "trembley-engraving.jpg", [0.5, 0.4, 0.9], { frac: true }),  // fractions of the picture
      },
      beats: [
        ["cam", "A", 0.2, 14.0, [980, 600, 1.06]],                      // the camera travels over A for 14 s
        page("Hydra", "In a pond", [["A creature a few", "A creature"], [`that can ${G("regrow")} itself.`, "regrow"]]),
        ["show", "B", ["Trembley", -0.6], "fade", "A"],                 // B fades in over A, 0.6 s before "Trembley"
        ["leafout", ["Trembley", -0.4]],                                // the leaf slides away: B fills the frame
      ],
      extra(K) {                                // what is drawn and acted out on top, timed by K.t("phrase")
        return merge(sheet(K, "q", [["Might it be immortal?", "immortal", 84, kit.INK, "play"]], K.t("Might it")))
      },
    },
  ]
}
```

A **cue** (wherever a time is asked for) is a phrase the voice says (`"regrow"`), a phrase and an offset in seconds
(`["Trembley", -0.6]`), or a number of seconds. A phrase is found after the previous one the beat list used; start it
with `>` to search from the scene's start again. In `extra`, `K.t(phrase, offset)` and `K.e(phrase)` give a phrase's
start and end, `K.at(cue)` any cue, `K.dur` the scene's length.

The beats below place, reveal and point. They do not explain how something works. For that, use `extra(K)`: parts that
move and act on each other, or a canvas drawing driven by the timeline, timed by `K.t("phrase")`.

## Beats

| beat | what it does |
| --- | --- |
| `["cam", plate, cue, seconds, [cx, cy, zoom], ease, mode]` | the camera travels over a picture; mode `"full"` when the leaf is away |
| `["show", plate, cue, "fade", fromPlate]` | a picture cross-fades in (1.5 s), the old one out |
| `page(head, cue, [[text, cue]], [[text, cue, colour]])` | a leaf page: a heading, the sentences, a closing key line |
| `["leaf", [[text, role, colour, cue, {strike: cue}]], until, {top, bottom}]` | a leaf page with any roles: `h` heading, `b` body, `s` small, `k` key, `kk` large key, `g` gold |
| `["leafout", cue]` / `["leafin", cue]` | the leaf slides away / back |
| `["full", [[text, role, colour, cue]], "low"\|"mid", until]` | lines over a full picture (`dim` it first) |
| `["dim", "low"\|"mid", cue, true\|false]` | darkens the foot, or the whole picture, for words over it |
| `["glow", markId, cue, "on"\|"off"\|"beat:3"]` | a glow on a plate's mark |
| `["ring", markId, cue]` / `["ringoff", markId, cue]` | a ring drawn round a part / taken away |
| `["ink", markId, cue, "on"\|"off", part]` / `["wave", markId, cue, "down"\|"up", count, seconds]` | a plate's own lines lit, or light travelling along them |
| `["filter", plate, cue, css, seconds]` / `["drain", plate, cue, amount]` | a picture's filter / its colour drained |
| `["stamp", id, html, cue, [left, top], rotation, colour, px, until]` | a stamp pressed on the leaf |
| `["sound", cue, name, volume]` | a sound effect |

A plate's **marks** (given in its options, in its own pixels): `{ id, kind: "glow", at: [x, y, r], color }`,
`{ id, kind: "ring", at: [x, y, rx, ry, rotation] }`, `{ id, kind: "ink", box: [x, y, w, h], src, parts }`.

Other scene options: `leaf_side: "left"`, `leaf_from_start: false` (the leaf slides in later), `first` (the plate shown
first), `signal: true` (the line being said is lit, those already said settle back), `rigs: ["world.js"]` (the
course's rigs the scene loads), `title: [line, second line]` with `title_until`.

## Pieces (kit)

What `extra(K)` returns: `{ plate: {key: html}, over: html, leaf: html, css, js: [timeline lines], sounds: [[t, name,
volume]] }`. `merge(...)` joins several. The timeline is `tl`; `W(id, t, d)` writes a line in ink;
`LF.draw(tl, "#id", t, d)` draws a stroke.

- **Forms over the scene:**
  - `medpath(K, name, stations, cue, { tOut, head })`: the path with round painted medallions, drawn station by
    station. Its medallions are as large as the road allows (up to a radius of 150). A road holds about
    six stations at its best: with more, the medallions shrink, so split a long road in two or let it travel (the
    camera moving along it).
  - `sheet(K, name, lines, cue, { tOut, pic, ground })`: a full sheet for one statement, a question or a portrait.
  - `strip(K, name, lines, cue, { tOut })`: a torn strip at the foot of a full picture, carrying the line being said.
  - `inset(sheet, html)` puts more on a sheet.
- **On a picture:**
  - `words(K, id, x, y, lines, { align, on })`: words in a picture's quiet space.
  - `tag(id, x, y, html)` with `tagCss(sid)`, `showTag(id, t)`.
  - `lead(id, [x, y], [x, y])` with `showLead`, `hideLead`: a leader from a tag to the exact part it names.
  - `ring(id, cx, cy, rx, ry)` with `showRing`, `hideRing`.
  - `specCard(K, id, x, top, lines)` with `specCss(sid)`.
- **Small pieces:**
  - `txt(id, x, y, text, { size, fam, italic, col, align })`, `svg(w, h, inner)`, `path(id, d, { col, w })`,
    `dot`, `arrowhead`, `img(n, id, file, x, y, w)`.
  - `hide(ids)`, `write(id, t, d)`, `fade`, `draw`, `pop`, `along(id, pathId, t, d)`.
  - `bez`, `smooth`, `travel` for paths and a signal travelling along one.
- **Colours in a line:** `G(text)` gold, `R(text)` red, `B(text)` blue, `C(text, colour)`.
- **The inks:** `kit.INK`, `GOLD`, `RED`, `BLUE`, `PALE`, `NGOLD`.

## The look

Unset, the scene-maker draws in Demystifying-the-Brain's look: Playfair Display and EB Garamond, ink #2B1E14,
gold #9A6A12, madder #9E2B20, indigo #22406E, on cream paper. Another course gives its own in each spec (write it once
in `plan/scenes/look.mjs` and `export { look } from "./look.mjs"`):

```js
export const look = { head: "Source Serif 4", body: "Inter", ink: "#1C2430", gold: "#B07A1A", red: "#A3352B",
  blue: "#2A5A8C", fonts: [["Inter", "inter-latin-400-normal.woff2", 400, "normal"]], minPx: 44 }
```

Fonts are read from the chapter's `assets/fonts/`; a font file that is not there is skipped (Georgia shows instead).
The papers (`leaf-cream`, `leaf-papyrus`, `leaf-night`, `leaf-terra`) and `leaf.js` come into `compositions/_rig/` when
the chapter has none. A course's own replace them for all its chapters (keep_rig).

## Beyond it

The scene-maker is a starting point, not a boundary. `extra(K)` can draw anything: a canvas world, a simulation, a
drawing that builds itself, a form nobody has tried yet. A moment the spec cannot carry can be written by hand in
`scene.html`. Explore freely; when a discovery is worth having again, turn it into a piece (a rig) so it joins what the
next scene and the next chapter explore from.
