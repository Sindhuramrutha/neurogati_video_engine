// The look the scene-maker draws in: fonts, inks, and the leaf's type. A course gives its own (a spec exports `look`,
// merged over these); unset, these are Demystifying-the-Brain's (Chapter 1's colour world, which the owner chose).
import fs from "node:fs"
import path from "node:path"

export const LOOK = {
  head: "Playfair Display",
  body: "EB Garamond",
  ink: "#2B1E14",
  gold: "#9A6A12",
  red: "#9E2B20",
  blue: "#22406E",
  pale: "#EADFC6",
  ngold: "#E9B955",
  /** [family, file in the chapter's assets/fonts/, weight, style]: only the files the chapter has are declared. */
  fonts: [
    ["EB Garamond", "eb-garamond-latin-400-normal.woff2", 400, "normal"], ["EB Garamond", "eb-garamond-latin-400-italic.woff2", 400, "italic"],
    ["EB Garamond", "eb-garamond-latin-600-normal.woff2", 600, "normal"], ["EB Garamond", "eb-garamond-latin-600-italic.woff2", 600, "italic"],
    ["EB Garamond", "eb-garamond-latin-700-normal.woff2", 700, "normal"], ["Playfair Display", "playfair-display-latin-400-normal.woff2", 400, "normal"],
    ["Playfair Display", "playfair-display-latin-700-normal.woff2", 700, "normal"], ["Playfair Display", "playfair-display-latin-900-normal.woff2", 900, "normal"],
  ],
  /** The leaf's roles: [font ('play' heading, 'play-i' heading italic, 'gar' body), size px, class, width per char per px,
   *  gap before]. h heading · b body · s small body · k key line · kk a larger key line · g a gold body line. */
  roles: {
    h: ["play", 74, "", 0.5, 0], b: ["gar", 52, "", 0.43, 12], s: ["gar", 48, "", 0.43, 10],
    k: ["play-i", 80, "", 0.47, 40], kk: ["play", 104, "", 0.52, 40], g: ["gar", 56, "lf-gold", 0.45, 18],
  },
  /** The owner: the small italic lines were too small. A line that cannot fit at this size must be broken in two. */
  minPx: 46,
}

export const lookOf = (given) => ({ ...LOOK, ...(given ?? {}), roles: { ...LOOK.roles, ...(given?.roles ?? {}) } })

/** The look's fonts the chapter actually has (assets/fonts/). */
export const fontsOf = (chapter, look) => look.fonts.filter(([, file]) => fs.existsSync(path.join(chapter, "assets", "fonts", file)))
