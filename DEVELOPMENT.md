# Development

## Prerequisites (build machine only)

- Node.js 22+
- Rust (stable, MSVC toolchain) — `winget install Rustlang.Rustup`
- Visual Studio 2022 Build Tools with "Desktop development with C++"

Users of the built app need none of these.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install JS dependencies |
| `npm run tauri dev` | Run the desktop app with hot reload |
| `npm run dev` | UI only in a browser at http://localhost:1420 — shows sample notes, saves nothing |
| `npm test` | Frontend unit tests (Vitest) |
| `cd src-tauri && cargo test` | Storage, file and attachment tests |
| `npm run tauri build` | Release build + NSIS installer in `src-tauri/target/release/bundle/nsis/` |

If `cargo` is not found in a terminal opened before Rust was installed, open a new terminal.

## Throwaway data

Set `SCRATCH_DATA_DIR` to run against a separate library (tests, experiments):

```powershell
$env:SCRATCH_DATA_DIR = "$env:TEMP\scratch-dev"; npm run tauri dev
```

## End-to-end checks

The real app can be driven through WebView2's debug port:

```powershell
$env:SCRATCH_DATA_DIR = "$env:TEMP\scratch-e2e"
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9223"
npm run tauri dev          # terminal 1
node scripts/e2e.mjs create # terminal 2: makes notes, pastes an image, quits
npm run tauri dev           # relaunch
node scripts/e2e.mjs verify # checks note, image, last-second edit, recently closed
```

`scripts/e2e-crash.mjs type` then `Stop-Process -Name scratch -Force`, relaunch, `scripts/e2e-crash.mjs check` verifies crash recovery.

Other suites, same pattern: `e2e-library.mjs run|verify`, `e2e-editing.mjs run|verify`, `e2e-data.mjs <emptyExportDir>`, `e2e-system.mjs run|verify` (uses `press-hotkey.ps1` to press Ctrl+Shift+Space at the OS level; overwrites the clipboard; only toggles Start-with-Windows if it is currently off). The quick-capture window is a second web view (label `capture`) and shows up as its own page on the debug port.

`e2e-polish.mjs run|verify` covers the palette, collections, templates, split view and custom colours; `e2e-sync.ps1 -Root <dir>` runs two app instances against a shared sync folder.

**Everything at once:** with `npm run dev` running and the debug exe built (`cargo build` in `src-tauri`), `scripts/e2e-all.ps1 -Root <emptyDir>` runs every suite on fresh data folders. (If the first suite times out right after a frontend edit, Vite was still re-bundling; run it again.)

**Performance:** `node scripts/perf.mjs seed` against an empty `SCRATCH_DATA_DIR` makes 2,000 notes with 50 images; restart, then `node scripts/perf.mjs measure` reports startup, search, list and switching times.

`scripts/shot.mjs` takes design screenshots of `npm run dev` with Edge (`SHOTS` env var lists views/settings).

## Conventions

- Never write user data outside the active data dir; never delete notes without a recovery path.
- Schema changes: bump `SCHEMA_VERSION` in `db.rs`, add a migration step, add a test.
- Theme colours: add seeds to `theme/themes.ts`; derived tokens live in `styles/global.css`.
