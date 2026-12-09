---
name: stories
icon: 📖
description: Stories told in film: folk tales and stories for children, stories for the public, stories drawn from a chapter, short films and reels. Characters designed once and kept, pictures made in layers and moved like animation, timed to the teller's voice. Read first as a story's Director, and again before the treatment, the look and every section.
---

# Stories

A story is felt before it is understood. The viewer follows **someone** who **wants** something, meets what stands in
the way, and comes out changed, or wiser, or laughing. Everything on screen serves that: who we are looking at, what they
feel, what happens next. A teaching film explains; a story shows a character living through it, and lets the viewer get
there a moment before the character does.

The bar is the best animated films for children and families: the care, the appeal, the staging, the timing, the light.
Reach their **level**, never their **look**: no copied style, character, world or signature of any studio or artist.
The story's world is its own, made from its source and its audience.

## 1. The story before the pictures

- **Find its spine** in one sentence: *who wants what, what stands in the way, how it turns, how it ends*. The ox and the
  donkey: a tired ox wants rest; the donkey's clever trick gets it rest; the trick turns on the donkey, who has to undo it;
  the farmer, who understood every word, laughs. Write it in `plan/treatment.md` before any beat.
- **Beats, not scenes.** Each beat changes something: a want stated, a plan made, a reversal, a reaction, a payoff. A
  scene that changes nothing is cut or merged. A good beat ends on a face.
- **The teller's words are the story's music.** When the owner gives a text or a recording, keep every word and its
  order; your craft is where the scenes fall, what is seen on each phrase, and how long a moment is held. A joke lands on
  the reaction after the line, not on the line.
- **Plant and pay off.** The farmer's gift (he understands animals) is shown at the start in a way the viewer will
  remember, so that his laugh at the end needs no explanation.

## 2. Characters: designed once, kept always

- **Appeal first.** A character the viewer likes looking at: a clear silhouette (recognisable filled black), a simple
  shape language (the ox square, heavy, honest; the donkey round, quick, cheeky; the farmer tall, calm, amused), big
  readable eyes, one or two signature details (a bell, a bead necklace, a checked towel), a small palette of its own
  that no other character shares.
- **The look is found with the owner, by pointing.** Before any sheet, two or three looks side by side, the same moment
  each (see the brief). An example: a first look (soft 3D) was "a bit off"; the owner sent six pictures of a
  flat, ink-lined children's cartoon; then asked for "a proper mix of both"; the approved look was **ink-lined flat
  characters over painted places with real light and depth**. Three rounds that two side-by-side frames would have cut
  to one. Pictures the owner sends outrank every description: keep them in `plan/look/style-refs/`.
- **Two ways to make a cast**, chosen with the owner:
  - **Drawn rigs (the way the approved Telugu story was made):** each character drawn in code as a jointed puppet
    (canvas paths: body, neck, head, eyes, brows, mouth, ears, tail, each leg in two parts), posed by parameters and
    keyed in time. It stays itself in every frame by construction, it can act (a real walk cycle, a hop with
    anticipation, a laugh that sits down), and its face is drawn, so eyes and brows do the acting. A course's stories
    share these rigs: look in the kit before drawing (`course_kit`, `course_work`), and keep yours (`keep_rig`). The
    Telugu story's rigs (`toon.js` with the walk, camera, keys, actor light and shadow; `donkey.js`, `ox.js`,
    `farmer.js`, `bird.js`; `story.js` with bubbles, talking mouths, sound words) are the place to start for a
    cartoon cast.
  - **Generated sheets and cut-outs:** a sheet per character with `make_image` (front, three-quarter, side, the
    expressions), every later picture made from it with `references`, cut out (`cut_out`) to move. Faster to a painted
    finish; it cannot act beyond its poses, and it drifts. Tested on Cloudflare's free FLUX.2: a reference keeps
    a face, clothes and colours, but also its **pose** unless the prompt names the new one plainly, and the **style**
    drifts toward a photograph unless every prompt names it again. For a far pose give the three-quarter or side view.
    On the Telugu story the same character still drifted from picture to picture, expression prompts ("shocked
    donkey") were refused by the generator's filter about six times (say the face, not the feeling: "eyes wide, mouth
    open in an O, ears straight up"), and cut-outs pasted on a painted place did not sit in it: that is why its cast
    was drawn as rigs.
    Look at every new picture beside the sheet; one that drifted is made again, never used.
- **Construction the owner will catch**: a face that is boxy instead of round; a neck that
  is a tube (a neck is a tapered mass joining the skull to the shoulders, with the mane following it); legs that bend
  like a robot's (two curved parts, the knee and hock bending the right ways, the foot planted while the body passes
  over it); shut eyes drawn as grey patches instead of a lash curve; a hand that covers the face.
- **Sizes come from the place.** Measure the place's objects (a door about 2–2.2 m, a hut about 3.5 m, a wall about
  1.5 m) and size every character from them, then exaggerate a little (×1.15–1.3) for a cartoon; further back is
  smaller by the ground's perspective. A donkey drawn without measuring stood twice the height of its hut.

## 3. Places and light

- **An art bible**, in `plan/look.md` before the first picture: the medium, the palette, the light, the level of detail,
  the words every image description repeats so that all pictures look made by one hand. Rewritten the hour the look
  changes, with `plan/choices.md`; the style frames of a look left behind are made again or deleted.
- **A colour script**: the story's light changes with its feeling. Morning work in warm gold; the tired ox in a dusty
  evening; the sly plan in the shed's deep blue night; the donkey's hard day in a hot white noon; the happy end in a
  clean bright morning. Draw it as one strip of small frames at the look stop. One painted place can serve every hour:
  grade it in code (a multiplied tint and screened glows) rather than generating it again.
- **Full-bleed places.** Generated places come out as book pages (margins, a paper edge) or with strangers in them (a
  goat): say "full-bleed, edge to edge, no page, no paper margin, no people, no animals" in every place prompt, and look.
- **Living in the place, not on top of it**:
  - the place's light falls on the character (tinted by the hour, dappled under a tree, warm on the lantern side);
  - a cast shadow on the ground, flattened in the light's direction, and a dark contact under every foot or body that
    touches the ground;
  - characters go behind things as well as in front (a post, a wall, the near grass drawn over their feet);
  - they touch the place: the plough cuts a furrow and throws clods, the hay dents where the ox lies, dust rises from a
    hop, a lantern swings when brushed;
  - places in layers (sky, far fields, the shed, the near grass), so the camera moves through them and the near layer
    passes over the characters.

## 4. Motion: animation, not slides

The pictures are still; the film must not be. Everything alive moves a little, always.

- **Jointed motion, never a morph.** A body moves by its joints (the knee bends, the foot stays planted, the head turns on
  the neck), never by stretching or blending one picture into another.
- **Never fully still.** A standing character breathes (a slow 2–3% scale on the chest, 3–4 s), blinks (an eyelid layer,
  or a brief squash of the eyes every 3–6 s, never in rhythm), shifts its weight. Grass sways, dust drifts, birds cross.
- **The twelve principles, for cut-outs.** Anticipation before every big move (the donkey crouches before it hops);
  squash and stretch on landings and laughs; slow in and slow out (no linear eases on living things); arcs (a head turns
  on a curve, a hop is a parabola); follow-through and overlap (ears and tail settle after the body stops: make them
  separate pieces when it matters); secondary action (the ox's tail flicks while it complains); exaggeration matched to
  the audience (bigger for small children).
- **Staging.** One clear action at a time, in silhouette, where the eye already is. The one who speaks or acts is lit,
  large, or central; the one who listens reacts in a smaller way.
- **Timing to the voice.** An action happens **on** the word that names it (the ox lies down on "పడుకుని"), a reaction
  just **after** the line, a pause is held long enough to read a face. With the owner's recording, the cues are its
  words: place them so.
- **The camera** moves for a reason: a slow push in for a feeling, a wide shot to place us, a close-up for a reaction, a
  pan to follow a walk. Cut on an action or a look. No camera move without a beat to carry it; no jitter.

## 5. Words on screen

In the story's own language and script, few and large: the title, a character's name the first time, a sound word for
fun (ఊఁ… ఊఁ…), the moral if the teller says one. Use a font that has the script; the render fetches any Google Fonts
family by name (`font-family: "Baloo Tammudu 2", sans-serif;`), joined letters and all. A rounded one for children,
a plain one for adults, a book one for a fable told slowly:

| Language | Plain | Rounded (children) | Book |
| --- | --- | --- | --- |
| Telugu | Noto Sans Telugu | Baloo Tammudu 2 | Noto Serif Telugu |
| Hindi, Marathi | Noto Sans Devanagari | Baloo 2 | Noto Serif Devanagari |
| Tamil | Noto Sans Tamil | Baloo Thambi 2 | Noto Serif Tamil |
| Kannada | Noto Sans Kannada | Baloo Tamma 2 | Noto Serif Kannada |
| Malayalam | Noto Sans Malayalam | Baloo Chettan 2 | Noto Serif Malayalam |
| Bengali | Noto Sans Bengali | Baloo Da 2 | Noto Serif Bengali |
| Gujarati | Noto Sans Gujarati | Baloo Bhai 2 | Noto Serif Gujarati |
| Punjabi | Noto Sans Gurmukhi | Baloo Paaji 2 | Noto Serif Gurmukhi |
| Urdu | Noto Sans Arabic | Noto Nastaliq Urdu | Noto Nastaliq Urdu |

Never a font that lacks the script (its letters fall back to another font and their joins break), and never letters
spaced apart (`letter-spacing` breaks the joins). Measure a line after its font has loaded: these scripts stand taller
than Latin (give lines `line-height` 1.5 or more). Subtitles, if the owner wants them, come from the voice, not from you.

## 6. Sound

Music that follows the colour script (light and playful for the trick, a small low note for the turn, a warm swell at
the end), quiet under the voice. Sounds that make the world real: hooves, the plough in earth, a barn door, birds at dawn,
the donkey's bray, the farmer's laugh (`set_sounds`). Silence for one beat before a payoff.

## 7. Forms

| Form | Shape |
| --- | --- |
| Children, 1–3 min | one clear want, three to five beats, bright and simple, a gentle ending; big expressions |
| Children or public, 3–8 min | an opening that sets the world, two turns, a midpoint, a fuller ending; quieter moments allowed |
| From a chapter | one person or idea of the chapter lived as a story (a scientist's night of discovery, a day in a neuron's life); true to the chapter, its facts unchanged |
| Reel, short | a hook in the first two seconds, one turn, an ending that invites a replay; the frame the owner chose |

Ask the owner which, and propose another when the story wants it.

## 8. The look stop

Show: the looks you offered and the one chosen, the owner's reference pictures beside it, the character sheets (or the
rigs, posed), the places, the colour script, three style frames in the chosen look (one with two characters together,
one with words on screen), and one pilot scene built and moving. The owner judges the level here; do not build further
until they approve.
