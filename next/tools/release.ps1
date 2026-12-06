# Makes a release: what teammates get when they update (next\update.ps1 follows the "stable" branch). Day-to-day work
# goes to "main"; only a version that passes every check below becomes a release.
#   .\next\tools\release.ps1            checks main, writes its notes into CHANGELOG.md, tags it, moves stable to it, pushes
#   .\next\tools\release.ps1 -DryRun    only the checks and the notes it would write; nothing is committed or pushed
# The checks: the code is on main, clean and pushed; the installer finds every part; the app's types; its tests; it builds.
param([switch]$DryRun)
# git writes ordinary news to its error stream: every git call's exit code is checked instead (Invoke-Git, Fail)
$ErrorActionPreference = "Continue"
$Repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$Next = Join-Path $Repo "next"
$Bun = Join-Path $Repo ".rt\bun\bun.exe"

function Step($text) { Write-Host ""; Write-Host "> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host ""; Write-Host "  No release: $text" -ForegroundColor Red; exit 1 }
function Invoke-Git { $out = & git.exe -C $Repo @args 2>&1; if ($LASTEXITCODE) { Fail "git $($args -join ' '): $($out | Select-Object -Last 3 | Out-String)" }; $out }

Step "The code"
if ((& git.exe -C $Repo branch --show-current) -ne "main") { Fail "a release is made from main (this copy is on $((& git.exe -C $Repo branch --show-current)))." }
Invoke-Git fetch -q --tags origin | Out-Null
$dirty = @(& git.exe -C $Repo status --porcelain | Where-Object { $_ -notmatch 'docs/FIX-PLAN\.md$' })
if ($dirty.Count) { Fail "main has changes not committed:`n$($dirty -join "`n")" }
if ((& git.exe -C $Repo rev-parse HEAD) -ne (& git.exe -C $Repo rev-parse origin/main)) { Fail "main is not the same as on GitHub: push it (or pull) first." }
$head = (& git.exe -C $Repo rev-parse --short HEAD)
$last = (& git.exe -C $Repo describe --tags --abbrev=0 --match "v*" 2>$null)
$range = if ($last) { "$last..HEAD" } else { "HEAD~30..HEAD" }
$commits = @(& git.exe -C $Repo log --no-merges --format="%s" $range | Where-Object { $_ -notmatch '^Release v' })
if (-not $commits.Count) { Fail "nothing new since $last." }
Write-Host "  main at $head; $($commits.Count) changes since $(if ($last) { $last } else { 'the start' })"

Step "Every part installed"
$check = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Next "install.ps1") -Check
$missing = @($check | Where-Object { $_ -match '\[  \]' })
if ($missing.Count) { Fail "the installer finds parts missing or out of date on this machine:`n$($missing -join "`n")`n  Run .\next\install.ps1 first." }
Write-Host "  all parts in place"

Step "The app's types"
$ErrorActionPreference = "Continue"
& (Join-Path $Next "node_modules\.bin\tsc.cmd") -p (Join-Path $Next "app\tsconfig.json") --noEmit
if ($LASTEXITCODE) { Fail "the types do not check (above)." }
Write-Host "  types check"

Step "The app's tests"
Push-Location $Next
& $Bun test ./test/app.test.ts --timeout 30000 2>&1 | Select-Object -Last 4 | ForEach-Object { Write-Host "  $_" }
$tests = $LASTEXITCODE
Pop-Location
if ($tests) { Fail "a test fails (above)." }

Step "It builds"
& $Bun (Join-Path $Next "tools\build-app.ts") 2>&1 | Select-Object -Last 1 | ForEach-Object { Write-Host "  $_" }
if ($LASTEXITCODE) { Fail "the build fails (above)." }

# the version: the date, and a letter for a second release the same day
$base = "v" + (Get-Date -Format "yyyy.MM.dd")
$version = $base
$n = 1
while (& git.exe -C $Repo tag --list $version) { $n++; $version = "$base.$n" }

Step "Release notes ($version)"
# the first release says what it is (the history before it was work in progress, not changes a teammate had)
$lines = if ($last) { $commits | ForEach-Object { "- $_" } } else { @("- The first release: the app as it stands today. Teammates follow these releases from now on (Settings > Update, or next\update.ps1).") }
$entry = @("## $version ($(Get-Date -Format 'd MMM yyyy'))", "") + $lines + @("")
$entry | ForEach-Object { Write-Host "  $_" }
if ($DryRun) { Write-Host ""; Write-Host "  Dry run: nothing written, tagged or pushed." -ForegroundColor Yellow; exit 0 }

$notes = Join-Path $Repo "CHANGELOG.md"
$old = if (Test-Path $notes) { @(Get-Content $notes -Encoding utf8 | Select-Object -Skip 2) } else { @() }
$head2 = @("# Releases", "")
[IO.File]::WriteAllText($notes, (($head2 + $entry + $old) -join "`n").TrimEnd() + "`n", (New-Object System.Text.UTF8Encoding $false))

Step "Tagging and publishing"
Invoke-Git add CHANGELOG.md | Out-Null
Invoke-Git commit -q -m "Release $version" -m "Release notes in CHANGELOG.md." | Out-Null
Invoke-Git tag -a $version -m "Release $version" | Out-Null
Invoke-Git push -q origin HEAD:main | Out-Null
Invoke-Git push -q origin "$version" | Out-Null
# stable only moves forward (never forced): a release is always main's own history
Invoke-Git push -q origin "HEAD:refs/heads/stable" | Out-Null
Write-Host ""; Write-Host "  Released $version. Teammates get it with: .\next\update.ps1 (or Settings > Update)." -ForegroundColor Green
