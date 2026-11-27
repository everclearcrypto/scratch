# Real-browser clipper test: headless Edge + the unpacked extension + the release
# scratch.exe (started hidden by the clip) on throwaway data. Temporarily points
# Edge's native-messaging registration at this build and restores it afterwards.
# Usage: scripts/e2e-clipper-browser.ps1 -Root <dir>
param([string]$Root, [string]$Exe = "d:\Projects\scratch\src-tauri\target\release\scratch.exe")
$ext = Join-Path (Split-Path $Exe) "browser-extension\chromium"
$key = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\app.scratchpad.clipper"
Remove-Item $Root -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory "$Root\nm", "$Root\data" -Force | Out-Null

# Register this build for Edge (remember what was there).
$before = (Get-ItemProperty $key -ErrorAction SilentlyContinue).'(default)'
$manifest = @{ name = "app.scratchpad.clipper"; description = "Scratch web clipper (test)"; path = $Exe; type = "stdio"; allowed_origins = @("chrome-extension://jkknammnfeofbbendodfpmaphgckhnde/") } | ConvertTo-Json
[IO.File]::WriteAllText("$Root\nm\clipper-chromium.json", $manifest)
New-Item $key -Force | Out-Null
Set-ItemProperty $key -Name '(default)' -Value "$Root\nm\clipper-chromium.json"

try {
  $env:SCRATCH_DATA_DIR = "$Root\data"
  $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9223"
  "== browser"
  node d:\Projects\scratch\scripts\e2e-clipper-browser.mjs $ext "$Root\edge-profile" 2>&1 | ForEach-Object { "  $_" }
  "== Scratch"
  $up = $false
  for ($i = 0; $i -lt 60; $i++) { try { Invoke-WebRequest http://127.0.0.1:9223/json/version -UseBasicParsing -TimeoutSec 1 | Out-Null; $up = $true; break } catch { Start-Sleep -Milliseconds 500 } }
  if ($up) { Start-Sleep 2; node d:\Projects\scratch\scripts\e2e-clipper.mjs check "Lemon chicken | Test Kitchen" 2>&1 | ForEach-Object { "  $_" } } else { "  FAIL: Scratch wasn't started by the clip" }
} finally {
  if ($before) { Set-ItemProperty $key -Name '(default)' -Value $before } else { Remove-Item $key -Force -ErrorAction SilentlyContinue }
  Start-Sleep 2
  Get-Process scratch -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Exe } | Stop-Process -Force
  Get-Process msedge -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*$Root*" } | Stop-Process -Force -ErrorAction SilentlyContinue
}
