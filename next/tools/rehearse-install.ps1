# Proves this clone can be installed and used on this Windows machine, and writes a report to send to the app's owner
# when something fails (SETUP.md). It changes nothing outside the repository's own .rt\ folder.
#   powershell -ExecutionPolicy Bypass -File next\tools\rehearse-install.ps1
# Steps: this machine and this clone -> the install -> the app opened -> the app proved (pages, reading, a render, the
# voice) -> the report: .rt\logs\rehearsal.txt
$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$logs = Join-Path $repo ".rt\logs"
New-Item -ItemType Directory -Force $logs | Out-Null
$report = Join-Path $logs "rehearsal.txt"
$failed = @()
# (one encoding for the whole report: Tee-Object appends UTF-16 to a UTF-8 file in Windows PowerShell)
function Say([string]$line) { Add-Content -Path $report -Value $line -Encoding utf8; Write-Host $line }
function Step([string]$name, [scriptblock]$run) {
  Say ""
  Say "== $name"
  $started = Get-Date
  $global:LASTEXITCODE = 0 # a step fails by its own last program, never by one before it
  try {
    $out = & $run 2>&1 | Out-String
    $ok = $LASTEXITCODE -eq 0 -or $null -eq $LASTEXITCODE
  } catch {
    $out = $_.Exception.Message
    $ok = $false
  }
  $lines = $out.TrimEnd() -split "`r?`n"
  # the end of what it said is what explains a failure
  Say (($lines | Select-Object -Last 40) -join "`n")
  $took = [int]((Get-Date) - $started).TotalSeconds
  if ($ok) { Say "-- ok ($took s)" } else { Say "-- FAILED ($took s)"; $script:failed += $name }
  return $ok
}

"Explainer: install rehearsal, $(Get-Date -Format 'yyyy-MM-dd HH:mm')" | Set-Content -Path $report -Encoding utf8
Step "This machine" {
  $os = Get-CimInstance Win32_OperatingSystem
  $disk = Get-PSDrive -Name $repo.Substring(0, 1)
  "Windows: $($os.Caption) $($os.Version), $($os.OSArchitecture)"
  "Memory: $([math]::Round($os.TotalVisibleMemorySize / 1MB, 1)) GB in all, $([math]::Round($os.FreePhysicalMemory / 1MB, 1)) GB free"
  "Disk $($disk.Name): $([math]::Round($disk.Free / 1GB, 1)) GB free (the install needs about 12)"
  "Folder: $repo ($($repo.Length) characters; long paths break Windows programs: keep it under about 100)"
  $global:LASTEXITCODE = 0
} | Out-Null
Step "This clone" {
  Push-Location $repo
  git log -1 --format="%h %ad %s" --date=short
  "Changed files here: $((git status --short | Measure-Object).Count)"
  git remote -v | Select-Object -First 2
  Pop-Location
  $global:LASTEXITCODE = 0 # facts only: nothing here can fail the rehearsal
} | Out-Null
$installed = Step "Install (next\install.ps1; quick when already done)" {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repo "next\install.ps1") -NoShortcut
}
if ($installed) {
  $opened = Step "Open the app (next\start.ps1)" {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repo "next\start.ps1")
    try { (Invoke-WebRequest "http://127.0.0.1:20130/api/chapters" -UseBasicParsing -TimeoutSec 20).StatusCode } catch { "the app does not answer: $($_.Exception.Message)"; $global:LASTEXITCODE = 1 }
  }
  if ($opened) {
    Step "Prove it (next\tools\check-app.mjs: pages, reading, a render, the voice)" {
      & (Join-Path $repo ".rt\node\node.exe") (Join-Path $repo "next\tools\check-app.mjs")
    } | Out-Null
    Step "The sample course's files are there to be shown" {
      $chapters = (Invoke-WebRequest "http://127.0.0.1:20130/api/chapters" -UseBasicParsing).Content | ConvertFrom-Json
      "$($chapters.Count) chapters listed"
      foreach ($c in ($chapters | Where-Object { $_.courseId -eq "test-demo" })) {
        $d = (Invoke-WebRequest "http://127.0.0.1:20130/api/chapter?id=$([uri]::EscapeDataString($c.id))" -UseBasicParsing).Content | ConvertFrom-Json
        foreach ($f in $d.settings.inputs) {
          $r = Invoke-WebRequest "http://127.0.0.1:20130/file?id=$([uri]::EscapeDataString($c.id))&path=$([uri]::EscapeDataString($f))" -UseBasicParsing
          "$($c.name): $f -> $($r.StatusCode), $($r.RawContentLength) bytes; text read: $(($d.source.content | Measure-Object -Word).Words) words"
        }
      }
      foreach ($page in "app.js", "styles.css", "katex/katex.min.css") { "page file $page -> $((Invoke-WebRequest "http://127.0.0.1:20130/$page" -UseBasicParsing).StatusCode)" }
      $global:LASTEXITCODE = 0
    } | Out-Null
  }
}
Step "The app's log, its last lines" {
  $log = Join-Path $logs "explainer.log"
  if (Test-Path $log) { Get-Content $log -Tail 30 } else { "no log yet" }
  $global:LASTEXITCODE = 0
} | Out-Null

Say ""
if ($failed.Count) {
  Say "RESULT: $($failed.Count) step(s) failed: $($failed -join '; ')"
  Say "Send this file to the app's owner: $report"
  exit 1
}
Say "RESULT: everything passed. The app is open: make a chapter (SETUP.md, step 6)."
Say "If a deck or document still does not show on the Files page: open http://127.0.0.1:20130 in a browser, press F12,"
Say "copy the red lines of the Console, and send them with this file: $report"
exit 0
