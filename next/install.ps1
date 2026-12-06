# Installs the Explainer app on this Windows machine, from a fresh clone or over an existing install.
#   .\next\install.ps1            everything the app needs, then a desktop shortcut
#   .\next\install.ps1 -Check     only says what is installed and what is missing; changes nothing
#
# Everything goes into the project's own .rt\ (and its caches into .rt\cache\): nothing is installed on the system,
# nothing is written to your user folder but the shortcut. Delete .rt\ and the app is gone. Each step is skipped when
# its part is already there, so running it again is quick and safe. Versions are pinned and every download is checked
# against its published checksum.
param([switch]$Check, [switch]$NoShortcut)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue" # Invoke-WebRequest is many times slower with its progress bar

$Repo = (Resolve-Path "$PSScriptRoot\..").Path
$Rt = Join-Path $Repo ".rt"
$Next = Join-Path $Repo "next"

# ---- the pinned parts ---------------------------------------------------------------------------------------------
$Node = "24.22.3"
$Bun = "1.4.4"
$Electron = "39.8.10"
$Ffmpeg = "6.1.1"
$HyperFrames = "9acf26868015f359212cb3916db69ac3f9c7aa14"
$HyperFramesTree = "42e290992dc4bda33a713740d8adf4754ce51b3c"
$FfmpegSha = "04E1307997530F9CF2FE35CBA2CA7E8875CA91DA02F89D6C7243DF819C94AD00" # ffmpeg.exe of the essentials build (gyan.dev publishes no checksum)

# ---- how it reports -----------------------------------------------------------------------------------------------
function Say($text) { Write-Host "  $text" }
function Step($text) { Write-Host ""; Write-Host "> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host ""; Write-Host "  The install stopped: $text" -ForegroundColor Red; exit 1 }

# ---- what is there ------------------------------------------------------------------------------------------------
# libraries count as installed only for the lock they were installed from (30 Nov: an update with new libraries would
# have kept the old ones, the folder being there): the lock's hash is written beside them after each install
function Lock-Hash($lock) { (Get-FileHash $lock -Algorithm SHA256).Hash }
function Test-Lock($lock, $modules) { (Test-Path "$modules\.package-lock.json") -and ((Get-Content "$modules\.installed-from" -ErrorAction SilentlyContinue) -eq (Lock-Hash $lock)) }
function Get-Parts {
  [ordered]@{
    "Node $Node"            = (Test-Path "$Rt\node\node.exe") -and ((& "$Rt\node\node.exe" --version) -eq "v$Node")
    "Bun $Bun"              = (Test-Path "$Rt\bun\bun.exe") -and ((& "$Rt\bun\bun.exe" --version) -eq $Bun)
    "Electron $Electron"    = (Test-Path "$Rt\electron\electron.exe") -and ((Get-Content "$Rt\electron\version" -ErrorAction SilentlyContinue) -eq $Electron)
    "ffmpeg $Ffmpeg"        = (Test-Path "$Rt\bin\ffmpeg.exe")
    "The app's libraries"   = (Test-Lock "$Next\package-lock.json" "$Next\node_modules")
    "The voice's libraries" = (Test-Lock "$Next\voice\package-lock.json" "$Next\voice\node_modules")
    "HyperFrames"           = (Test-Path "$Next\vendor\hyperframes\packages\cli\dist") -and (Test-Path "$Rt\bin\hyperframes.cmd") -and ((Get-Content "$Next\vendor\hyperframes\.pinned" -ErrorAction SilentlyContinue) -eq $HyperFrames)
    "Chrome for rendering"  = [bool](Get-ChildItem "$Rt\cache\hyperframes\chrome\chrome-headless-shell", "$Rt\cache\puppeteer\chrome-headless-shell" -ErrorAction SilentlyContinue)
    "The app, built"        = (Test-Path "$Next\build\app\server.js")
  }
}

function Show-Parts($parts) {
  foreach ($k in $parts.Keys) {
    $mark = if ($parts[$k]) { "[ok]" } else { "[  ]" }
    Write-Host ("  {0} {1}" -f $mark, $k) -ForegroundColor $(if ($parts[$k]) { "Green" } else { "Yellow" })
  }
}

# an install from before the pin was written down: a renderer already at the pinned version is taken as it is
$hfDir = Join-Path $Next "vendor\hyperframes"
if ((Test-Path "$hfDir\.git") -and -not (Test-Path "$hfDir\.pinned") -and (Get-Command git -ErrorAction SilentlyContinue)) {
  if ((& git -C $hfDir rev-parse "HEAD^{tree}" 2>$null) -eq $HyperFramesTree) { Set-Content "$hfDir\.pinned" $HyperFrames -Encoding ascii }
}

if ($Check) {
  Write-Host "The Explainer, on this machine ($Repo):"
  Show-Parts (Get-Parts)
  exit 0
}

# ---- before anything: can this machine take it? ------------------------------------------------------------------
Write-Host "Installing the Explainer into $Repo" -ForegroundColor White
Step "Checking this machine"
if (-not [Environment]::Is64BitOperatingSystem) { Fail "the app needs 64-bit Windows." }
$drive = (Get-Item $Repo).PSDrive
$freeGb = [math]::Round($drive.Free / 1GB, 1)
if ($freeGb -lt 12) { Fail "drive $($drive.Name): has $freeGb GB free; the install needs about 12 GB (the libraries, the renderer, Chrome, the voice models). Free some space and run it again." }
$ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
Say "Windows 64-bit, $freeGb GB free on $($drive.Name):, $ramGb GB of memory."
if ($ramGb -lt 8) { Write-Host "  Under 8 GB of memory: the app runs, but the voice and the renders will be slow." -ForegroundColor Yellow }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail "git is needed (for the renderer, HyperFrames). Install Git for Windows, then run this again." }

# the project's own environment from here on (its caches and temporary files inside .rt\)
. (Join-Path $Next "tools\env.ps1")
New-Item -ItemType Directory -Force "$Rt\downloads", "$Rt\bin", "$Rt\logs" | Out-Null

# ---- downloads, checked -------------------------------------------------------------------------------------------
function Get-Checked($url, $sumsUrl, $name) {
  $file = Join-Path "$Rt\downloads" $name
  Say "downloading $name"
  Invoke-WebRequest $url -OutFile $file -UseBasicParsing
  if ($sumsUrl) {
    $sums = (Invoke-WebRequest $sumsUrl -UseBasicParsing).Content
    $text = if ($sums -is [byte[]]) { [Text.Encoding]::UTF8.GetString($sums) } else { [string]$sums }
    $want = ($text -split "`n" | Where-Object { $_ -match "[\s\*]$([regex]::Escape($name))\s*$" } | Select-Object -First 1) -replace "\s.*$", ""
    if (-not $want) { Fail "no published checksum for $name." }
    $have = (Get-FileHash $file -Algorithm SHA256).Hash
    if ($have -ne $want.ToUpper()) { Remove-Item $file -Force; Fail "$name does not match its published checksum (a broken or altered download). Run the install again." }
    Say "checksum matches"
  }
  return $file
}

function Expand-Into($zip, $target, $inner) {
  $unpack = Join-Path "$Rt\downloads" "unpack"
  Remove-Item -Recurse -Force $unpack -ErrorAction SilentlyContinue
  Expand-Archive $zip $unpack -Force
  Remove-Item -Recurse -Force $target -ErrorAction SilentlyContinue
  $from = if ($inner) { Join-Path $unpack $inner } else { $unpack }
  Move-Item $from $target
  Remove-Item -Recurse -Force $unpack, $zip -ErrorAction SilentlyContinue
}

# every program the project runs comes from these steps; a failed one stops the install with what to do
function Invoke-Native($what) {
  if ($LASTEXITCODE) { Fail "$what failed (exit $LASTEXITCODE). Its messages are above." }
}

$parts = Get-Parts

Step "Node $Node"
if ($parts["Node $Node"]) { Say "already installed" } else {
  $zip = Get-Checked "https://nodejs.org/dist/v$Node/node-v$Node-win-x64.zip" "https://nodejs.org/dist/v$Node/SHASUMS256.txt" "node-v$Node-win-x64.zip"
  Expand-Into $zip "$Rt\node" "node-v$Node-win-x64"
  Say "installed"
}

Step "Bun $Bun"
if ($parts["Bun $Bun"]) { Say "already installed" } else {
  $zip = Get-Checked "https://github.com/oven-sh/bun/releases/download/bun-v$Bun/bun-windows-x64.zip" "https://github.com/oven-sh/bun/releases/download/bun-v$Bun/SHASUMS256.txt" "bun-windows-x64.zip"
  Expand-Into $zip "$Rt\bun" "bun-windows-x64"
  Say "installed"
}

Step "Electron $Electron (the app's window, and the voice)"
if ($parts["Electron $Electron"]) { Say "already installed" } else {
  $zip = Get-Checked "https://github.com/electron/electron/releases/download/v$Electron/electron-v$Electron-win32-x64.zip" "https://github.com/electron/electron/releases/download/v$Electron/SHASUMS256.txt" "electron-v$Electron-win32-x64.zip"
  Expand-Into $zip "$Rt\electron" $null
  Say "installed"
}

Step "ffmpeg $Ffmpeg (audio and video)"
if ($parts["ffmpeg $Ffmpeg"]) { Say "already installed" } else {
  $zip = Get-Checked "https://github.com/GyanD/codexffmpeg/releases/download/$Ffmpeg/ffmpeg-$Ffmpeg-essentials_build.zip" $null "ffmpeg-$Ffmpeg-essentials_build.zip"
  $unpack = Join-Path "$Rt\downloads" "ffmpeg"
  Expand-Archive $zip $unpack -Force
  $exe = Get-ChildItem $unpack -Recurse -Filter ffmpeg.exe | Select-Object -First 1
  if ((Get-FileHash $exe.FullName -Algorithm SHA256).Hash -ne $FfmpegSha) { Remove-Item -Recurse -Force $unpack, $zip; Fail "ffmpeg.exe does not match its pinned checksum. Run the install again." }
  Copy-Item $exe.FullName "$Rt\bin\ffmpeg.exe" -Force
  Remove-Item -Recurse -Force $unpack, $zip
  Say "installed (checksum matches)"
}

$npm = Join-Path $Rt "node\npm.cmd"
# Windows PowerShell would stop on the progress npm and Bun write to stderr: their exit codes are what count
$ErrorActionPreference = "Continue"

Step "The app's libraries (next\node_modules)"
if ($parts["The app's libraries"]) { Say "already installed" } else {
  Push-Location $Next
  # exactly the locked versions; no install scripts (none is needed, and npm runs them past the path length Windows allows)
  & $npm ci --ignore-scripts --no-audit --no-fund; Invoke-Native "installing the app's libraries"
  Set-Content "$Next\node_modules\.installed-from" (Lock-Hash "$Next\package-lock.json") -Encoding ascii
  Pop-Location
}

Step "The voice's libraries (next\voice\node_modules)"
if ($parts["The voice's libraries"]) { Say "already installed" } else {
  Push-Location (Join-Path $Next "voice")
  & $npm ci --ignore-scripts --no-audit --no-fund; Invoke-Native "installing the voice's libraries"
  Set-Content "$Next\voice\node_modules\.installed-from" (Lock-Hash "$Next\voice\package-lock.json") -Encoding ascii
  Pop-Location
}

Step "HyperFrames (the renderer)"
if ($parts["HyperFrames"]) { Say "already installed" } else {
  # a renderer of another version (an update moved the pin) is fetched again, at the version pinned here
  $hfDir = Join-Path $Next "vendor\hyperframes"
  if ((Test-Path "$hfDir\package.json") -and ((Get-Content "$hfDir\.pinned" -ErrorAction SilentlyContinue) -ne $HyperFrames) -and (Test-Path "$hfDir\.git")) {
    $env:GIT_LFS_SKIP_SMUDGE = "1"
    & git -C $hfDir fetch -q --depth 1 https://github.com/heygen-com/hyperframes.git $HyperFrames; Invoke-Native "fetching HyperFrames"
    if ((& git -C $hfDir rev-parse "FETCH_HEAD^{tree}") -ne $HyperFramesTree) { Fail "HyperFrames is not the version expected." }
    & git -C $hfDir checkout -q -f FETCH_HEAD; Invoke-Native "unpacking HyperFrames"
  }
  if (-not (Test-Path "$Next\vendor\hyperframes\package.json")) {
    # from its public home, exactly the version our copy is (checked: the same files); its large test media are left out
    $hf = Join-Path $Next "vendor\hyperframes"
    New-Item -ItemType Directory -Force $hf | Out-Null
    $env:GIT_LFS_SKIP_SMUDGE = "1"
    & git -C $hf init -q; Invoke-Native "fetching HyperFrames"
    & git -C $hf config core.longpaths true
    & git -C $hf fetch -q --depth 1 https://github.com/heygen-com/hyperframes.git $HyperFrames; Invoke-Native "fetching HyperFrames"
    if ((& git -C $hf rev-parse "FETCH_HEAD^{tree}") -ne $HyperFramesTree) { Fail "HyperFrames is not the version expected." }
    & git -C $hf checkout -q FETCH_HEAD; Invoke-Native "unpacking HyperFrames"
  }
  & (Join-Path $Next "tools\hyperframes.ps1") install; Invoke-Native "installing HyperFrames' libraries"
  & (Join-Path $Next "tools\hyperframes.ps1") build; Invoke-Native "building HyperFrames"
  Set-Content "$Next\vendor\hyperframes\.pinned" $HyperFrames -Encoding ascii
}

Step "Chrome for rendering"
if ($parts["Chrome for rendering"]) { Say "already installed" } else {
  & "$Rt\node\node.exe" (Join-Path $Next "vendor\hyperframes\packages\cli\bin\hyperframes.mjs") browser ensure; Invoke-Native "getting Chrome for rendering"
}

Step "Building the app"
& (Join-Path $Next "tools\app.ps1") build; Invoke-Native "building the app"
$ErrorActionPreference = "Stop"

# ---- a shortcut on the desktop and in the Start menu ---------------------------------------------------------------
if (-not $NoShortcut) {
  Step "Shortcuts"
  $shell = New-Object -ComObject WScript.Shell
  $start = Join-Path $Next "start.ps1"
  foreach ($dir in @([Environment]::GetFolderPath("Desktop"), [Environment]::GetFolderPath("Programs"))) {
    $link = $shell.CreateShortcut((Join-Path $dir "Explainer.lnk"))
    # through a console with no window: no black box flashes when the app opens
    $link.TargetPath = Join-Path $env:SystemRoot "System32\conhost.exe"
    $link.Arguments = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$start`""
    $link.WorkingDirectory = $Repo
    $link.IconLocation = "$Rt\electron\electron.exe,0"
    $link.Description = "Explainer: teaching videos from a course's files"
    $link.Save()
  }
  Say "Explainer on the desktop and in the Start menu"
}

Write-Host ""
Write-Host "The Explainer is installed:" -ForegroundColor Green
Show-Parts (Get-Parts)
Write-Host ""
Write-Host "Open it from the Explainer shortcut, or: .\next\start.ps1" -ForegroundColor White
Write-Host "The local voice's model downloads the first time it speaks (into .rt\cache)."
