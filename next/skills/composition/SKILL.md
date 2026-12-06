---
name: composition
icon: 📐
description: How a scene is made so that what reaches the viewer is right: the whole screen designed, built, watched from start to end, mended and watched again. Read before building or changing any scene.
---

# Composition

You write code, and the viewer sees a screen. Nearly every mistake the owner finds lives in that gap: each thing was
right when it was written, and wrong together, a moment later, at full size. You cannot think your way across it.
**Design the whole screen, build it, watch it, mend it, watch it again.** The style is yours; this way of working is not
optional, because without it you have not seen what you made.

## 1. Design the whole screen

Before any code, play the scene in your head, from its first second to its last, and write in the board what the
**whole** screen holds at each turn: what is there, what arrives, what leaves, where the eye goes. Decide where the
picture lives and where the words live for that whole time, not for one frame. A thing that arrives at 0:50 needs a
place that is still free at 0:50. If the busiest moment does not fit, the beat holds too much.

For everything on the screen you can say what it does for the viewer now. If you cannot, it is not there.

## 2. Build it from what is really there

Do not type a position from imagination. **Tie things to each other**: a label is placed from the edges of the thing it
names, a line from the point it leaves to the point it lands on, the next picture from the bottom of the one above. When
one moves, the others follow. Measure real sizes: the picture's pixels, the text's box after its font has loaded
(`getBoundingClientRect`), and carry points through the same camera, scale and crop as the picture they sit on.

*An example.* Three animals in a row, their name under them, a fourth animal below. Typed: the name at y 622, the fourth
at y 760. Both look fine alone; then someone enlarges the pictures and they cover each other. Tied: the name's top is
the row's bottom plus a gap, the fourth's top is the name's bottom plus a gap. Enlarge anything, and nothing can touch.

## 3. Watch it, as the viewer will

A sheet of small frames shows the order of things. It does not show what the viewer sees: a label covering a picture's
edge is easily missed in it. So after the sheet, look closely, one or two moments at a time (`look_at_scene` with `at`:
they come larger):

- **the moments between:** the middle of every move, every arrival, every departure, every page turn, the first and the
  last second. Mistakes live there more than in the finished frames;
- **the whole screen, every time:** go round it edge to edge, not only to the thing you just made.

Look with fresh eyes. You know what you meant, so you will see it whether it is there or not. Ask what someone who has
never read the script would see: what touches what, what is cut or covered, what points at nothing, what is small or
lost, what is missing, what is untrue. Look for what is wrong first, and only then for what is good.

## 4. Mend the cause, and watch again

Ask why it could happen, and mend that: often two things that should have been tied were not. Then look for the same
cause in the other scenes. **A change is a new scene.** A moved picture, a new voice, a longer line, a change in shared
code can break what was right, so watch the whole scene again after every change, not only the spot you touched. A scene
is done when a full watch finds nothing.

You will make many scenes, and the fortieth will tempt you to trust the code. Take them a few at a time, and watch each.

## What good looks like here

`look_at_standard` shows the best of this chapter, and `course_kit` the best of the course. Look at why those work: what
you see first, how the words and the picture share the screen, what is left out. Then find your own way.

## What must hold

- Words, pictures, lines and marks do not cover or cut each other, at any moment, unless it is meant and still reads.
- A line that points lands on its thing. A name is close to what it names.
- Text is at least 32 px, contrast at least 4.5 to 1, and stays long enough to read.
- A picture shows the true thing, whole and clean; where a real photograph exists, the real one. A generated picture is
  often wrong in exactly the part that matters.
- The owner's own words come first (`plan/choices.md`). One holds everywhere: no words standing pale on the page before
  they are said.
