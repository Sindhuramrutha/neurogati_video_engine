# Explainer: teaching videos from a course's files

The Explainer turns a course's files (a deck, a document, a PDF, Markdown or text) into calm, narrated teaching
videos, one per chapter. It is a desktop app (Electron, Windows) with the same pages in a browser at
`http://127.0.0.1:20130`. Everything it needs lives inside this repository's folder (`.rt\`); nothing is installed
on the machine.

## Install and open

On Windows 10 or 11 (64-bit), in PowerShell from the repository root (macOS and Linux: `./next/install.sh`, `./next/start.sh`):

```powershell
.\next\install.ps1            # once: everything the app needs, into .rt\; then an Explainer shortcut
.\next\start.ps1              # or the Explainer shortcut on the desktop / in the Start menu
```

`install.ps1` downloads pinned versions (Node 24.22.3, Bun 1.4.4, Electron 39.8.10, ffmpeg 6.1.1), checks each against
its published checksum, installs the locked libraries, builds HyperFrames and gets its Chrome, then builds the app.
Every step is skipped when its part is already there, so it is safe to run again (after a pull, say).
`install.ps1 -Check` only reports what is there; `-Dev` adds the agent harness (the typecheck and the engine's
command line use it).

`start.ps1` checks the install, rebuilds the app when its code changed, opens the window and waits until the app
answers; a problem is shown in a message box (the shortcut runs it without a window). `start.ps1 -Restart` and
`start.ps1 -Stop` end the app with everything it was doing (renders, voices, terminals). The app's log is
`.rt\logs\explainer.log`.

The Director is an agent you already use (Claude Code, Codex, Antigravity CLI, Gemini CLI, OpenCode, Qwen Code,
DeepSeek Harness). DeepSeek Harness has no terminal chat of its own: the terminal runs the app's small chat for it
(next/tools/dsh-chat.mjs), which drives it over ACP with the chapter's folder and tools; it takes a DeepSeek API key.
Settings > Agents shows which this machine has, whether each is signed in, and installs the npm ones. Gemini CLI no
longer takes a personal Google account (Google ended that on 18 June 2026): it needs a paid Gemini API key, and
Antigravity CLI (`agy`) is the free successor.

Claude Code works on Opus, at high effort while it plans, writes and designs, and medium while it builds, in one
conversation that the app tells what comes next (`config/director.json`). Devin CLI runs on the same models.

## How a chapter is made

The work is split in two:

- **The Director thinks.** One coding agent per chapter (Claude Code, Codex, Gemini CLI, OpenCode, Qwen Code or DeepSeek Harness, on the owner's own login or a
  free tier)
  does all the creative work, with the whole chapter in mind: it plans the sections and scenes, writes every script,
  and designs and builds every scene as an HTML composition, one section at a time. It runs in the chapter's own
  terminal on the Director page (a plain PowerShell in the chapter's folder): one click opens an agent there,
  continuing its last conversation, and the owner talks to it directly.
- **The app processes.** Plain code, no AI: reading the source, the voice and its word timings, pictures, previews,
  the final render, the hand-over (subtitles, chapter marks, transcript, credits). The Director asks the app for
  these through its tools (an MCP server) and never waits on a render: the app tells it when a video is done.

The owner approves at three stops: **the plan**, **the scripts**, and **each section's visuals**, by answering the
Director in its terminal. The agents trust the app's chapters without asking (the app adds them to each agent's
trusted folders).

| Step | Who | What happens |
| --- | --- | --- |
| Files | app | The chapter's files are read into `source/content.md`, with its pictures |
| Plan | Director, then owner | Sections and scenes, each scene's share of the source; the owner approves |
| Concepts and scripts | Director, then owner | What each scene is for, then what the teacher says, with cue marks; the owner approves |
| Voice | app | Each script spoken; every word's time recorded (`cues.json`, `words.json`) |
| Build | Director | Each scene's `scene.html`, `scene.css`, `scene.js`, timed to the cues; checked frame by frame |
| Section video | app, then owner | The section rendered in the background; the owner watches and approves |
| Video | app | The whole film rendered, then its hand-over |

## The pages

- **Course** (top of the rail): the course's chapters, its voice, its graphics (a brand for the frame: titles,
  section cards, intro, outro, the logo in a corner of every scene; and the finish over the film: film grain, a
  vignette, sound effects) and its music.
- **Files:** the chapter's files as they really look, how they are read, and the text as read (tables, equations drawn
  as maths, code blocks, rule lines between slides and before headings); **Extract again** reads them anew.
- **Director:** the chapter's terminal, with a button for each agent on this machine and Stop (Esc).
- **Production:** each section with its video and facts; each scene with its tabs (Source, Plan, Script, Images,
  Code, Checks) and "Watch this scene" (the section's video from where the scene starts).
- **Video:** the whole film, notes at moments (the Director carries them out), and the download.
- **Settings:** the app's skills, your keys, and connecting your own agent.

## Skills

The craft lives in a library of skills (`skills/<id>/SKILL.md`, editable in Settings > Skills), the same for every
course. The Director reads **using-the-app** and **intake** first: intake finds what kind of input it was given (a deck,
a book, notes, a production script, a coding tutorial, mathematics) and what the owner wants (an animated film, a
college lecture, a mix; how close to the source; how it opens), in two or three rounds of questions, and writes the
answers and the skills this chapter needs into `plan/choices.md`. Then it reads only those: teaching, direction,
story-and-script, look-and-pictures, composition, finishing, and as needed lecture, storyboard-and-motion, scripted-source,
maths-on-screen, code-on-screen, openings-and-closings, improving. Their sources and licences:
[skills/SOURCES.md](skills/SOURCES.md).

The owner can give the Director an **intention** when starting it (a box on the Director page), kept in
`plan/intention.md`. Scenes can load KaTeX (equations) and highlight.js (code) from the chapter's `compositions/_lib/`.

## Commands (PowerShell, from the repository root)

```powershell
.\next\start.ps1 [-Restart|-Stop]   # the desktop app (rebuilt when its code changed)
.\next\tools\app.ps1 web            # the same pages in a browser: http://127.0.0.1:20130
.\next\tools\app.ps1 build          # next\build\app\
.\next\tools\app.ps1 typecheck

.\next\tools\engine.ps1 new "<course>" "<chapter>" <file> [<file> ...] [keep]   # -> …\pipeline\courses\<course>\<chapter>\
.\next\tools\engine.ps1 source <chapter>          # read the chapter's files again
.\next\tools\engine.ps1 status <chapter>          # where it stands
.\next\tools\engine.ps1 render <chapter> [draft]  # the whole video -> <chapter>\renders\
.\next\tools\engine.ps1 cut-deck <deck.pptx> <out.pptx> <first> <last>
.\next\tools\engine.ps1 split-doc <document.docx> <out folder>   # one .docx per top-level part (a course's modules)

.\next\tools\hyperframes.ps1 install / build      # the renderer (once)
bun next\tools\docs-tools.ts                      # rewrite docs\TOOLS.md from the code
```

`<chapter>` is the chapter's folder, or `<course>/<chapter>`.

## Where things are kept

```text
…\pipeline\
├── repo\                         this repository (next\ is the app)
├── courses\<course>\
│   ├── course.json, identity\    the course: its title; its voice, style, brand and music
│   └── <chapter>\
│       ├── chapter.json          its files and how they are read
│       ├── source\               content.md (the text as read), pictures\, inputs\
│       ├── plan\                 plan.json, plan.md, taught.md, stops.json (the owner's stops), choices.md
│       ├── compositions\scene-NN\  content.md, concept.md, script.md, handoff.md, cues.json, scene.html/.css/.js,
│       │                           review.md, assets\
│       ├── assets\voice\         scene-NN.mp3 and scene-NN.words.json
│       ├── previews\             section-N.mp4 (each section's video)
│       ├── renders\, handover\   the whole video, and its subtitles, chapter marks, transcript, credits
│       ├── DIRECTOR.md, CLAUDE.md, AGENTS.md, GEMINI.md, .mcp.json, .claude\, .codex\, .gemini\
│       │                         the Director's brief and its connection to the app (written by the app)
│       └── .director\            session.json (the agent's session), activity.jsonl (every tool call), looks\
└── runtime-data\app\             keys.json (your keys, outside the repository), voice samples
```

The test-demo course ships with the app (`demo/`): one chapter per kind of input, made where missing when the app
starts.

## Further reading

- The skills the Director reads: `next/skills/<skill>/SKILL.md` (also in the app, Settings > Skills).
- Every tool the Director has: run `bun next/tools/docs-tools.ts` to write them out from the code.
