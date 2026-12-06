# Neurogati Video Engine: pipeline v2

This branch is the delivered version of the video pipeline: the Explainer app, which turns a course's files (a deck,
a document, a PDF, Markdown or text) into narrated teaching videos, one per chapter, made by an AI "Director" that
plans, writes and builds every scene, with a person approving each stage.

It is a fixed release, delivered as it stood on 6 December 2026. It does not update itself.

## What you need

- Windows 10 or 11 (64-bit). macOS and Linux work through the `.sh` scripts.
- Several GB of free disk for the app's own tools, and more for the videos (a long chapter's film is 1 to 2 GB).
- `git`, to clone this branch.
- An AI coding agent for the Director, signed in on the machine: Claude Code (recommended), Codex, Gemini CLI,
  OpenCode, Qwen Code or Antigravity CLI.

Everything else (Node, Bun, Electron, ffmpeg, the HyperFrames renderer and its Chrome, the Kokoro voice) is
downloaded by the installer at pinned, checksummed versions into the repository's own `.rt\` folder. Nothing is
installed system-wide.

## Install and open

From the repository root, in PowerShell:

```powershell
git clone -b pipeline-v2 https://github.com/Sindhuramrutha/neurogati_video_engine.git explainer
cd explainer
.\next\install.ps1     # once: everything the app needs, then an Explainer shortcut
.\next\start.ps1       # or the Explainer shortcut on the desktop / Start menu
```

The app opens as a desktop window. Its pages are also at `http://127.0.0.1:20130` on the same machine only.
Closing the window ends the app and everything it was doing (renders, voices, Director terminals); nothing keeps
running in the background.

## Making a video

1. **Course:** create a course; set its voice, graphics and music on the course page.
2. **Chapter:** add a chapter from its files (a `.pptx`, `.docx`, `.pdf`, `.md` or `.txt`).
3. **Director:** on the chapter's Director page, start an agent. It asks two or three rounds of questions, then plans,
   writes the scripts, designs the look and builds the scenes, section by section.
4. **Approvals:** you approve the plan, the scripts and the look in the Director's chat, then each section in
   Production, where every scene plays live. Ask for changes there in plain words.
5. **Thumbnail:** when every section is with you, the Director makes the chapter's thumbnail; approve it at the end of
   Production.
6. **Video:** on the Video page, choose a size and make the film. The page shows each step (drawing the scenes, the
   sound track, the joining) with its real progress.

A course can also have a **promo**: on the course page, "A promo video for the course" starts a course Director that
makes a trailer from all its chapters.

The bundled **test-demo** course (one short chapter for each kind of input) is made when the app first starts: a
quick way to see the whole path.

## Keys and privacy

API keys (image generation, alternative voices, model providers) are entered in the app, **Settings > Keys**, and
stored only on that machine, in the app's data folder (`data/runtime-data/app/keys.json`), which git ignores. Never
put a key in any other file of this repository.

Courses, voices, pictures and films are kept in the same data folder (`data\` inside the repository folder by
default, ignored by git), so they never end up in a commit.

## Where things are

| Folder | What it is |
|---|---|
| `next/app/` | The desktop app: its server (`src/server/`) and its pages (`src/ui/`) |
| `next/engine/` | The pipeline itself: reading sources, voices, scenes, rendering, the Director's brief |
| `next/skills/` | The craft guides the Director reads (editable in Settings > Skills) |
| `next/kit/` | The scene-making kit shared by all chapters |
| `next/voice/` | The local Kokoro voice |
| `next/demo/` | The test-demo course's input files |
| `next/tools/` | Install, start, build and maintenance scripts |
| `next/test/` | The app's tests (`bun test`) |

The full operating guide, with every page and setting, is [`next/README.md`](next/README.md).

## Third-party components

HyperFrames (the renderer, Apache-2.0) is fetched by the installer from `heygen-com/hyperframes` at the pinned commit
listed in `next/vendor/CHANGES.md`. Other libraries are installed from the locked `package-lock.json` files. Their
licences apply to them.
