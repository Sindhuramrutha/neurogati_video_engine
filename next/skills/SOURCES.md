# Where the skills come from

The app's skills are written for calm teaching videos, drawing on these published skills and references. They
are rewritten, not copied; this file keeps the credit and the licences. The app does not show it.

## teaching

Drawn from the previous app's own teaching (the owner, 21 Nov: "the old application does it better by being a real
professor and expert with humbleness"): its Script & Staging agent (`agents/script-staging/AGENT.md`: the teacher of
this course, the voice of a good teacher, teach someone meeting it for the first time, explain to a child and a
scientist at once, never pad); its plan agent (`agents/scene-plan/AGENT.md`: one continuous lesson, what each section
opens and ends on); its rules in code (`app/core/artifacts/plan.js` TEACHING_DEPTH, `app/core/script/narration.js`
VOICE_RULE, SPOKEN_RULE and SCRIPT_JOINS_RULE); and its picture roles (`app/core/plan/scene-vetting.js`: explains,
sets the scene, furniture). Section 1 (the lesson and its packaging) answers what the new app got wrong on 21 Nov: a
decorative picture explained as content, and a book's publisher taught.

## directing

Sources this skill draws on, rewritten for planning teaching films: the principles of multimedia learning (Mayer:
coherence, signalling, redundancy, contiguity, segmenting, pre-training, modality, personalisation, multimedia) and
cognitive load (about four new elements at a time), as applied in guia-matthieu `clawfu-skills` educational-presentation
(MIT) and GarethManning `education-agent-skills` dual-coding-designer (the picture must match the idea's structure;
build progressively); HyperFrames' `story` and `review` references (the one thing, the spine as one example, review as
a harsh first-time viewer, P0/P1/P2 notes, never a score).

## script-writing

Sources this skill draws on, rewritten for calm teaching videos: popnow-ai `popnow-narrated-explainer` (MIT: writing
for the ear, one idea per sentence, sentence lengths, cues and visual-change density); clueso-ai `explain-it-simply`
(Apache-2.0: the hook, the click, the parts, the payoff; cut for clarity); inference-sh `explainer-video-guide`
(MIT: pacing in words a minute, punctuation as pauses); sterlingchin `video-scriptwriter` (MIT: the cold-viewer test,
one ending, read-back pass); HyperFrames' explainer reference (ground it first, one example worked through).

## motion-design

One skill since 21 Nov (the owner: the visual-design and animation-motion skills combined): a scene's look and its
motion are designed together. For its look, it draws on these, rewritten for teaching videos: Anthropic's `frontend-design` (Apache-2.0: deliberate
choices from the subject's own world, structure as information, restraint, the tells of generated design) and
`canvas-design` (minimal text, nothing falls off the page or overlaps); zarazhangrui `frontend-slides` (the fixed
16:9 stage, density limits, check overlap in rendered frames); HyperFrames' `look`, `format` and explainer references
(safe areas, type size by frame height, video compression facts, shapes of information, labels on what they name).

For its motion, rewritten for calm teaching videos: GreenSock's official `gsap-skills` (MIT: timelines and
the position parameter, transforms and opacity, from/fromTo states, performance); LottieFiles `motion-design-skill`
(MIT: easing by direction, entrances longer than exits, the one-third rules, stagger budgets, staging and secondary
motion, the calm emotion register); HyperFrames' own `motion`, `format` and explainer references (arrive slow and
leave clean, ease by role, titles that land still, holds, transitions with a cause, the render contract);
iart-ai `web-animation-skills` (MIT: easing quick guide, one master timeline); Remotion's skills (no-bounce springs,
timing from the frame).

## intake, lecture, scripted-source, maths-on-screen, code-on-screen, openings-and-closings (27 Nov)

Written for the app from what the owner asked (any input, any kind of video, questions in rounds, the owner decides) and
what this course taught, drawing on: Mayer's principles of multimedia learning and his review of evidence-based
instructional video (segmenting, signalling, coherence, worked examples, conversational style); Guo, Kim and Rubin's
study of MOOC video engagement (short segments, drawing as it is said); teaching-centre guides on effective lecture
video (Columbia CTL, UCSD, University at Buffalo CATT); research on live coding against static code examples (Raj et al.
2020; the 2022 UC San Diego study; "Ten quick tips for teaching with participatory live coding", PLOS Comput Biol 2020);
the community presentation skills on skills.sh (presentation-creation, html-presentations: outline before slides,
density limits); math-video practice (one formula or aligned derivation a slide, the term being said pointed at,
as in Scrimba's math guide and 3Blue1Brown's work). Rewritten, not copied.

1 Dec: `maths-on-screen` rewritten and `lecture` deepened after the owner's review of a long lecture chapter, where
later scenes wrote sums on empty pages, read tables of names with none of the things shown, and passed surprises in a
sentence. Drawn on: the concrete-representational-abstract sequence of mathematics teaching (the thing, the picture,
the symbol); worked-example research (Sweller; Renkl: faded examples, the second case faster); 3Blue1Brown's practice of
showing what a formula counts before writing it; Mayer's temporal contiguity (the screen in the state the voice is in).

## composition

Written on 1 Dec from the owner's own corrections across chapters 1, 2, 9 and 10 (22 marked frames: words laid over
pictures and over each other, a heading arriving onto a path already drawn, threads converging on empty air, a heart
painted in a head, stray icons and numbers, leaves half written, one prop repeated scene after scene), set in the
terms of long-standing design practice: Mayer's spatial contiguity and coherence principles (words beside what they
name, nothing extraneous); Müller-Brockmann's grid and Bringhurst's typographic hierarchy (fields decided before
placement, visible steps of size, a page composed down its height); scientific-illustration labelling (labels outside
the subject, leader lines that end on the part and cross nothing); Tufte's layering and separation (each element
earns its ink).

## thumbnails (4 Dec)

The size and limits are YouTube's own (YouTube Help, "Add video thumbnails", support.google.com/youtube/answer/72431:
1280 × 720, 16:9, under 2 MB; the YouTube blog, "Thumbnails: your video's billboard"). The craft (one subject, few
words, read at the small size, a series that belongs together, the bottom right kept clear) is common thumbnail practice,
as in the public skills charlie947 `social-media-skills` youtube-thumbnail and magnus919 `agent-skills` youtube-thumbnail,
rewritten for a calm teaching course: no clickbait, and the course's own rules (real people as real pictures, no book
images, the chapter's name exactly).

## promo (4 Dec)

Written for this app's course promos from common trailer practice (the first seconds decide; one promise; show the real
thing briefly, fewer moments that land; end with the name given room) and course-trailer advice published by course
platforms (keep it short, show the teacher and the outcome, no false urgency), rewritten for a calm teaching course and
bound by the course's own rules: only what the chapters teach, the chapters' names exactly, real people as real pictures,
no book images, every picture's source recorded.

## promo, rewritten (6 Dec)

Rewritten after the first course promo, from the owner's notes on it (an itinerary, a list of questions, photo zooms,
cheesy effects, rushed, pop-ins, the course's gist missing), and from trailer craft: the cold open, three acts that raise
and never resolve, the title reveal and the button (NPR, "The art of the modern movie trailer"; Save the Cat, "Movie
trailers and the Blake Snyder beat sheet"; Jonny Elwyn, "How to edit a movie trailer"; PremiumBeat, "3 ingredients
every great trailer needs"), and course-trailer advice (Udemy, "Create the perfect preview"; University of Calgary
Taylor Institute, "Creating a course trailer": hook in seconds, the outcome from the viewer's side, show how you teach).
