param([Parameter(Mandatory)][string]$Command, [Parameter(ValueFromRemainingArguments)][string[]]$Rest)
. (Join-Path $PSScriptRoot "env.ps1")
$ErrorActionPreference = "Continue"
$file = Join-Path $script:Repo "next\engine\src\bin\$Command.ts"
if (-not (Test-Path $file)) { "No engine command '$Command' (the files in next\engine\src\bin\)"; exit 1 }
bun $file @Rest
exit $LASTEXITCODE
