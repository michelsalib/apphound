# Install apphound on Windows, into %LOCALAPPDATA%\Programs\apphound:
#   irm https://github.com/michelsalib/apphound/releases/latest/download/install.ps1 | iex
#
# APPHOUND_INSTALL_DIR  where to put apphound (default %LOCALAPPDATA%\Programs\apphound)
# APPHOUND_VERSION      a version such as 0.1.0 (default: the latest release)
# APPHOUND_BASE_URL     where apphound.js and SHA256SUMS are downloaded from: https://, or file: (mirrors, tests)
# APPHOUND_BINARY=1     install the standalone apphound.exe even when Node or Bun is there
#
# apphound is one small JavaScript file that runs on Node >= 20 or Bun. Without either, install.ps1
# installs the standalone apphound.exe instead, which needs nothing.
# Like install.sh, it never edits your Path: it prints what to run.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# Plain .NET for downloads and hashes: started from PowerShell 7, Windows PowerShell can
# inherit a PSModulePath that hides its own Get-FileHash and Invoke-WebRequest.
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

# throw, never exit: run through `irm | iex`, exit would close the user's PowerShell window
function Fail($message) {
  throw "apphound install: $message"
}

$repo = 'michelsalib/apphound'
$dir = if ($env:APPHOUND_INSTALL_DIR) { $env:APPHOUND_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\apphound' }
$version = if ($env:APPHOUND_VERSION) { $env:APPHOUND_VERSION -replace '^v', '' } else { 'latest' }
if ($version -ne 'latest' -and $version -notmatch '^\d+\.\d+\.\d+$') { Fail "APPHOUND_VERSION must look like 0.1.0, not $version" }
$base = if ($env:APPHOUND_BASE_URL) { $env:APPHOUND_BASE_URL }
  elseif ($version -eq 'latest') { "https://github.com/$repo/releases/latest/download" }
  else { "https://github.com/$repo/releases/download/v$version" }
# https only (file: for local mirrors and tests)
if ($base -notlike 'https://*' -and $base -notlike 'file:*') { Fail "APPHOUND_BASE_URL must start with https://, not $base" }

# the runtime: Node >= 20 first, then Bun, else the binary
$runtime = $null
if ($env:APPHOUND_BINARY) { $runtime = 'binary' }
if (-not $runtime -and (Get-Command node -ErrorAction SilentlyContinue) -and ((& node --version) -match '^v(\d+)\.') -and [int]$Matches[1] -ge 20) {
  $runtime = 'node'
}
if (-not $runtime -and (Get-Command bun -ErrorAction SilentlyContinue)) { $runtime = 'bun' }
if (-not $runtime) { $runtime = 'binary' }
# x64 only: Windows on Arm runs it emulated
$file = if ($runtime -eq 'binary') { 'apphound-windows-x64.exe' } else { 'apphound.js' }

function Download($url, $file) {
  if ($url -like 'file:*') { Copy-Item -LiteralPath ([Uri]$url).LocalPath -Destination $file }
  else { (New-Object Net.WebClient).DownloadFile($url, $file) }
}

function Sha256($file) {
  $sha = [Security.Cryptography.SHA256]::Create()
  $stream = [IO.File]::OpenRead($file)
  try { -join ($sha.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) } finally { $stream.Dispose() }
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("apphound-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  try { Download "$base/$file" "$tmp\$file" } catch { Fail "could not download $base/$file" }
  try { Download "$base/SHA256SUMS" "$tmp\SHA256SUMS" } catch { Fail "could not download $base/SHA256SUMS" }
  $expected = $null
  foreach ($line in [IO.File]::ReadAllLines("$tmp\SHA256SUMS")) {
    $sum, $name = $line -split '\s+', 2
    if (-not $expected -and ($name -eq $file -or $name -eq "*$file")) { $expected = $sum }
  }
  if (-not $expected) { Fail "SHA256SUMS has no entry for $file" }
  if ((Sha256 "$tmp\$file") -ne $expected) { Fail "checksum mismatch for $file; nothing was installed" }

  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  # copy next to the target, then rename: a running apphound is never left half-written
  $name = if ($runtime -eq 'binary') { 'apphound.exe' } else { 'apphound.mjs' }
  $new = Join-Path $dir ".$name.new"
  $target = Join-Path $dir $name
  [IO.File]::Copy((Join-Path $tmp $file), $new, $true)
  if ($runtime -eq 'binary' -and [IO.File]::Exists($target)) {
    # a running program can't be replaced, but it can be renamed
    Remove-Item -Force "$target.old" -ErrorAction SilentlyContinue
    [IO.File]::Move($target, "$target.old")
  }
  if ([IO.File]::Exists($target)) { [IO.File]::Replace($new, $target, [NullString]::Value) } else { [IO.File]::Move($new, $target) }
  # only one way to start it: cmd and PowerShell would pick apphound.exe over apphound.cmd
  if ($runtime -eq 'binary') {
    Remove-Item -Force "$dir\apphound.cmd", "$dir\apphound.mjs" -ErrorAction SilentlyContinue
  } else {
    Remove-Item -Force "$dir\apphound.exe", "$dir\apphound.exe.old" -ErrorAction SilentlyContinue
    Set-Content -Encoding ASCII -Path "$dir\apphound.cmd" -Value "@$runtime `"%~dp0apphound.mjs`" %*"
  }
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

$exe = if ($runtime -eq 'binary') { "$dir\apphound.exe" } else { "$dir\apphound.cmd" }
$installed = & $exe --version
$how = if ($runtime -eq 'binary') { 'standalone binary' } else { "runs on $runtime" }
Write-Output "installed apphound $installed in $dir ($how)"
Write-Output 'PowerShell completion: save it next to your profile, and load it from there:'
Write-Output '  apphound completion powershell > "$(Split-Path $PROFILE)\apphound.ps1"'
Write-Output '  Add-Content $PROFILE ''. "$PSScriptRoot\apphound.ps1"'''

$inPath = ($env:Path -split ';' | Where-Object { $_.TrimEnd('\') -eq $dir.TrimEnd('\') }).Count -gt 0
if (-not $inPath) {
  Write-Output "$dir is not in your Path. To add it for new terminals, run:"
  Write-Output "  [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ';$dir', 'User')"
}
