# HyperFrames, the renderer and its checks: install, build, and the `hyperframes` command on the project's PATH.
#   .\next\tools\hyperframes.ps1 install    # its libraries (about 2 min)
#   .\next\tools\hyperframes.ps1 build      # the CLI and what it needs (a few minutes); also writes the command
#   .\next\tools\hyperframes.ps1 command    # (re)writes only the command
# Afterwards, in the project's environment (next\tools\env.ps1): `hyperframes <command>` -- render, lint, check,
# snapshot, ... (the Director uses it from its shell). The command goes through a gate
# (next\tools\hyperframes-gate.mjs): only a few run at once (the Director's checks beside the app's previews), so the graphics card is never exhausted.
# Rendering uses the system's Chrome and ffmpeg.
param([ValidateSet("install", "build", "command")][string]$Action = "build")
. (Join-Path $PSScriptRoot "env.ps1")
# Bun writes its progress to stderr; Windows PowerShell would stop on it as an error. The exit code is what counts.
$ErrorActionPreference = "Continue"
$Hf = Join-Path $script:Repo "next\vendor\hyperframes"

function Write-Command {
  # for PowerShell/cmd and for bash (the agents' shell); both through the gate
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
    # the CLI and every package it bundles or copies, in order (its root "build" also builds cloud and SDK parts)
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
