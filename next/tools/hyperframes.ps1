param([ValidateSet("install", "build", "command")][string]$Action = "build")
. (Join-Path $PSScriptRoot "env.ps1")
$ErrorActionPreference = "Continue"
$Hf = Join-Path $script:Repo "next\vendor\hyperframes"

function Write-Command {
  $bin = Join-Path $script:Rt "bin"
  New-Item -ItemType Directory -Force $bin | Out-Null
  Set-Content (Join-Path $bin "hyperframes.cmd") "@node `"%~dp0..\..\next\tools\hyperframes-gate.mjs`" %*" -Encoding ascii
  [IO.File]::WriteAllText((Join-Path $bin "hyperframes"),
    "#!/bin/sh`nexec node `"`$(dirname `"`$0`")/../../next/tools/hyperframes-gate.mjs`" `"`$@`"`n")
  "the command: hyperframes (through the gate)"
}

switch ($Action) {
  "install" {
    Set-Location $Hf
    bun install
    exit $LASTEXITCODE
  }
  "build" {
    Set-Location $Hf
    $chain = "parsers", "lint", "studio-server", "share", "core", "engine", "producer", "player", "studio",
             "inspector", "shader-transitions", "cli"
    foreach ($p in $chain) {
      bun run --filter "@hyperframes/$p" build
      if ($LASTEXITCODE) { "building @hyperframes/$p failed"; exit $LASTEXITCODE }
    }
    Write-Command
  }
  "command" { Write-Command }
}
