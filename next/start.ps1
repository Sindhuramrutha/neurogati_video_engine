# Opens the Explainer (what the Explainer shortcut runs).
#   .\next\start.ps1              opens the app (a second start brings the open window to the front)
#   .\next\start.ps1 -Restart     closes the app, with everything it was doing, and opens it again
#   .\next\start.ps1 -Stop        closes the app, with its renders, voices and terminals
# The app is rebuilt first when its code changed since the last build (a few seconds). Its log: .rt\logs\explainer.log.
# Any problem is shown in a message box too: the shortcut runs this with no window.
param([switch]$Stop, [switch]$Restart)
$ErrorActionPreference = "Stop"
$Repo = (Resolve-Path "$PSScriptRoot\..").Path
$Rt = Join-Path $Repo ".rt"
$Next = Join-Path $Repo "next"
$Port = 20130
$Log = Join-Path $Rt "logs\explainer.log"

function Tell($text, [switch]$Bad) {
  Write-Host $text -ForegroundColor $(if ($Bad) { "Red" } else { "White" })
  if ($Bad) {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($text, "Explainer", "OK", "Error")
    exit 1
  }
}

# the app's own processes: its window (Electron on next\app\main.cjs) and whatever holds its port
function Get-App {
  $main = (Join-Path $Next "app\main.cjs").ToLower()
  $own = @(Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains($main) } | ForEach-Object { [int]$_.ProcessId })
  $port = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.OwningProcess })
  [pscustomobject]@{ Own = $own; Port = $port }
}

function Stop-App {
  $a = Get-App
  $all = @($a.Own + $a.Port | Sort-Object -Unique)
  if (-not $all.Count) { Write-Host "The app is not running."; return }
  # asked first, so what it is making is not taken for a failure (it goes on at the next start); then, what is left, as a
  # tree: its renders, voices and terminals end with it
  try { Invoke-WebRequest "http://127.0.0.1:$Port/api/close" -Method Post -Body "{}" -ContentType "application/json" -UseBasicParsing -TimeoutSec 5 | Out-Null; Start-Sleep -Milliseconds 1500 } catch { }
  foreach ($id in $all) { if (-not (Get-Process -Id $id -ErrorAction SilentlyContinue)) { continue }; try { & taskkill.exe /PID $id /T /F 2>$null | Out-Null } catch { } }
  for ($i = 0; $i -lt 20 -and (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
  Write-Host "The app is closed."
}

if ($Stop) { Stop-App; exit 0 }
if ($Restart) { Stop-App }

# ---- installed? ---------------------------------------------------------------------------------------------------
$electron = Join-Path $Rt "electron\electron.exe"
foreach ($need in @($electron, (Join-Path $Rt "node\node.exe"), (Join-Path $Next "node_modules\.package-lock.json"))) {
  if (-not (Test-Path $need)) { Tell "The Explainer is not installed yet (missing: $need).`n`nRun this once in PowerShell, in $Repo :`n  .\next\install.ps1" -Bad }
}

# ---- the port: free, or ours ---------------------------------------------------------------------------------------
$a = Get-App
$strangers = @($a.Port | Where-Object { $a.Own -notcontains $_ })
if ($strangers.Count) {
  $who = (Get-Process -Id $strangers[0] -ErrorAction SilentlyContinue).ProcessName
  Tell "Port $Port is taken by another program ($who, process $($strangers[0])): perhaps the app's browser version (app.ps1 web). Close it, then open the Explainer again." -Bad
}

# ---- rebuilt when its code changed --------------------------------------------------------------------------------
. (Join-Path $Next "tools\env.ps1")
$built = Join-Path $Next "build\app\server.js"
$sources = @("app\src", "engine\src", "skills") | ForEach-Object { Join-Path $Next $_ }
$newest = (Get-ChildItem $sources -Recurse -File | Measure-Object LastWriteTime -Maximum).Maximum
if (-not (Test-Path $built) -or (Get-Item $built).LastWriteTime -lt $newest) {
  Write-Host "Building the app (its code changed)..."
  $ErrorActionPreference = "Continue" # Bun reports progress on stderr
  & (Join-Path $Next "tools\app.ps1") build *> (Join-Path $Rt "logs\build.log")
  if ($LASTEXITCODE) { Tell "Building the app failed. The details are in $Rt\logs\build.log" -Bad }
  $ErrorActionPreference = "Stop"
}

# ---- open it ------------------------------------------------------------------------------------------------------
if ($a.Own.Count) {
  # already open: a second start brings its window to the front (the app keeps one window)
  Start-Process $electron -ArgumentList "`"$(Join-Path $Next 'app\main.cjs')`"" -WorkingDirectory $Repo
  Write-Host "The app is already open: its window is brought to the front."
  exit 0
}
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$p = Start-Process $electron -ArgumentList "`"$(Join-Path $Next 'app\main.cjs')`"" -WorkingDirectory $Repo -PassThru
# ready when it answers on its port; if it ends first, say why
for ($i = 0; $i -lt 120; $i++) {
  if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { Write-Host "The Explainer is open."; exit 0 }
  if ($p.HasExited) {
    $last = if (Test-Path $Log) { (Get-Content $Log -Tail 12) -join "`n" } else { "(no log)" }
    Tell "The Explainer closed as it started.`n`nThe end of its log ($Log):`n$last" -Bad
  }
  Start-Sleep -Milliseconds 500
}
Tell "The Explainer did not answer within a minute. Its log: $Log" -Bad
