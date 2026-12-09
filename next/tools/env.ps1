$script:Repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$script:Rt   = Join-Path $script:Repo ".rt"
$c = Join-Path $script:Rt "cache"

$env:PATH = "$script:Rt\node;$script:Rt\bun;$script:Rt\bin;$script:Rt\gh\bin;" +
  (($env:PATH -split ';' | Where-Object { $_ -and $_ -notmatch 'nodejs' }) -join ';')

$env:npm_config_cache        = "$c\npm"
$env:npm_config_devdir       = "$c\node-gyp"
$env:BUN_INSTALL_CACHE_DIR   = "$c\bun"
$env:XDG_CACHE_HOME          = "$c\xdg"
$env:XDG_DATA_HOME           = "$script:Rt\xdg\data"
$env:XDG_CONFIG_HOME         = "$script:Rt\xdg\config"
$env:XDG_STATE_HOME          = "$script:Rt\xdg\state"
$env:HF_HOME                 = "$c\huggingface"
$env:PUPPETEER_CACHE_DIR     = "$c\puppeteer"
$env:HYPERFRAMES_CACHE_DIR   = "$c\hyperframes"
$env:PLAYWRIGHT_BROWSERS_PATH = "$c\ms-playwright"
$env:electron_config_cache   = "$c\electron"
$env:ELECTRON_BUILDER_CACHE  = "$c\electron-builder"
$env:GH_CONFIG_DIR           = "$script:Rt\gh\config"
$env:TEMP = "$script:Rt\tmp"; $env:TMP = $env:TEMP

$env:GIT_CONFIG_COUNT = "1"; $env:GIT_CONFIG_KEY_0 = "core.longpaths"; $env:GIT_CONFIG_VALUE_0 = "true"

$env:NEXT_TELEMETRY_DISABLED = "1"
$env:DO_NOT_TRACK = "1"
$env:HYPERFRAMES_NO_TELEMETRY = "1"

New-Item -ItemType Directory -Force $env:TEMP, $env:npm_config_cache, $env:BUN_INSTALL_CACHE_DIR | Out-Null
