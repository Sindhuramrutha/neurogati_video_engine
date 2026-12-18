param([ValidateSet("build", "start", "web", "typecheck")][string]$Action = "start")
. (Join-Path $PSScriptRoot "env.ps1")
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
  "start" { & (Join-Path $Next "start.ps1"); exit $LASTEXITCODE }
  "web" {
    Build-App
    node (Join-Path $Next "build\app\server.js")
  }
}
