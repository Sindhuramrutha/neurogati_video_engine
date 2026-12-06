# Changes to the vendored projects (the seam)

The new app is built **upon** three projects, each a private snapshot on the owner's GitHub
account, added here as a git submodule pinned to one commit. Our engine uses them through
their own extension points (server, SDK, tools, skills, plugins, CLI). Their own code is
changed only where an extension point cannot do the job, and **every such change is listed
here**: so an upstream update can be taken without losing ours. See
[docs/REINNOVATION-PLAN.md](../../docs/REINNOVATION-PLAN.md), Decided items 3 and 9.

**OpenCode is no longer one of them** (19 Nov, plan item 23): it is our own code now, in `next/harness/`, with its
origin, its licence and our changes in [next/harness/README.md](../harness/README.md).

## The three

| Folder | Private copy | Snapshot of | Upstream commit | Licence |
| --- | --- | --- | --- | --- |
| `hyperframes/` | (fetched by the installer) | `heygen-com/hyperframes` | `9acf26868015f359212cb3916db69ac3f9c7aa14` | Apache-2.0 |

Each project's own `LICENSE` and notices stay in its folder, unchanged.

## Taking an upstream update

1. In the project's original repository, find the new commit to take.
2. Apply the difference between the upstream commit above and the new one to the private
   copy, on a branch. Our changes listed below are kept.
3. Run the new app's tests; then move the submodule pin and update the table above.

## Notes

- **HyperFrames' large files are in Git LFS** (199 files, 604 MB: demo and test media). The
  submodule is checked out with `GIT_LFS_SKIP_SMUDGE=1`, so they are pointers here, not
  downloaded. Fetch one with `git lfs pull --include <path>` only when it is needed.
- **Long paths:** Open Design and HyperFrames hold paths past Windows' 260-character limit.
  `core.longpaths` is set in each submodule, and Windows' `LongPathsEnabled` must be on.
- **Short submodule names** (`od`, `omr`, `hf` in `.gitmodules`): with the full path as
  its name, git for Windows refused each submodule (`'$GIT_DIR' too big`, 18 Nov), because
  this repository's own path is 203 characters. A short name keeps git's internal folder
  (`.git/modules/<name>`) short.
- **HyperFrames on Windows:** a few test fixtures under `packages/producer/tests/` differ only
  in letter case; Windows keeps one of each pair. Tests only; nothing we run.
- **HyperFrames telemetry** is on by default upstream. The new app runs it with
  `HYPERFRAMES_NO_TELEMETRY=1`.

## Our changes to their code

| Date | Project | File | What and why |
| --- | --- | --- | --- |
| 2026-12-01 | hyperframes | `packages/producer/src/services/bundledScripts.ts` (+ its test) | A render inlined only `gsap.min.js` from the host's copy; a scene loading `MotionPathPlugin.min.js` from the CDN failed the whole chapter render when the network dropped. Every file of the default CDN's GSAP folder the host ships is now served locally. Commit `d514ac2`. |
