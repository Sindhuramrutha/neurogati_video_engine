---
name: maths-on-screen
icon: ∑
description: Equations, counts, ratios, tables, sums and worked numbers: how a teacher makes them seen, not only written. Read when the source has mathematics or numbers that are taught.
---

# Mathematics on screen

The source's equations are in `source/content.md` as LaTeX (`$…$` in a line, `$$…$$` alone). They are the truth: shown
exactly as written, never retyped from memory. Draw them with KaTeX from the chapter (`compositions/_lib/README.md`).

Writing a formula on a page and reading it aloud is not teaching it. A student who watches "8! ÷ (4!)² = 70" appear
line by line has seen arithmetic, not understood why there are seventy ways. The craft here is what a good teacher at a
board does: **the thing first, then the picture of it, then the symbol**, and the symbol arrives as a shortcut for
something the viewer has already watched happen.

## The thing, the picture, the symbol

Every piece of mathematics in a source is about something: nodes, wires, animals, a neuron's position, a brain's
weight. Before any symbol, put that something on screen and act the mathematics out on it.

- The viewer **sees** the objects (drawn, or the real picture), so the question is concrete: "these eight, split into
  two groups of four: how many ways?"
- The viewer **watches a few cases done by hand**: one split made, a second, a third, each one different, counted as
  they appear. Now they know what is being counted, and that doing it by hand will not end soon.
- Then the **symbol arrives as the shortcut**: "there is a way to count them all at once", and the formula is written
  beside the cases it counts, each part tied to what it means (the 8! to "every order of the eight", the (4!)² to "the
  orders inside each group, which do not matter").
- The **answer lands back on the objects**: the seventy shown as seventy small splits filling a grid, or the counter
  stopping at 70, so the number is a number of things.

If the source gives only the symbol, the teaching still begins with the thing: draw what the symbol is about from what
the source says, never with facts it does not give.

## Each kind, and how it is made seen

These are ways the common kinds of source mathematics come alive. Think which one the moment is; most are one of these.

**A count** (ways, combinations, how many). Show the objects, do a few cases by hand, then the formula as the shortcut,
then the answer as a filled grid or a running counter. When the count explodes ("for a hundred nodes, ten to the
twenty-nine"), make the explosion felt: the small case's grid shown, then the big number written in full across the
frame, every zero there, held while the voice lets it sink.

**A ratio or a scale** (E over S, one in forty). Two things side by side, the part drawn inside the whole at its true
proportion: a brain inside a body outline, one in forty as one cell of forty. A ratio is a picture of a part in a whole
before it is a fraction.

**A table** (species and values, positions and lengths). A table's rows are things: each row arrives with its thing (the
animal, the position marked on the diagram), and the table builds as the voice reads it. Then the table is read as a
teacher reads it: the eye walked to the pattern (sorted, or the values placed on a line or a log scale), the
surprising row pointed at and held. The table stays a table the viewer can study, large and clean, never a block of
small grey numbers.

**A quantity that depends on another** (a power law, a curve). The real function plotted, the point moving along it as
the voice changes the input; on a log scale, the straight line drawn through the data and its slope named as what the
law says. A law fitted to data shows the data first, then the line.

**An optimum** (the best position, the least wire). The cost drawn on the object itself (each wire's length written on
the wire), the candidate moved from case to case, and **the sum recomputed on screen for every case**, so the number
under the picture is always the number of the picture. The best case found by watching the number fall, then rise
again past it.

**A worked sum** (a calculation in steps). Written on a board as it is said, one move per line, aligned on `=`, the
change from the line above marked; the earlier lines stay, dimmed; the result boxed and said in words: what it tells
us.

**A big or small number** (10²⁹, a micron). Made felt by what the source itself gives: one millimetre drawn and a micron
on it, the digits in full, two quantities the source names set side by side. Never a comparison from outside the
source.

## The board fills the frame

Mathematics is the page's main thing when it is on screen, and it is laid out like one (`composition`): the working
uses the frame's height, the displayed equation large (never below 44 px, usually far more), the steps in a column at
reading size, the objects they are about beside them, large enough to see. A sum in the top third of an empty page, in
small type, is a page nobody designed. Plan where the last line will sit before the first is written, so the page is
full and balanced when the working is done, not when it starts.

## What is on screen is what is said

The page is always in the state the voice is in. When the voice moves to case B, the picture shows case B **and every
number on screen is B's**: a sum left showing A's values under B's picture tells the viewer something false. When the
voice names a term, that term is lit. A number the voice has not reached is not yet written; a number the voice has
left is dimmed, not gone, while it is still needed.

## Colour with meaning, kept

The main quantity one colour, the thing being changed another, constants a third (or the source's own colour code).
The same symbol keeps its colour on every page of the chapter. Symbols are defined where they appear: a small key beside
the equation (symbol · meaning · unit). Units on every numerical step.

## The voice

The voice says what the mathematics **means**, and lets the page carry the symbols. "The number of ways to choose which
four of the eight go on the left" before (or instead of) "two n choose n". "Eight factorial, every order of the eight,
is forty thousand three hundred and twenty" with what it is, not only the digits. A formula read symbol by symbol
("two n factorial divided by n factorial squared") cannot be followed by ear: say its meaning, point at its parts. Long
numbers are written exactly and said once, plainly, or rounded where the page shows the exact value.

Write the script for the ear (no symbols in it); the page carries the symbols.

## Hold the surprise

When the mathematics says something unexpected (two very different animals with the same ratio; a number that climbs
past anything countable; the best position not where intuition put it), that is the moment the viewer learns. Do not
pass it in a sentence. Stop on it: the two things side by side, the voice asking the question the surprise raises, a
breath to think, then what the source says next. If the source answers it later, say so: "hold on to that; the answer
is coming".

## Once more, faster

After a worked case, the same idea once again, quickly, with the source's next numbers or as a question to the viewer
(asked, a visible pause, answered). The second time is where the viewer finds out they understood.

## Never
A wall of equations · a formula with nothing drawn of what it is about · a count shown only as its answer · a table of
small numbers with no things in it · a number on screen that belongs to another case than the one shown · a sum in the
top third of an empty page · a step skipped because it is "obvious" · symbols read aloud one by one · symbols that change
colour between pages · an equation on screen the voice never mentions · LaTeX typed again by hand when the source has it.
