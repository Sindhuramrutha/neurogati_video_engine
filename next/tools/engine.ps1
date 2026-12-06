# The engine's own commands (next\engine\src\bin\): new, source, render, cut-deck, split-doc.
#   .\next\tools\engine.ps1 <command> [args]
# Uses the project's own Bun (next\tools\env.ps1).
param([Parameter(Mandatory)][string]$Command, [Parameter(ValueFromRemainingArguments)][string[]]$Rest)
. (Join-Path $PSScriptRoot "env.ps1")
$ErrorActionPreference = "Continue"
$file = Join-Path $script:Repo "next\engine\src\bin\$Command.ts"
if (-not (Test-Path $file)) { "No engine command '$Command' (the files in next\engine\src\bin\)"; exit 1 }
bun $file @Rest
exit $LASTEXITCODE
