# Builds a signed release and publishes it on GitHub, where installed copies of
# Scratch find it (Settings → System → Updates).
#
#   scripts/release.ps1            build, sign, create GitHub release vX.Y.Z
#   scripts/release.ps1 -DryRun    build and sign only; files land in target\release\bundle\nsis
#
# Before running: bump the version (package.json, src-tauri/tauri.conf.json,
# src-tauri/Cargo.toml), add a "## X.Y.Z" section to CHANGELOG.md (it becomes the
# release notes shown in the app), commit and push.
#
# Needs the updater signing key at %USERPROFILE%\.tauri\scratch-updater.key
# (back it up: without it, installed copies can't verify future updates).
# GitHub access: $env:GITHUB_TOKEN if set, otherwise the credential git already
# uses to push to github.com.
param(
  [switch]$DryRun,
  # For local update tests: where latest.json says the installer lives.
  [string]$UrlBase
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$repo = 'everclearcrypto/scratch'
Set-Location $root

$conf = Get-Content 'src-tauri\tauri.conf.json' -Raw | ConvertFrom-Json
$version = $conf.version
$tag = "v$version"
$pkg = (Get-Content 'package.json' -Raw | ConvertFrom-Json).version
$cargo = (Select-String -Path 'src-tauri\Cargo.toml' -Pattern '^version = "(.+)"' | Select-Object -First 1).Matches[0].Groups[1].Value
if ($pkg -ne $version -or $cargo -ne $version) { throw "Version mismatch: tauri.conf.json $version, package.json $pkg, Cargo.toml $cargo" }

# Release notes = this version's CHANGELOG section (without its heading).
$log = Get-Content 'CHANGELOG.md' -Raw
$m = [regex]::Match($log, "(?ms)^## $([regex]::Escape($version))\b[^\n]*\n(.*?)(?=^## |\z)")
if (-not $m.Success) { throw "CHANGELOG.md has no '## $version' section" }
$notes = $m.Groups[1].Value.Trim()

if (-not $DryRun) {
  if (git status --porcelain) { throw 'Uncommitted changes: commit and push first.' }
  git fetch origin --quiet
  if ((git rev-parse HEAD) -ne (git rev-parse origin/main)) { throw 'HEAD is not origin/main: push first.' }
}

$key = Join-Path $env:USERPROFILE '.tauri\scratch-updater.key'
if (-not (Test-Path $key)) { throw "Signing key not found at $key" }
$env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content $key -Raw).Trim()
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
$env:PATH = "$env:USERPROFILE\.cargo\bin;" + $env:PATH

"Building Scratch $version…"
npm run tauri build
if ($LASTEXITCODE) { throw 'Build failed' }

$dir = 'src-tauri\target\release\bundle\nsis'
$exeName = "Scratch_${version}_x64-setup.exe"
$exe = Join-Path $dir $exeName
$sig = "$exe.sig"
if (-not (Test-Path $sig)) { throw "Missing signature $sig (is createUpdaterArtifacts on?)" }

$base = if ($UrlBase) { $UrlBase.TrimEnd('/') } else { "https://github.com/$repo/releases/download/$tag" }
$manifest = [ordered]@{
  version   = $version
  notes     = $notes
  pub_date  = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  platforms = [ordered]@{
    'windows-x86_64' = [ordered]@{ signature = (Get-Content $sig -Raw).Trim(); url = "$base/$exeName" }
  }
}
$latest = Join-Path $dir 'latest.json'
[IO.File]::WriteAllText((Join-Path $root $latest), ($manifest | ConvertTo-Json -Depth 5))
"Signed installer: $exe"
"Manifest:         $latest"
if ($DryRun) { return }

# --- Publish on GitHub ---
$token = $env:GITHUB_TOKEN
if (-not $token) {
  # Git keys the stored credential by the user named in the remote URL, if any.
  $user = if ((git remote get-url origin) -match '^https://([^@/]+)@github\.com/') { "username=$($Matches[1])`n" } else { '' }
  $cred = "protocol=https`nhost=github.com`n$user`n" | git credential fill 2>$null
  $token = ($cred | Where-Object { $_ -like 'password=*' }) -replace '^password=', ''
}
if (-not $token) { throw 'No GitHub token: set $env:GITHUB_TOKEN or sign in to git for github.com.' }
$h = @{ Authorization = "Bearer $token"; Accept = 'application/vnd.github+json'; 'X-GitHub-Api-Version' = '2022-11-28'; 'User-Agent' = 'scratch-release' }

$exists = $null
try { $exists = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/tags/$tag" -Headers $h } catch {}
if ($exists) { throw "Release $tag already exists: bump the version first." }

$body = @{ tag_name = $tag; target_commitish = (git rev-parse HEAD); name = "Scratch $version"; body = $notes; draft = $true } | ConvertTo-Json
$rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases" -Method Post -Headers $h -Body $body -ContentType 'application/json'
$upload = $rel.upload_url -replace '\{.*\}$', ''
foreach ($f in @($exe, $latest)) {
  $name = Split-Path $f -Leaf
  "Uploading $name…"
  Invoke-RestMethod "${upload}?name=$name" -Method Post -Headers $h -InFile $f -ContentType 'application/octet-stream' | Out-Null
}
# Publish only once every file is there, so no copy ever sees a half-made release.
Invoke-RestMethod "https://api.github.com/repos/$repo/releases/$($rel.id)" -Method Patch -Headers $h -Body (@{ draft = $false; make_latest = 'true' } | ConvertTo-Json) -ContentType 'application/json' | Out-Null
"Published $($rel.html_url)"
