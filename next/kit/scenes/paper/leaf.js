/* leaf.js: pictures under a moving camera, and a leaf of paper on which the key lines are written in ink.
   The app's scene-maker (next/kit/scenes) brings it into a chapter's compositions/_rig/ when the chapter has none.
   DOM + GSAP. Load after gsap, before the scene's own script. Everything is a function of timeline time.
   LF.style(look)                  injects the shared CSS once (fonts, plate, leaf materials, ink, stamp); look gives the
                                   course's fonts and inks ({ head, body, ink, gold, red, blue, ngold, fonts: [...] }).
   LF.deckle(el, side, seed)       gives an element a torn paper edge on one side ("left" | "right" | "top" | "bottom").
   LF.camera(tl, el, W, H, box)    -> {at, set(t,[cx,cy,z]), move(t0,d,[cx,cy,z],[cx,cy,z],ease)}: put picture point (cx,cy)
                                   at the centre of box {x,y,w,h} at zoom z, never past the picture's edge.
   LF.write(tl, el, t, d)          ink writes left to right (clip wipe).
   LF.lift(tl, els, t)             a group of lines lifts off the leaf.
   LF.stamp(tl, el, t)             a rubber stamp pressed onto paper.
   LF.draw(tl, path, t, d)         an SVG stroke drawn on (needs pathLength="1"). */
(function () {
  if (window.LF) return;
  const LOOK = {
    head: "Playfair Display", body: "EB Garamond",
    ink: "#2B1E14", gold: "#9A6A12", red: "#9E2B20", blue: "#22406E", ngold: "#E9B955",
    fonts: [
      ["EB Garamond", "eb-garamond-latin-400-normal.woff2", 400, "normal"], ["EB Garamond", "eb-garamond-latin-400-italic.woff2", 400, "italic"],
      ["EB Garamond", "eb-garamond-latin-600-normal.woff2", 600, "normal"], ["EB Garamond", "eb-garamond-latin-600-italic.woff2", 600, "italic"],
      ["EB Garamond", "eb-garamond-latin-700-normal.woff2", 700, "normal"], ["Playfair Display", "playfair-display-latin-400-normal.woff2", 400, "normal"],
      ["Playfair Display", "playfair-display-latin-700-normal.woff2", 700, "normal"], ["Playfair Display", "playfair-display-latin-900-normal.woff2", 900, "normal"],
    ],
  };
  const css = (L) => L.fonts.map(([family, file, weight, style]) =>
    `@font-face { font-family: "${family}"; src: url("assets/fonts/${file}") format("woff2"); font-weight: ${weight}; font-style: ${style}; font-display: block; }`).join("\n") + `
.lf-win { position: absolute; overflow: hidden; }
.lf-plate { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
.lf-plate > img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.lf-plate > svg { position: absolute; inset: 0; overflow: visible; }
.lf-leaf { position: absolute; overflow: hidden; }
.lf-cream { background: #F2E7D0 url("compositions/_rig/leaf-cream.jpg") center/cover; color: ${L.ink}; }
.lf-papyrus { background: #D8BE88 url("compositions/_rig/leaf-papyrus.jpg") center/cover; color: #1E1610; }
.lf-night { background: #16213C url("compositions/_rig/leaf-night.jpg") center/cover; color: #EADFC6; }
.lf-terra { background: #E2BA96 url("compositions/_rig/leaf-terra.jpg") center/cover; color: #2A1A10; }
.lf-shade { position: absolute; pointer-events: none; }
.lf-t { position: absolute; white-space: nowrap; font-family: "${L.body}", Georgia, serif; font-size: 54px; font-style: italic; line-height: 1.15; }
.lf-h { font-family: "${L.head}", Georgia, serif; font-style: normal; font-weight: 400; font-size: 64px; }
.lf-gold { color: ${L.gold}; font-weight: 600; }
.lf-night .lf-gold, .lf-gold.lf-onnight { color: ${L.ngold}; }
.lf-red { color: ${L.red}; font-weight: 600; }
.lf-blue { color: ${L.blue}; font-weight: 600; }
.lf-faded { opacity: .62; }
.lf-stamp { position: absolute; font-family: "${L.head}", Georgia, serif; font-weight: 900; letter-spacing: .06em; text-transform: uppercase;
  border: 7px solid currentColor; border-radius: 10px; padding: 8px 26px 4px; line-height: 1; mix-blend-mode: multiply; }
.lf-stamp small { display: block; font-family: "${L.body}", Georgia, serif; font-weight: 700; font-size: .42em; letter-spacing: .32em; margin-top: 6px; }
.lf-stamp { -webkit-mask-image: url("compositions/_rig/leaf-wear.png"); mask-image: url("compositions/_rig/leaf-wear.png"); -webkit-mask-size: 100% 100%; mask-size: 100% 100%; }
`;
  function style(look) {
    if (document.getElementById("lf-style")) return;
    const s = document.createElement("style");
    s.id = "lf-style";
    s.textContent = css(Object.assign({}, LOOK, look || {}));
    document.head.appendChild(s);
  }
  // seeded random: the same edge every frame and every render
  function rnd(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  function deckle(el, side, seed, depth) {
    const r = rnd(seed || 3), d = depth || 2.2, n = 90, pts = [];
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * 100, j = (r() * 0.7 + r() * 0.5) * d;
      if (side === "left") pts.push(j.toFixed(2) + "% " + u.toFixed(2) + "%");
      else if (side === "right") pts.push((100 - j).toFixed(2) + "% " + (100 - u).toFixed(2) + "%");
      else if (side === "top") pts.push((100 - u).toFixed(2) + "% " + j.toFixed(2) + "%");
      else pts.push(u.toFixed(2) + "% " + (100 - j).toFixed(2) + "%");
    }
    const box = { left: ["100% 0%", "100% 100%"], right: ["0% 100%", "0% 0%"], top: ["0% 100%", "100% 100%"], bottom: ["100% 0%", "0% 0%"] }[side];
    const poly = side === "left" || side === "right" ? pts.concat([box[1], box[0]]) : pts.concat(box);
    el.style.clipPath = "polygon(" + poly.join(",") + ")";
  }
  function camera(tl, el, W, H, box) {
    const hw = box.w / 2, hh = box.h / 2;
    const cl = (c, z, n, half) => (n * z >= 2 * half ? Math.min(Math.max(c, half / z), n - half / z) : n / 2);
    const at = (p) => { const z = p[2], cx = cl(p[0], z, W, hw), cy = cl(p[1], z, H, hh); return { x: hw - cx * z, y: hh - cy * z, scale: z }; };
    return {
      at,
      set(t, p, extra) { tl.set(el, Object.assign(at(p), extra || {}), t); },
      move(t0, d, a, b, ease) { tl.fromTo(el, at(a), Object.assign(at(b), { duration: d, ease: ease || "sine.inOut", immediateRender: false }), t0); },
    };
  }
  function write(tl, el, t, d) {
    tl.fromTo(el, { clipPath: "inset(-25% 100% -25% -2%)", opacity: 1 },
      { clipPath: "inset(-25% -2% -25% -2%)", duration: d, ease: "power1.inOut", immediateRender: false }, t);
  }
  function lift(tl, els, t) { tl.to(els, { y: -18, opacity: 0, duration: 0.75, ease: "sine.inOut", stagger: 0.02 }, t); }
  function stamp(tl, el, t, rot) {
    tl.fromTo(el, { opacity: 0, scale: 1.35, rotation: (rot || -4) - 3 },
      { opacity: 1, scale: 1, rotation: rot || -4, duration: 0.22, ease: "power3.in", immediateRender: false }, t);
    tl.fromTo(el, { scale: 1 }, { scale: 1.025, duration: 0.08, yoyo: true, repeat: 1, ease: "power1.out", immediateRender: false }, t + 0.22);
  }
  function draw(tl, el, t, d, ease) {
    tl.fromTo(el, { strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: d, ease: ease || "power1.inOut", immediateRender: false }, t);
  }
  window.LF = { style, deckle, camera, write, lift, stamp, draw, rnd };
})();
