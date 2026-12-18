# Neurogati Video Engine: pipeline v2

The Explainer app: it turns a course's files into narrated videos, chapter by chapter, made by an AI "Director"
with a person approving each stage. It also makes a promo for a course.

This is a fixed release, delivered as it stood on 18 December 2026. It does not update itself.

## What you need

- Windows 10 or 11 (64-bit). macOS and Linux work through the `.sh` scripts.
- Several GB of free disk for the app's own tools, and more for the videos (a long chapter's film is 1 to 2 GB).
- `git`, to clone this branch.
- Claude Code for the Director, signed in on the machine (a Claude subscription or an Anthropic API key).

Everything else (Node, Bun, Electron, ffmpeg, the renderer and its Chrome, the local voice) is downloaded by the
installer into the repository's own `.rt\` folder. Nothing is installed system-wide.

## Install and open

In PowerShell:

```powershell
git clone -b pipeline-v2 https://github.com/Sindhuramrutha/neurogati_video_engine.git explainer
cd explainer
.\next\install.ps1     # once: everything the app needs, then an Explainer shortcut
.\next\start.ps1       # or the Explainer shortcut on the desktop / Start menu
```

On macOS or Linux: `./next/install.sh`, then `./next/start.sh`.

The app opens as a desktop window. `.\next\start.ps1 -Restart` restarts it and `.\next\start.ps1 -Stop` closes it;
either ends everything it was doing (renders, voices, Director terminals).

## Making a video

1. **Course:** create a course. Set its voice, graphics and music on the course page.
2. **Chapter:** add a chapter from its files: a deck, a document, a PDF, Markdown or text, pictures, recordings,
   videos or web links (`.url`).
3. **Director:** on the chapter's Director page, press Open Claude Code. It asks you a few rounds of questions, then plans,
   writes and builds the video.
4. **Approvals:** approve the plan, the scripts and the look in the Director's chat, then each section on the
   Production page, where every scene plays. Ask for changes there in plain words.
5. **Video:** on the Video page, make the film and download it with its subtitles and credits.

**Promo:** on the course page, "A promo video for the course" makes a trailer from its chapters.

The bundled **test-demo** course is made when the app first starts: a quick way to see the whole path.

## Keys and privacy

API keys (image generation, other voices) are entered in the app, **Settings > Keys**, and stored only on that
machine, in a folder git ignores. Never put a key in any file of this repository.

Courses, voices, pictures and films are kept outside the repository's tracked files, so they never end up in a
commit.

## Third-party components

The renderer (HyperFrames, Apache-2.0) is fetched by the installer at the commit listed in `next/vendor/CHANGES.md`.
Other libraries are installed from the locked `package-lock.json` files; their licences apply to them. The sources
the Director's skills draw on are credited in `next/skills/SOURCES.md`.
