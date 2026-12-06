---
name: code-on-screen
icon: 💻
description: Programs on screen: prepared and run first, then shown, written, walked through and their output seen. Read when the source teaches code.
---

# Code on screen

A programming lesson is watched by someone who will type it after. They need to read every character, see why each
line is there, and see what it does. Preparation is half the work.

## Prepare before planning the scenes — `plan/code.md`
- Every program in `source/content.md` (fenced blocks), in order: what it does, what it needs (libraries, data, a seed), what it outputs (a plot, numbers, an error on purpose), which lines carry the idea.
- **Run it** when the language is on this machine (`python --version` etc.; never install anything without asking the owner): keep the real output (the figure as PNG in `assets/code/`, printed numbers as text). The figure the code makes is the figure the video shows. When it cannot run here, draw the output from the same data and say so in `plan/code.md`.
- Where the source shows an expected figure, compare it with yours; a difference is reported to the owner, never hidden.
- The source's code is shown exactly (spacing, names, comments); a fix you think is needed goes to the owner.

## Ways to show it (the owner chose in intake; one can change by section)
- **Typed:** the code appears as if typed, line by line or token by token, at a readable pace, the voice saying why, not reading characters.
- **Whole, then walked through:** all of it shown, then each line or group lit in turn (the rest dimmed) as it is explained.
- **Grows:** a short version first, then lines added where they belong, the new lines marked.
- **Run:** after the code, its output appears beside or below it, the line that made each part of it linked (a highlight on both).

## The editor on screen
- One look for the chapter: a calm editor panel (dark or light from the look), line numbers, the file name, highlighting from `compositions/_lib/highlight`. Monospace at least 28 px (below that code cannot be read on a phone); only as many lines in view as stay readable at that size; long programs scroll or fold, the part being discussed always centred.
- The current line lit; changed lines marked; a cursor where something is being typed. No blinking cursor or typing noise unless the owner wants it.
- Output in its own panel: the plot large and readable (axes, labels at the video's size), printed values in the same monospace.
- Concepts next to the code when they help: the figure's anatomy (Figure, Axes, ticks) drawn over the real plot; an array as a row of boxes; a loop's iterations counted.

## The voice
Says what each line is for ("we make one figure with one axes inside it"), names a function the first time ("subplots"), never spells punctuation. Common mistakes the source lists: shown as the wrong line, its wrong output or error, then the fix.

## Never
Code too small to read · more than one program on screen without a reason · output that the code would not make · retyping the source's code with changes · moving on before the output is seen.
