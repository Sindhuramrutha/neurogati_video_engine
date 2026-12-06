---
name: look-and-pictures
icon: 🎨
description: The chapter's look, decided in style frames before anything is built, and real, well-chosen pictures for every scene. Read before the look, and before gathering a section's pictures.
---

# Look and pictures

Every video has a look, a film and a lecture alike. Decided once, shown to the owner in frames, and then kept: it is
what makes the chapter one thing, and it becomes the chapter's standard (`look_at_standard`).

## The look (`plan/look.md` and three frames)

A look comes from the subject, not from a house style. Ask what world this chapter lives in (a nineteenth-century
laboratory, a notebook, a night sky, a workshop) and let its materials, light and colours come from there. Loud,
flat candy colours and dark "tech" grounds have been rejected; so has one plain page with nothing happening on it.

**Inside a course, the chapters are one work.** When the owner has approved the look of an earlier chapter, a new
chapter starts from that look (its colours, type, materials, and its way of making a scene) and finds its own
worlds inside it, unless the owner asks for something else. Look at the approved chapter's scenes before proposing
anything; a new chapter that ignores them has to be remade.

Write down, briefly, so that you can keep to it sixty scenes later:

- **The idea**, in two sentences.
- **Colour with meaning.** A colour that stands for something (signal, a kind of ion, the thing being changed) and
  keeps that meaning everywhere. Then a colour script per section: its ground, its light, its temperature, so the
  chapter moves through moods and does not sit in one.
- **Type.** Two typefaces at most, their sizes, how words arrive.
- **The way of drawing**, in one sentence you will reuse word for word when asking for generated pictures, so they match.
- **How archive pictures are treated** (framed, tinted, on paper, full bleed).
- **The worlds** the chapter moves through, and the motifs that return.
- **What this look never does.**

What makes a frame look made with care is old knowledge: a clear structure of light and dark, one place the eye goes
first, figure distinct from ground, empty space that is meant, depth from overlap and scale and atmosphere, real
texture (paper, ink, glass, water), a limited palette used through its whole range of value. What makes a frame look
unmade: a gradient standing in for a place, a small drawing adrift on empty ground, boxes around things by default,
wobbly outlines, a stock cliché.

**Three style frames** (`plan/look/frame-N.html`, 1920×1080): three different moments of the chapter, one of them a
page of writing (how this video writes), built with real pictures and the real type. Use `frame_shot` to see each, and
work on it until it would not look out of place in the best educational films you know. They should be brothers, not
twins. The owner approves the look from these and one pilot scene.

## Pictures

A picture is in a scene because it is the thing being talked about, or shows how it works. Look for it in this order,
and stop at the first one that is right:

1. **The chapter's own.** The source's pictures are the owner's choice: shown when they are good, redrawn in the
   chapter's look when they are poor. `prop_room` holds what the course already has (brains are never drawn by hand).
2. **Real ones**, from the open collections `find_pictures` searches (museums, Wellcome, Wikimedia, NASA and others).
   Search by the thing, by its maker, and by its year or original language.
3. **Well-drawn ones**: scientific illustration libraries, vector marks (an SVG can be recoloured, taken apart, animated).
4. **Computed**: a chart from real numbers, a simulation, a 3D model.
5. **Generated**, in the look's drawing sentence: when nothing real fits and the picture matters.

**Real people and real works appear only as their real pictures.** A generated face of a real scientist is a small
lie, and the owner has ruled it out.

**When the idea moves, the picture moves.** Each idea the voice reaches gets a picture that shows it: its own
picture, or a new, composed view of a larger one (a camera travelling across one painting from the hand to the flute
to the runner works, because each stop *is* the idea being said, and fills the frame). What fails is a picture kept
on screen because it is to hand while the voice has moved on: one image revolved around for several scenes, the
same prop idea after idea. A course prop (the brain) is used where it is the thing being taught, not as the default
thing to put on the stage. This is judgement, not a count: think what each idea needs to be seen.

Before a picture goes in, look at it properly (`composition`): is it truly the thing? Are the anatomy, the hands, the counts, any
text in it right? Is it large enough to fill its place sharply? Is there room for the words beside it? Does it sit in
the look? Is it credited (`keep_picture` records it)? A cut-out that lost its edges is replaced, not repaired. A
travelling shot needs its picture in layers (`cut_out`).

Gather a scene's pictures when you build the scene, not all at once: you will know what you need. And remove the
candidates you did not use.
