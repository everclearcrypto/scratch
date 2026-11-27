# Runs every end-to-end suite against the debug build with fresh throwaway
# data folders. Needs `npm run dev` running (the debug app loads the UI from it).
# Usage: scripts/e2e-all.ps1 <scratchDir>
param([string]$Root)
$exe = "d:\Projects\scratch\src-tauri\target\debug\scratch.exe"
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9223"

function Invoke-Phase($dataDir, $script, $arg) {
  $env:SCRATCH_DATA_DIR = $dataDir
  $p = Start-Process $exe -PassThru
  for ($i = 0; $i -lt 60; $i++) { try { Invoke-WebRequest http://127.0.0.1:9223/json/version -UseBasicParsing -TimeoutSec 1 | Out-Null; break } catch { Start-Sleep -Milliseconds 500 } }
  Start-Sleep -Seconds 2
  node "d:\Projects\scratch\scripts\$script" $arg 2>&1 | ForEach-Object { "  $_" }
  for ($i = 0; $i -lt 40 -and -not $p.HasExited; $i++) { Start-Sleep -Milliseconds 250 }
  if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
  Start-Sleep -Seconds 1
}

$suites = @(
  @("base", "e2e.mjs", @("create", "verify")),
  @("library", "e2e-library.mjs", @("run", "verify")),
  @("editing", "e2e-editing.mjs", @("run", "verify")),
  @("system", "e2e-system.mjs", @("run", "verify")),
  @("polish", "e2e-polish.mjs", @("run", "verify")),
  @("groups", "e2e-groups.mjs", @("create", "verify"))
)
foreach ($s in $suites) {
  $dir = Join-Path $Root $s[0]
  Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory $dir | Out-Null
  "== $($s[0])"
  foreach ($phase in $s[2]) { Invoke-Phase $dir $s[1] $phase }
}
"== data"
$dir = Join-Path $Root "data"; Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory "$dir\export" -Force | Out-Null
Invoke-Phase $dir "e2e-data.mjs" (Join-Path $dir "export")
"== sync"
& "d:\Projects\scratch\scripts\e2e-sync.ps1" -Root (Join-Path $Root "sync") | ForEach-Object { "  $_" }
