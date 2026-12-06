# Brings this copy of the Explainer to the latest release (the "stable" branch): the tested versions only, never the work in
# progress on "main". Your courses, keys and settings are not touched (they are outside git).
#   .\next\update.ps1            closes the app, updates, opens it again
#   .\next\update.ps1 -Check     only says whether a newer release is out; changes nothing
#   .\next\update.ps1 -NoOpen    updates, and leaves the app closed
# What it does: closes the app (a render or a voice in progress goes on at the next start; an agent is closed and opened
# again by the app), moves the code to the latest release, installs only what that release changed (libraries, the
# renderer), rebuilds the app, opens it.
param([switch]$Check, [switch]$NoOpen)
# git writes ordinary news to its error stream: every git call's exit code is checked instead (Invoke-Git, Fail)
$ErrorActionPreference = "Continue"
$Repo = (Resolve-Path "$PSScriptRoot\..").Path
$Next = Join-Path $Repo "next"
$Branch = "stable"

function Say($text, $color = "White") { Write-Host "  $text" -ForegroundColor $color }
function Fail($text) { Write-Host ""; Write-Host "  The update stopped: $text" -ForegroundColor Red; Write-Host "  Nothing was changed after that point; run it again once that is fixed." -ForegroundColor Red; exit 1 }
function Invoke-Git { $out = & git.exe -C $Repo @args 2>&1; if ($LASTEXITCODE) { Fail "git $($args -join ' '): $($out | Select-Object -Last 3 | Out-String)" }; $out }

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail "git is not installed." }
$version = { param($ref) (& git.exe -C $Repo describe --tags --abbrev=0 --match "v*" $ref 2>$null) }

Write-Host "Updating the Explainer in $Repo" -ForegroundColor White
Invoke-Git fetch -q --tags origin | Out-Null
if (-not (& git.exe -C $Repo rev-parse --verify -q "origin/$Branch")) { Fail "no release is published yet (origin/$Branch is missing)." }
$have = (& git.exe -C $Repo rev-parse HEAD)
$latest = (& git.exe -C $Repo rev-parse "origin/$Branch")
$now = & $version HEAD; $next = & $version "origin/$Branch"
Say "this copy: $(if ($now) { $now } else { 'no release' }) ($($have.Substring(0,7)), branch $((& git.exe -C $Repo branch --show-current)))"
Say "latest release: $next ($($latest.Substring(0,7)))"
if ($have -eq $latest) { Say "Already up to date." "Green"; exit 0 }
if ($Check) { Say "A newer release is out: run .\next\update.ps1 to update." "Yellow"; exit 0 }

# your own edits to the app's code would be lost or mixed in: refused (your courses are not in git, they are never in the way)
$changed = @(& git.exe -C $Repo status --porcelain --untracked-files=no | Where-Object { $_ -notmatch 'docs/FIX-PLAN\.md$' })
if ($changed.Count) { Fail "this copy has changes of its own to the app's files:`n$($changed -join "`n")`n  Keep them elsewhere (or undo them with: git -C `"$Repo`" checkout -- .), then run the update again." }

# what changes, to install only that
$diff = @(& git.exe -C $Repo diff --name-only $have $latest)
Say "$($diff.Count) files change."

Write-Host ""; Write-Host "> Closing the app" -ForegroundColor Cyan
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Next "start.ps1") -Stop | Out-Null

Write-Host "> Moving to $next" -ForegroundColor Cyan
if ((& git.exe -C $Repo branch --show-current) -ne $Branch) {
  if (& git.exe -C $Repo rev-parse --verify -q $Branch) { Invoke-Git switch -q $Branch | Out-Null } else { Invoke-Git switch -q -c $Branch --track "origin/$Branch" | Out-Null }
}
Invoke-Git merge -q --ff-only "origin/$Branch" | Out-Null

Write-Host "> Installing what the release changed" -ForegroundColor Cyan
# the installer redoes only the parts whose versions changed (libraries from their lock, the renderer from its pin), then
# builds the app
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Next "install.ps1") -NoShortcut
if ($LASTEXITCODE) { Fail "the install step did not finish (its own message is above)." }

$notes = Join-Path $Repo "CHANGELOG.md"
if (Test-Path $notes) {
  Write-Host ""; Write-Host "What is new in $next :" -ForegroundColor White
  $lines = Get-Content $notes -Encoding utf8; $start = [Array]::FindIndex($lines, [Predicate[string]] { param($l) $l -match "^## " })
  if ($start -ge 0) { foreach ($l in $lines[($start + 1)..($lines.Count - 1)]) { if ($l -match "^## ") { break }; if ($l.Trim()) { Write-Host "  $l" } } }
}
Write-Host ""; Say "Updated to $next." "Green"
if (-not $NoOpen) { Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = "conhost.exe --headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $Next 'start.ps1')`"" } | Out-Null; Say "The app is opening." }
