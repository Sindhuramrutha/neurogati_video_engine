---
name: thumbnails
icon: 🖼️
description: The chapter's thumbnail, one picture that says what this chapter teaches and makes someone want to learn it. Read when every section is with the owner, before make_thumbnail and the thumbnail stop.
---

# Thumbnails

The thumbnail is the chapter's face in a list of videos: the first thing anyone sees of it, often the only thing. It is
made by you, the Director who made the chapter, because you know what it really teaches and which picture carried it.
One thumbnail for each chapter. It is made last, when every section is with the owner, and asked as its own stop.

## What it has to do

At a glance, small, among a dozen others, it must say **what this chapter is about** and **why it is worth watching**,
truthfully. It is a promise the chapter keeps. A viewer who clicks should find exactly what the picture offered.

Ask yourself before you draw anything:
- What is the one idea of this chapter, the thing a viewer leaves with? (Not its list of topics.)
- Which picture of the chapter carried that idea best? You have watched every scene: the moment the owner would
  remember, the drawing that made it click, the real thing at the centre of it.
- What question does the chapter answer? A thumbnail that poses it, visibly, is often stronger than one that names it.

## Seen small

It is seen at about 168 × 94 pixels beside a playing video, and at about 360 × 200 in a grid. Design for the small size
first; `make_thumbnail` shows you both.
- **One subject**, large: a single picture or drawing that fills a good part of the frame. Three small things read as
  none.
- **Few words**: the chapter's name, or a short form of its question, in large type. A handful of words at most beyond
  the name; each word must be readable at the small size. If it needs a sentence, it is the wrong picture.
- **Contrast**: the subject against its ground, the words against theirs. Squint at the small one: what is left is what
  is seen.
- **Keep the bottom right clear**: the video's length is printed over it.
- **Nothing important at the very edges**: players crop and round corners.

## One series: consistent, and each its own

Where the course has a model thumbnail the owner approved (its kit says so, as in `kit/opening.md`), that model is the
frame: copy its page and change only what it says is yours. Everything below serves that.

Every chapter of the course has a thumbnail, and they are seen side by side: on the course page, in a playlist, in
search. They must look like one series at a glance, and no two may look alike. `make_thumbnail` shows you the
thumbnails the other chapters have made beside your own every time: look at them before you choose your idea, and again
before you ask the stop.

**What stays the same (the frame).** The first chapter to make its thumbnail sets it; every other chapter keeps it
exactly: where the chapter number sits and how it is written, the type and colour of the name, the rule, the place and
shape of the chapter's emblem, the paper, the torn edge or the division between frame and picture, what is left clear.
Measure it from theirs (positions, sizes, colours) and copy it; do not "improve" it in one chapter only. If the frame
truly fails for your chapter (a name too long to fit, say), solve it in a way the whole series could take, and say so in
your note so the owner can decide.

**What each chapter makes its own (the picture and its world).** Your picture, your question, your colour of light.
Complement the others, do not echo them:
- a different kind of subject from the chapters beside yours (if theirs are wiring and cells, yours might be a face, an
  instrument, a landscape of activity, a diagram brought to life);
- a different dominant colour, so that the row of twelve reads as a spectrum, not twelve copies of one tone;
- a different scale or distance (close, middle, far), so the row has rhythm;
- your own question, never a near-repeat of another chapter's.
Seen together, the series should read like the course: one voice, and a journey from chapter to chapter.

If you come before others, leave them room: a frame simple enough to repeat, and a picture that does not use up the
course's most obvious image (the whole brain, a neuron) unless your chapter is truly about it.

## The subject, not its history

A thumbnail shows what the chapter is about, not who studied it. Portraits of scientists say "a history lesson"; the
viewer came for the brain. At most one person in any group of small pictures, and none if the chapter's own things say
it better: its creatures, organs, cells, instruments, experiments, models, phenomena.

## True and honest

These are hard rules, the same as in the video:
- The chapter's name exactly as the owner gave it (the course's `kit/opening.md` when it has the names).
- Only what the chapter teaches. No claim, number or promise the chapter does not make.
- Real people and real works only as their real pictures; no invented face for a real person.
- No book page or book figure as the picture (the professor, 2 Dec): remake it, find a similar real picture, or draw it.
- Every picture you bring in has its source recorded (`record_source`), as in the scenes.

Not for this course: shocked faces, red arrows, circles around nothing, ALL CAPITALS shouting, "YOU WON'T BELIEVE". A
calm teacher's thumbnail is clear, beautiful and curious, like the cover of a good book.

## Making it

1. Look again at the chapter's standard (`look_at_standard`) and its strongest scenes (`look_at_scene`); open the course
   kit and the other chapters' thumbnails.
2. Choose the idea: the one picture and the few words. Think of two or three ways and keep the best; say in your note
   what the others were, in one line each.
3. Write `thumbnail/thumbnail.html`: a page exactly 1280 × 720 (`html, body { width: 1280px; height: 720px; margin: 0;
   overflow: hidden }`), its pictures copied beside it into `thumbnail/` (from the chapter's scenes, or found or made as for
   a scene), its fonts the course's. It is a still: no animation needed, nothing that loads late.
4. `make_thumbnail`: it is taken as a picture named after the chapter, `thumbnail/Chapter N - Name - thumbnail.png` (a
   JPEG if the PNG would pass YouTube's 2 MB), and shown
   to you full size and small. Judge the small one first. Mend and take it again until it reads at a glance.
5. `ask_stop "thumbnail"`, with a short note: the idea, why this picture, the other ways you weighed. The owner approves
   it, or asks for changes: make them, and ask again.

When it is approved, the thumbnail is done. Nothing else follows from it: no render unless the owner asks.
