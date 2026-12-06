# The project's own environment on macOS and Linux (Windows: env.ps1). Sourced by install.sh and start.sh: the project's own
# programs first, every cache and download inside .rt/, nothing phones home.
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RT="$REPO/.rt"
NEXT="$REPO/next"
export PATH="$RT/node/bin:$RT/bun:$RT/bin:$PATH"
C="$RT/cache"
export npm_config_cache="$C/npm" BUN_INSTALL_CACHE_DIR="$C/bun" HF_HOME="$C/huggingface"
export PUPPETEER_CACHE_DIR="$C/puppeteer" HYPERFRAMES_CACHE_DIR="$C/hyperframes" electron_config_cache="$C/electron"
export TMPDIR="$RT/tmp"
export NEXT_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_TELEMETRY=1
mkdir -p "$TMPDIR" "$C" "$RT/bin" "$RT/logs" "$RT/downloads"
case "$(uname -s)" in
  Darwin) OS=darwin; ELECTRON="$RT/electron/Electron.app/Contents/MacOS/Electron" ;;
  Linux) OS=linux; ELECTRON="$RT/electron/electron" ;;
  *) echo "This is for macOS and Linux; on Windows run next\\install.ps1"; exit 1 ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) ARCH=arm64; BUNARCH=aarch64 ;;
  *) ARCH=x64; BUNARCH=x64 ;;
esac
export ELECTRON_RUN_AS_NODE=
unset ELECTRON_RUN_AS_NODE
