# Web clipper end to end on throwaway data, with every Scratch started hidden in
# the tray (nothing takes keyboard focus). Usage: scripts/e2e-clipper.ps1 -Root <dir> [-Exe <scratch.exe>]
#  1. Scratch not running: the clip starts it quietly, and the clip appears.
#  2. Scratch running with a note open: the clip appears without taking focus,
#     sent the way Chromium does it (through cmd).
param([string]$Root, [string]$Exe = "d:\Projects\scratch\src-tauri\target\debug\scratch.exe")
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9223"
$script = "d:\Projects\scratch\scripts\e2e-clipper.mjs"
function Wait-Port { for ($i = 0; $i -lt 80; $i++) { try { Invoke-WebRequest http://127.0.0.1:9223/json/version -UseBasicParsing -TimeoutSec 1 | Out-Null; return $true } catch { Start-Sleep -Milliseconds 500 } }; $false }
function Wait-Exit { for ($i = 0; $i -lt 40; $i++) { if (-not (Get-Process scratch -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Exe })) { return }; Start-Sleep -Milliseconds 250 }; Get-Process scratch -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Exe } | Stop-Process -Force }

"== clip while Scratch is closed"
$env:SCRATCH_DATA_DIR = Join-Path $Root "closed"; Remove-Item $env:SCRATCH_DATA_DIR -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory $env:SCRATCH_DATA_DIR | Out-Null
node $script send $Exe "Lemon chicken | Test Kitchen" 2>&1 | ForEach-Object { "  $_" }
if (Wait-Port) { Start-Sleep 2; node $script check "Lemon chicken | Test Kitchen" 2>&1 | ForEach-Object { "  $_" } } else { "  FAIL: Scratch wasn't started by the clip" }
Wait-Exit

"== clip while Scratch is running (sent through cmd, like Chromium)"
$env:SCRATCH_DATA_DIR = Join-Path $Root "running"; Remove-Item $env:SCRATCH_DATA_DIR -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory $env:SCRATCH_DATA_DIR | Out-Null
Start-Process $Exe -ArgumentList "--hidden" | Out-Null
if (Wait-Port) {
  Start-Sleep 2
  node $script prep 2>&1 | ForEach-Object { "  $_" }
  node $script send $Exe "Garlic bread | Test Kitchen" cmd 2>&1 | ForEach-Object { "  $_" }
  Start-Sleep 1
  $copies = @(Get-Process scratch -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Exe }).Count
  "  $(if ($copies -eq 1) { 'ok' } else { 'FAIL' }): one Scratch running ($copies)"
  node $script check "Garlic bread | Test Kitchen" 2>&1 | ForEach-Object { "  $_" }
} else { "  FAIL: Scratch didn't start" }
Wait-Exit
