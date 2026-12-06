# The project's own environment -- like activating a Python venv. Every tool of the new app runs this first:
#   . .\next\tools\env.ps1          (dot-source it: the settings apply to the current PowerShell)
# Afterwards: the project's own Node and Bun come first on PATH, and every cache and download a tool would put in
# your user folder on C: goes into the project's .rt\ instead. Delete .rt\ and nothing is left behind.
$script:Repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$script:Rt   = Join-Path $script:Repo ".rt"
$c = Join-Path $script:Rt "cache"

# tools: the project's own first; any system Node removed, so nothing picks up the wrong one
$env:PATH = "$script:Rt\node;$script:Rt\bun;$script:Rt\bin;$script:Rt\gh\bin;" +
  (($env:PATH -split ';' | Where-Object { $_ -and $_ -notmatch 'nodejs' }) -join ';')

# caches and downloads, by the variable each tool reads
$env:npm_config_cache        = "$c\npm"              # npm
$env:npm_config_devdir       = "$c\node-gyp"         # node-gyp build headers (npm warns "unknown env config": harmless, node-gyp reads it)
$env:BUN_INSTALL_CACHE_DIR   = "$c\bun"              # Bun's package cache
# tools that follow the XDG convention (the harness among them: its data, cache, config, state). All four are set: with
# only the cache set, the harness would still read the owner's own ~\.config\opencode.
$env:XDG_CACHE_HOME          = "$c\xdg"
$env:XDG_DATA_HOME           = "$script:Rt\xdg\data"   # the harness's undo snapshots fit thanks to its short ids (next/harness/README.md)
$env:XDG_CONFIG_HOME         = "$script:Rt\xdg\config"
$env:XDG_STATE_HOME          = "$script:Rt\xdg\state"
$env:HF_HOME                 = "$c\huggingface"      # Hugging Face models (voices, Docling)
$env:PUPPETEER_CACHE_DIR     = "$c\puppeteer"        # HyperFrames' headless Chrome
$env:HYPERFRAMES_CACHE_DIR   = "$c\hyperframes"      # HyperFrames' own: its Chrome, fonts, background-removal model, history
$env:PLAYWRIGHT_BROWSERS_PATH = "$c\ms-playwright"   # Playwright's browsers
$env:electron_config_cache   = "$c\electron"         # Electron downloads
$env:ELECTRON_BUILDER_CACHE  = "$c\electron-builder"
$env:GH_CONFIG_DIR           = "$script:Rt\gh\config" # GitHub CLI sign-in
$env:TEMP = "$script:Rt\tmp"; $env:TMP = $env:TEMP

# git, for every tool run from here (the harness's undo snapshots among them): long paths on. Its snapshot folders under
# .rt\xdg\ pass 260 characters ("Filename too long", 19 Nov). Applies to this environment only, not to the system.
$env:GIT_CONFIG_COUNT = "1"; $env:GIT_CONFIG_KEY_0 = "core.longpaths"; $env:GIT_CONFIG_VALUE_0 = "true"

# nothing phones home
$env:NEXT_TELEMETRY_DISABLED = "1"
$env:DO_NOT_TRACK = "1"
$env:HYPERFRAMES_NO_TELEMETRY = "1"

New-Item -ItemType Directory -Force $env:TEMP, $env:npm_config_cache, $env:BUN_INSTALL_CACHE_DIR | Out-Null
