# The app: a desktop window, and the same pages in a browser, on top of the engine.
#   .\next\tools\app.ps1 build        # next\build\app\ (seconds)
#   .\next\tools\app.ps1 start        # builds, then opens the desktop window
#   .\next\tools\app.ps1 web          # builds, then serves the pages: http://127.0.0.1:20130
#   .\next\tools\app.ps1 typecheck
param([ValidateSet("build", "start", "web", "typecheck")][string]$Action = "start")
. (Join-Path $PSScriptRoot "env.ps1")
# Bun writes its progress to stderr; Windows PowerShell would stop on it as an error. The exit code is what counts.
$ErrorActionPreference = "Continue"
$Next = Join-Path $script:Repo "next"

function Build-App {
  bun (Join-Path $PSScriptRoot "build-app.ts")
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
}

switch ($Action) {
  "build" { Build-App }
  "typecheck" {
    node (Join-Path $Next "node_modules\typescript\bin\tsc") -p (Join-Path $Next "app") --noEmit
    exit $LASTEXITCODE
  }
  # one way to open the app: the same as its shortcut (checks the install, rebuilds when the code changed)
  "start" { & (Join-Path $Next "start.ps1"); exit $LASTEXITCODE }
  "web" {
    Build-App
    node (Join-Path $Next "build\app\server.js")
  }
}
