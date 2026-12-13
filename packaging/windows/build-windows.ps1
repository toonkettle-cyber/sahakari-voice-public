# Builds the Windows installers (Windows x64, PowerShell 5.1 or 7). Run from anywhere:
#   npm run build:windows
#   powershell -ExecutionPolicy Bypass -File packaging\windows\build-windows.ps1 [-CloudUrl https://...]
#
# Output (git-ignored): dist\windows\Sahakari-Bridge-Setup.exe and dist\windows\SocietyLedger-Demo-Setup.exe
# Needs: Node >= 22.13 on PATH (its node.exe becomes the single executable), npm dev dependencies
# installed (esbuild, postject), Inno Setup 6 (winget install JRSoftware.InnoSetup). WinSW is
# downloaded once into dist\windows\cache and checked against the pinned SHA-256 below.
# No user-specific paths: it also runs on a CI Windows runner.
[CmdletBinding()]
param(
  # Default cloud address the installer pairs against. Never the Railway URL.
  [string]$CloudUrl = $(if ($env:SAHAKARI_CLOUD_URL) { $env:SAHAKARI_CLOUD_URL } else { 'https://sahakari.toonkettle.tech' })
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3

# Pinned WinSW release (v2.12.0, x64). Change both lines together, after checking the new file.
$WinswUrl = 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe'
$WinswSha256 = '05B82D46AD331CC16BDC00DE5C6332C1EF818DF8CEEFCD49C726553209B3A0DA'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Dist = Join-Path $Root 'dist\windows'
$Build = Join-Path $Dist 'build'
$Cache = Join-Path $Dist 'cache'
New-Item -ItemType Directory -Force -Path $Build, $Cache | Out-Null

function Step($text) { Write-Host "==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "ERROR: $text" -ForegroundColor Red; exit 1 }
function Invoke-Checked([string]$exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { Fail "$exe $($arguments -join ' ') exited with $LASTEXITCODE" }
}

# 1. Node and version
Step 'Checking Node'
$node = (Get-Command node -ErrorAction SilentlyContinue)
if (-not $node) { Fail 'node is not on PATH (need Node >= 22.13)' }
$nodeVersion = (& $node.Source -p 'process.versions.node').Trim()
$parts = $nodeVersion.Split('.') | ForEach-Object { [int]$_ }
if ($parts[0] -lt 22 -or ($parts[0] -eq 22 -and $parts[1] -lt 13)) { Fail "Node $nodeVersion is too old (need >= 22.13)" }
$Version = (& $node.Source -p "require(process.argv[1]).version" (Join-Path $Root 'package.json')).Trim()
Write-Host "    Node $nodeVersion, Sahakari $Version, cloud $CloudUrl"
if ($CloudUrl -match 'railway\.app') { Fail 'the installer must not point at Railway; set SAHAKARI_CLOUD_URL to the VPS domain' }
if (-not (Test-Path (Join-Path $Root 'node_modules\esbuild')) -or -not (Test-Path (Join-Path $Root 'node_modules\postject'))) { Fail 'dev dependencies missing: run npm ci first' }

# 2. Bridge: bundle -> single executable -> smoke test
Step 'Bundling the bridge'
Invoke-Checked $node.Source @((Join-Path $PSScriptRoot 'bundle.mjs'), (Join-Path $Root 'bridge\service\main.js'), (Join-Path $Build 'bridge.cjs'), $Version)
Step 'Building sahakari-bridge.exe (Node single executable)'
$exe = Join-Path $Build 'sahakari-bridge.exe'
Invoke-Checked $node.Source @((Join-Path $PSScriptRoot 'make-sea.mjs'), (Join-Path $Build 'bridge.cjs'), $exe)
$reported = (& $exe --version).Trim()
if ($reported -ne $Version) { Fail "sahakari-bridge.exe --version says '$reported', expected '$Version'" }
Write-Host "    sahakari-bridge.exe --version = $reported"

# 2a. Office desk (ADR-04): the bridge serves it locally at http://127.0.0.1:7070/office from .\office
Step 'Building the Office desk (served by the bridge, local only)'
Invoke-Checked 'npm' @('run', 'build:web')
$officeOut = Join-Path $Build 'office'
if (Test-Path $officeOut) { Remove-Item -Recurse -Force $officeOut }
Copy-Item -Recurse (Join-Path $Root 'bridge\service\office-dist') $officeOut

# 2b. SocietyLedger (DEMO counter software for the VM): same route
Step 'Bundling SocietyLedger (demo)'
Invoke-Checked $node.Source @((Join-Path $PSScriptRoot 'bundle.mjs'), (Join-Path $Root 'apps\ledger\server.js'), (Join-Path $Build 'ledger.cjs'), $Version)
Step 'Building societyledger.exe (Node single executable)'
$ledgerExe = Join-Path $Build 'societyledger.exe'
Invoke-Checked $node.Source @((Join-Path $PSScriptRoot 'make-sea.mjs'), (Join-Path $Build 'ledger.cjs'), $ledgerExe)
$reported = (& $ledgerExe --version).Trim()
if ($reported -ne $Version) { Fail "societyledger.exe --version says '$reported', expected '$Version'" }
Write-Host "    societyledger.exe --version = $reported"

# 3. WinSW, pinned and checked
Step 'WinSW (pinned v2.12.0)'
$winsw = Join-Path $Cache 'WinSW-x64.exe'
if (-not (Test-Path $winsw)) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $WinswUrl -OutFile "$winsw.download" -UseBasicParsing
  Move-Item -Force "$winsw.download" $winsw
}
$hash = (Get-FileHash -Algorithm SHA256 $winsw).Hash
if ($hash -ne $WinswSha256) {
  Remove-Item -Force $winsw
  Fail "WinSW checksum mismatch (got $hash). The file was deleted; do not use it."
}
Copy-Item -Force $winsw (Join-Path $Build 'WinSW-x64.exe')
Write-Host '    checksum OK'

# 4. Inno Setup
Step 'Finding Inno Setup (ISCC.exe)'
$isccCandidates = @(
  (Get-Command ISCC.exe -ErrorAction SilentlyContinue | ForEach-Object { $_.Source }),
  (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'),
  (Join-Path $env:ProgramFiles 'Inno Setup 6\ISCC.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe')
) | Where-Object { $_ -and (Test-Path $_) }
$iscc = $isccCandidates | Select-Object -First 1
if (-not $iscc) { Fail 'Inno Setup 6 not found. Install it with: winget install JRSoftware.InnoSetup' }
Write-Host "    $iscc"

# 5. Installers
Step 'Compiling Sahakari-Bridge-Setup.exe'
Invoke-Checked $iscc @('/Q', "/DAppVersion=$Version", "/DCloudUrl=$CloudUrl", "/DSourceDir=$Build", "/DOutputDir=$Dist", (Join-Path $PSScriptRoot 'bridge-installer.iss'))
Step 'Compiling SocietyLedger-Demo-Setup.exe'
Invoke-Checked $iscc @('/Q', "/DAppVersion=$Version", "/DSourceDir=$Build", "/DOutputDir=$Dist", (Join-Path $PSScriptRoot 'ledger-installer.iss'))
Write-Host ''
foreach ($name in 'Sahakari-Bridge-Setup.exe', 'SocietyLedger-Demo-Setup.exe') {
  $f = Join-Path $Dist $name
  Write-Host ("Built {0} ({1} MB, unsigned: expect a SmartScreen warning)" -f $f, [math]::Round((Get-Item $f).Length / 1MB, 1)) -ForegroundColor Green
}
