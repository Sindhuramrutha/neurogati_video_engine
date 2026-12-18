---
name: storyboard-and-motion
icon: 🎬
description: Each scene boarded shot by shot, then built and moved to the standard of the best educational films. For films, lectures and mixes: wherever an idea is explained.
---

# Storyboard and motion

The measure is the craft of the best educational films (Kurzgesagt, Vox, TED-Ed, 3Blue1Brown, Veritasium): not their
look, which is theirs, but how much thought is visible in every second. What they share: the picture *is* the
explanation, something is always happening for a reason, and nothing is on screen by accident.

## First, the picture whose working is the idea

Before boarding, find for each scene the picture that explains by what it does: it moves, breaks, fills, competes,
adds up, compares. The first picture you think of is usually an illustration that sits beside the words; often so is
the second. Keep going until removing the picture would remove the explanation. If the scene would teach as well with
the picture gone, the picture is decoration.

## Explain by what happens, not by colouring a picture

A still picture whose parts change colour as they are named (vessels turning gold, a lobe lit, grey figures coming to
full colour) points at a thing. It does not explain it. Colour, glow, rings and fades are for pointing; a concept is
explained by its **working**: something acts, something else changes because of it, and the viewer sees why.

For every idea, find four things before drawing: **the start** (how it is before), **the cause** (what acts), **what
physically changes** (position, shape, number, speed, stiffness, pressure, connection) and **the consequence** (what
is now possible or impossible). Then build the picture from parts that can do it. One flat painting cannot: take it
apart, cut it into layers, or draw the mechanism beside it, and let the painting set the place.

"Formalin is injected through the arteries; a stiffer network gives the whole brain greater integrity." Coloured:
the vessels of a painting turn gold. Explained: the soft brain sags and wobbles when nudged; the plunger goes down and
fluid runs along the big vessel, splits at every fork and reaches the fine ones; where it has passed, the vessels
stop bending and hold the tissue round them; nudged again, the same brain barely moves. Before and after, the same
test, and the reason between them.

Ways a working is shown, to think from: a process runs and can be followed · a part is removed or changed and the
result differs · two cases run side by side under the same test · a cutaway opens and the inside works · quantities
pile up, balance or overflow · many small things obey one rule and a pattern appears · the graph grows out of the
thing it measures, both moving together.

Ask of each beat: with the sound off and every label gone, would the viewer still see what causes what? If only the
colours change, the idea has not been animated yet. Stay inside the source: the motion shows what the source says
happens, and never invents a mechanism or a number; what is simplified or ours is said to be. A quiet portrait or a
page of words needs no mechanism. This is for ideas, and not for movement added to look busy.

## The board (`plan/boards/section-N.md`)

One line a shot: when (the cue or word) · what we see, how close, from where · the place · who acts, and the **verb** ·
what is written, and **where it is written** (its field, clear of the picture: `composition`) · how the camera moves · how it joins the next shot · what it needs (pictures, a rig).

A board is good when you can play the scene in your head from it and nothing is vague. How many shots a scene has
comes from its weight in the map and from the script's cues: a turning point may need many, a quiet scene few. What
to look for as you board:

- **Something moves in every shot for a reason**, and a shot that only waits for the voice is a hole. A long hold is
  fine when it breathes (a slow push, drifting light) or when stillness is the point.
- **Vary** the size, the place, the angle. Three medium shots of centred objects in a row is the look of no decisions.
- **One moment** in the scene that a viewer would describe to a friend.
- **Joins.** Inside a topic the last shot hands to the next (a shape, a colour, a movement carried across). Between
  topics there is a true ending (things settle, hold, rest) and then a true opening (a new place, a question).

## Motion

The camera can push, pull, track, orbit, crane, change focus, travel through layers at different speeds, cut on a
match of shapes, or stay in one continuous take. Things can be drawn on, morph, assemble, unfold, peel, grow, fill,
flow, scatter and gather, count, snap, stretch, follow a path, be revealed by a mask, turn in three dimensions. A fade
is what is left when none of these was chosen: use it when it is right, not because it is first to hand.

What makes motion feel alive is the animator's old knowledge: anticipation before a move and follow-through after it,
arcs and weight, parts that overlap and do not all start and stop together, easing with character, entrances
staggered by meaning (the thing being named arrives on its name).

**Compute, don't fake.** Where the subject has real behaviour (physics, networks, waves, populations, a function),
simulate it, seeded so every frame is repeatable. Real behaviour looks right in a way hand-keyed motion cannot.

**Type belongs with the picture, never on top of it**: large, beside what it names, in its own clear field
(`composition`), moving only with a reason. Never subtitles of the voice.

**Rigs first.** `compositions/_rig/README.md` lists what the course already has, and `list_blocks` the registry's
blocks. A new rig that other chapters could use is kept with `keep_rig`. Reuse the machinery, never the look.

## Study moments

The owner asked for a lecture's clarity inside the film: wonder first, then study. These are added to the film, never
in place of it.

- **The path**, at a section's opening and its turning points: where we came from, where we are, where we are going,
  as a drawn journey the camera visits. Not a heading.
- **The question**, as each scene opens: its one question, large, in the scene's own world. Its answer is written
  before the scene ends.
- **The study page**, in scenes with a real idea, after the picture has done its work: the picture moves aside and
  stays alive, and the idea is written in large patches: the term, what it means, the steps or numbers and what each
  does, the key line, in the source's own terms. The voice goes through it with the viewer; it is written as it is
  said, and it stays until it has been read.
- **The close**, at a section's end: its points written as they are gathered, and what comes next.

Vary where and how these appear (left, right, full, over the softened picture, on a thing inside the scene; hand,
chalk, paper, glass, from the chapter's look), with one rig for the chapter. A scene that is pure story needs no study
page. They must never become slide boxes, or text the voice does not speak to.

## What must hold (legibility, not taste)

These are floors, because below them a viewer cannot read:

- Text at least 32 px on the 1920×1080 frame; contrast at least 4.5 to 1; nothing important in the outer 5% (10% for text).
- A line stays whole on screen for at least a second plus about a third of a second for every word, the last line of
  a scene too. `look_at_scene` tells you which lines fall short.
- Nothing overlaps or is cut off unless you mean it: words have their own field, lines land on their thing, every
  element has a reason (`composition`).
- Only the source's names and numbers. What a word names lands on the word.
