# Runs the two-PC sync scenario: each phase launches the app against one
# "PC"'s data folder, drives it, and quits. Usage: scripts/e2e-sync.ps1 <scratchDir>
param([string]$Root)
$env:PATH = "$env:USERPROFILE\.cargo\bin;" + $env:PATH
$shared = Join-Path $Root "shared"
foreach ($d in "odin", "baha", "shared") { $p = Join-Path $Root $d; Remove-Item $p -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory $p | Out-Null }
$exe = "d:\Projects\scratch\src-tauri\target\debug\scratch.exe"
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9223"
$phases = @(@("odin1", "odin"), @("baha1", "baha"), @("odin2", "odin"), @("baha2", "baha"), @("odin3", "odin"))
foreach ($ph in $phases) {
  $env:SCRATCH_DATA_DIR = Join-Path $Root $ph[1]
  $p = Start-Process $exe -PassThru
  for ($i = 0; $i -lt 60; $i++) { try { Invoke-WebRequest http://127.0.0.1:9223/json/version -UseBasicParsing -TimeoutSec 1 | Out-Null; break } catch { Start-Sleep -Milliseconds 500 } }
  Start-Sleep -Seconds 2
  node d:\Projects\scratch\scripts\e2e-sync.mjs $ph[0] $shared
  for ($i = 0; $i -lt 40 -and -not $p.HasExited; $i++) { Start-Sleep -Milliseconds 250 }
  if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
  Start-Sleep -Seconds 1
}
