#!/usr/bin/env bash
# Installs the Explainer app on this Mac or Linux machine, from a fresh clone or over an existing install.
#   ./next/install.sh            everything the app needs, then a shortcut
#   ./next/install.sh --check    only says what is installed and what is missing; changes nothing
# Everything goes into the project's own .rt/ (and its caches into .rt/cache/): nothing is installed on the system. Delete
# .rt/ and the app is gone. Each step is skipped when its part is already there, so running it again is quick and safe.
# Versions are pinned and every download is checked against its published (or pinned) checksum.
set -euo pipefail
. "$(cd "$(dirname "$0")" && pwd)/tools/env.sh"

NODE_V=24.22.3 BUN_V=1.4.4 ELECTRON_V=39.8.10 FFMPEG_V=6.1.1
HYPERFRAMES=9acf26868015f359212cb3916db69ac3f9c7aa14 HYPERFRAMES_TREE=42e290992dc4bda33a713740d8adf4754ce51b3c
step() { printf '\n\033[36m> %s\033[0m\n' "$1"; }
say() { printf '  %s\n' "$1"; }
fail() { printf '\n\033[31m  The install stopped: %s\033[0m\n' "$1"; exit 1; }

has_node() { [ -x "$RT/node/bin/node" ] && [ "$("$RT/node/bin/node" --version)" = "v$NODE_V" ]; }
has_bun() { [ -x "$RT/bun/bun" ] && [ "$("$RT/bun/bun" --version)" = "$BUN_V" ]; }
has_electron() { [ -x "$ELECTRON" ] && [ "$(tr -d 'v\n' <"$RT/electron/version" 2>/dev/null)" = "$ELECTRON_V" ]; }
has_ffmpeg() { [ -x "$RT/bin/ffmpeg" ]; }
has_libs() { [ -f "$NEXT/node_modules/.package-lock.json" ]; }
has_voice() { [ -f "$NEXT/voice/node_modules/.package-lock.json" ]; }
has_hf() { [ -d "$NEXT/vendor/hyperframes/packages/cli/dist" ] && [ -x "$RT/bin/hyperframes" ]; }
has_chrome() { ls -d "$C"/hyperframes/chrome/chrome-headless-shell/* "$C"/puppeteer/chrome-headless-shell/* >/dev/null 2>&1; }
has_app() { [ -f "$NEXT/build/app/server.js" ]; }
PARTS=("node:Node $NODE_V" "bun:Bun $BUN_V" "electron:Electron $ELECTRON_V" "ffmpeg:ffmpeg $FFMPEG_V" "libs:The app's libraries" "voice:The voice's libraries" "hf:HyperFrames (the renderer)" "chrome:Chrome for rendering" "app:The app, built")
show() { for p in "${PARTS[@]}"; do if "has_${p%%:*}"; then printf '  \033[32m[ok]\033[0m %s\n' "${p#*:}"; else printf '  \033[33m[  ]\033[0m %s\n' "${p#*:}"; fi; done; }

if [ "${1:-}" = "--check" ]; then echo "The Explainer, on this machine ($REPO):"; show; exit 0; fi

echo "Installing the Explainer into $REPO"
step "Checking this machine"
for need in git curl unzip tar; do command -v "$need" >/dev/null || fail "$need is needed. $([ $OS = darwin ] && echo 'Run: xcode-select --install' || echo "Install it with your package manager (for example: sudo apt install $need)"), then run this again."; done
FREE=$(df -Pk "$REPO" | awk 'NR==2{print int($4/1048576)}')
[ "$FREE" -ge 12 ] || fail "this disk has $FREE GB free; the install needs about 12 GB (the libraries, the renderer, Chrome, the voice models)."
say "$(uname -sm), $FREE GB free."
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
# get <url> <name> <published checksums url, or the checksum itself>
get() {
  say "downloading $2"
  curl -fL --retry 3 -sS -o "$RT/downloads/$2" "$1" || fail "could not download $2"
  local want="$3"
  case "$want" in http*) want=$(curl -fsSL "$3" | awk -v n="$2" '{f=$2; sub(/^\*/, "", f); if (f == n) print $1}' | head -1) ;; esac
  [ -n "$want" ] || fail "no published checksum for $2"
  [ "$(sha "$RT/downloads/$2")" = "$want" ] || { rm -f "$RT/downloads/$2"; fail "$2 does not match its checksum (a broken or altered download). Run the install again."; }
  say "checksum matches"
}
fresh() { rm -rf "$RT/downloads/unpack" "$1"; mkdir -p "$RT/downloads/unpack"; }

step "Node $NODE_V"
if has_node; then say "already installed"; else
  n="node-v$NODE_V-$OS-$ARCH"
  get "https://nodejs.org/dist/v$NODE_V/$n.tar.gz" "$n.tar.gz" "https://nodejs.org/dist/v$NODE_V/SHASUMS256.txt"
  fresh "$RT/node"; tar -xzf "$RT/downloads/$n.tar.gz" -C "$RT/downloads/unpack"; mv "$RT/downloads/unpack/$n" "$RT/node"; say "installed"
fi
step "Bun $BUN_V"
if has_bun; then say "already installed"; else
  n="bun-$OS-$BUNARCH"
  get "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_V/$n.zip" "$n.zip" "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_V/SHASUMS256.txt"
  fresh "$RT/bun"; unzip -q "$RT/downloads/$n.zip" -d "$RT/downloads/unpack"; mv "$RT/downloads/unpack/$n" "$RT/bun"; chmod +x "$RT/bun/bun"; say "installed"
fi
step "Electron $ELECTRON_V (the app's window, and the voice)"
if has_electron; then say "already installed"; else
  n="electron-v$ELECTRON_V-$OS-$ARCH.zip"
  get "https://github.com/electron/electron/releases/download/v$ELECTRON_V/$n" "$n" "https://github.com/electron/electron/releases/download/v$ELECTRON_V/SHASUMS256.txt"
  fresh "$RT/electron"; unzip -q "$RT/downloads/$n" -d "$RT/downloads/unpack"; mv "$RT/downloads/unpack" "$RT/electron"; echo -n "$ELECTRON_V" >"$RT/electron/version"; say "installed"
fi
step "ffmpeg $FFMPEG_V (audio and video)"
if has_ffmpeg; then say "already installed"; else
  case "$OS-$ARCH" in
    darwin-arm64) want=8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa ;;
    darwin-x64) want=929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106 ;;
    linux-x64) want=bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa ;;
    linux-arm64) want=754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0 ;;
  esac
  get "https://github.com/eugeneware/ffmpeg-static/releases/download/b$FFMPEG_V/ffmpeg-$OS-$ARCH.gz" "ffmpeg-$OS-$ARCH.gz" "$want"
  gunzip -c "$RT/downloads/ffmpeg-$OS-$ARCH.gz" >"$RT/bin/ffmpeg"; chmod +x "$RT/bin/ffmpeg"; say "installed"
fi
[ "$OS" = darwin ] && xattr -dr com.apple.quarantine "$RT/electron" "$RT/bin" "$RT/bun" 2>/dev/null || true
rm -rf "$RT/downloads"/*

step "The app's libraries (next/node_modules)"
if has_libs; then say "already installed"; else (cd "$NEXT" && npm ci --ignore-scripts --no-audit --no-fund) || fail "installing the app's libraries failed. Its messages are above."; fi
step "The voice's libraries (next/voice/node_modules)"
if has_voice; then say "already installed"; else (cd "$NEXT/voice" && npm ci --ignore-scripts --no-audit --no-fund) || fail "installing the voice's libraries failed. Its messages are above."; fi
step "HyperFrames (the renderer; a few minutes)"
if has_hf; then say "already installed"; else
  if [ ! -f "$NEXT/vendor/hyperframes/package.json" ]; then
    # from its public home, exactly the version our copy is (checked: the same files); its large test media are left out
    mkdir -p "$NEXT/vendor/hyperframes" && cd "$NEXT/vendor/hyperframes" && git init -q
    GIT_LFS_SKIP_SMUDGE=1 git fetch -q --depth 1 https://github.com/heygen-com/hyperframes.git "$HYPERFRAMES" || fail "fetching HyperFrames failed. Check the connection and run the install again."
    [ "$(git rev-parse 'FETCH_HEAD^{tree}')" = "$HYPERFRAMES_TREE" ] || fail "HyperFrames is not the version expected."
    GIT_LFS_SKIP_SMUDGE=1 git checkout -q FETCH_HEAD || fail "unpacking HyperFrames failed"
    cd "$REPO"
  fi
  (cd "$NEXT/vendor/hyperframes" && bun install) || fail "installing HyperFrames' libraries failed"
  for p in parsers lint studio-server share core engine producer player studio inspector shader-transitions cli; do
    (cd "$NEXT/vendor/hyperframes" && bun run --filter "@hyperframes/$p" build) || fail "building @hyperframes/$p failed"
  done
  printf '#!/bin/sh\nexec node "$(dirname "$0")/../../next/tools/hyperframes-gate.mjs" "$@"\n' >"$RT/bin/hyperframes"; chmod +x "$RT/bin/hyperframes"
fi
step "Chrome for rendering"
if has_chrome; then say "already installed"; else node "$NEXT/vendor/hyperframes/packages/cli/bin/hyperframes.mjs" browser ensure || fail "getting Chrome for rendering failed"; fi
step "Building the app"
bun "$NEXT/tools/build-app.ts" || fail "building the app failed"

step "Shortcut"
if [ "$OS" = darwin ]; then
  printf '#!/bin/bash\nexec "%s/start.sh"\n' "$NEXT" >"$HOME/Desktop/Explainer.command" && chmod +x "$HOME/Desktop/Explainer.command" && say "Explainer.command on the Desktop"
else
  mkdir -p "$HOME/.local/share/applications"
  printf '[Desktop Entry]\nType=Application\nName=Explainer\nComment=Teaching videos from a course'"'"'s files\nExec="%s/start.sh"\nTerminal=false\nCategories=Education;\n' "$NEXT" >"$HOME/.local/share/applications/explainer.desktop" && say "Explainer in the applications menu"
fi
printf '\n\033[32mThe Explainer is installed:\033[0m\n'; show
printf '\nOpen it from its shortcut, or: ./next/start.sh\nThe local voice'"'"'s model downloads the first time it speaks (into .rt/).\n'
