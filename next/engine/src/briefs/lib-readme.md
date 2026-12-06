# Libraries in this chapter (put here by the app)

Load them from the chapter itself: a render needs no network.

## KaTeX: equations

```html
<link rel="stylesheet" href="compositions/_lib/katex/katex.min.css">
<script src="compositions/_lib/katex/katex.min.js"></script>
```

`katex.render("\\tau \\frac{dV}{dt} = -(V - E_L) + RI", el, { displayMode: true, throwOnError: false })` once, while the
scene is set up (never per frame). The source's equations are already LaTeX in `source/content.md` ($…$, $$…$$): use
them as written. To move one term, wrap it: `\htmlClass{t-tau}{\tau}` with `trust: true, strict: false`, then animate
`.t-tau` with the timeline. Size it with the element's `font-size` (≥ 44 px for a line someone must read).

## highlight.js: code

```html
<link rel="stylesheet" href="compositions/_lib/highlight/github.min.css">   <!-- or github-dark, atom-one-dark, atom-one-light, vs2015, monokai -->
<script src="compositions/_lib/highlight/highlight.min.js"></script>
```

`el.innerHTML = hljs.highlight(code, { language: "python" }).value` once, at set-up. Split the result per line
(`<span class="ln">` each) to reveal, dim or mark lines with the timeline. Monospace ≥ 28 px; at most about 15 lines in view.
