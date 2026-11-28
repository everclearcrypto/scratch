# Architecture

## Stack

| Layer | Choice | Notes |
|---|---|---|
| Shell | Tauri 2 (Rust) | Uses the system WebView2. Small installer, low idle CPU/RAM. |
| UI | React 19 + TypeScript, Zustand | Plain CSS with design tokens (no CSS framework). |
| Rich editor | TipTap 3 (ProseMirror) | Same extension set is reused headlessly for import/export. |
| Plain editor | `<textarea>` (interim) | CodeMirror 6 planned for line numbers / find. |
| Storage | SQLite (rusqlite, bundled) | WAL, `synchronous=FULL`. |

## Source layout

```
src/
  state/        store.ts (notes + workspace), settings.ts, previewNotes.ts (browser preview only)
  persist/      backend.ts (typed IPC), autosave.ts, boot.ts (session restore)
  editor/       extensions.ts, images.ts (attachments, att: URLs), hexSwatch.ts, editorRegistry.ts
  lib/          notes.ts (titles, emptiness), convert.ts (doc <-> text), exporters.ts (md/html/txt), actions.ts
  components/   TitleBar, Sidebar, TabBar, Workspace, EditorPane, PlainPane, Toolbar, StatusBar,
                SettingsPanel, ImportDialog, QuickSwitcher, ContextMenu
  theme/        themes.ts (palettes)
  styles/       global.css (tokens), chrome.css, editor.css, surfaces.css
src-tauri/src/
  lib.rs        app setup, plugins, note/kv commands
  db.rs         schema, migrations, note storage, revisions
  attachments.rs content-addressed image store + `att` URI scheme
  files.rs      save-a-copy, open files, Notepad++ import, settings file
  fsutil.rs     atomic writes, text decoding
```

## Data model

A note's **status** (`scratch`, `library`, `archived`, `trashed`) is independent of whether it is **open**. Closing an individual tab discards only untouched, empty scratchpads. Closing a group keeps all its notes and stores its previous tab order in the per-PC workspace.

### Database (`notes.db`, schema version in `PRAGMA user_version`)

- `notes` — `id` (UUID), `title` (manual title or NULL = derived from first line), `untitled_number`, `format` (`rich`|`plain`), `content`, `plain_text`, `status`, `pinned`, `color`, `created_at`/`updated_at`/`opened_at` (ms since epoch), `rev`.
  - `content` for rich notes is TipTap/ProseMirror JSON; for plain notes it is the text itself.
  - `plain_text` is derived text used for titles, counts and search.
  - v2 adds `trashed_at`, `prev_status` (where a trashed note is restored to) and `has_images`.
- `tags` (`id`, `name` unique case-insensitive, `color`) and `note_tags` (`note_id`, `tag_id`). Tags are metadata, never written into note text.
- `notes_fts` — FTS5 index over display title, body text and tags, maintained in the same transaction as each save. Queries are built from the user's words as quoted prefix terms (`"subm"*`), so search input can never be interpreted as FTS syntax.
- `revisions` — `note_id`, `created_at`, `reason`, `label`, `title`, `format`, `content`, `plain_text`. See *Version history* below.
- `tombstones` — ids of permanently deleted notes. Needed so sync can never resurrect a deletion.
- `kv` — `workspace` (open tab order, active tab, recently closed, sidebar width, always-on-top).

### Version history

A snapshot stores the note **as it was before** the change being saved:

| Trigger | `reason` |
|---|---|
| A save when the last snapshot is ≥ 10 min old (first edit after a break; every 10 min of continuous editing) | `auto` |
| A save that removes ≥ 40 % of a note (≥ 200 chars) or ≥ 1,000 chars, unless a snapshot was taken < 30 s ago | `large-change` |
| Before *Replace current* from history | `before-restore` |
| *Save version now* | `manual` |

Retention runs after each snapshot: everything from the last 24 h; the newest per hour for 7 days; per day for 30 days; per week after that; at most 300 automatic snapshots. Named versions (`label`) and manual ones are never pruned. Restoring defaults to a **new note**; *Replace current* snapshots first and goes through the editor, so Ctrl+Z also undoes it.

### Lifecycle

`scratch` (open or in Inbox when closed) → `library` (Ctrl+S) → `archived` → back to `library`. Trash sets `prev_status` + `trashed_at` and restores to `prev_status`. *Delete forever* (and optional Trash retention, off by default) removes the row, its revisions, tags and index entry, and writes a tombstone.

Migrations run at startup. Before upgrading an existing schema a consistent copy is written with `VACUUM INTO notes.pre-vN.bak`. A database from a newer app version is refused rather than modified.

### Attachments

Images and other files are stored once per content as `attachments/<sha256>.<ext>` (atomic write; never modified; 200 MB limit). Documents reference them as `att:<sha256>.<ext>` — images in `image` nodes, other files in `fileAttachment` nodes (`src`, original `name`, `size`).

- Images are shown via `http://att.localhost/<file>`, a custom URI scheme that serves **only image types** with validly-named files.
- Other files are never loaded into the web view. *Open* copies the file to `%TEMP%\scratch-open\…` under its original name and hands it to the default app; executables and scripts (`exe`, `bat`, `ps1`, `js`, `lnk`, …) are refused. *Save as…* copies it out through a save dialog.
- Attachments are never deleted yet; orphan cleanup will only remove files unreferenced by any note or revision.

Schema 3 adds `notes.syntax` (plain-text syntax mode: `markdown`, `json`, `javascript`, `python`, `css`, `html`, or NULL).

Schema 6 adds sidebar groups: `notes.group_id` (in the `style` sync group, so membership travels with the note) and `note_groups(id, name, color, created_at, deleted, hlc)`. Group rows are never removed: Ungroup sets `deleted = 1` with a new clock so the delete reaches other PCs; saving an unchanged group keeps its clock, so a sync result written back doesn't bounce. Where groups and dividers sit in the Open list, and which are folded, are per-PC workspace state (`kv.workspace`: `layout`, `dividers`, `collapsed`). `src/lib/arrange.ts` keeps the layout and tab order consistent after every store change (a group's tabs always sit together; pinned notes come first and outside groups) and turns drags into moves (`applyDrop`).

Schema 7 adds an attachment filename column to full-text search and `note_links`, indexed by `scratch-note://<library>/<note-id>`. These indexes derive from the current note content during save, sync and migration. Deleting a source removes its index entries. Deleting a target leaves references in the source text. Capture append saves the destination, moves the original scratchpad to Trash and records its ID in `capture_appends` in the same transaction so retrying the request is safe.

Schema 5 adds `notes.line_numbers` (NULL follows Settings → Editor for the note's kind, 0 off, 1 on). It belongs to the `style` sync group with pin and colour, and is left out of sync files when NULL. Rich notes are numbered with CSS counters (`.prose.numbered` in `editor.css`): one row per paragraph, heading, list item, quote line, code block, table or rule.

### Library boundary

Everything for one library lives under `libraries/<name>/`. Work/personal separation and sync will be built on this folder boundary, not on tags.

## Backups (`backup.rs`, `datacmd.rs`)

`scratch-<kind>-<YYYYMMDD-HHMMSS>.zip` in `<data>\backups\` (or a chosen folder); kind is `manual`, `auto` or `before-restore`.

| Entry | Content |
|---|---|
| `manifest.json` | `format: "scratch-backup"`, `formatVersion`, `schemaVersion`, `appVersion`, `createdAt`, counts, and `files: { path: sha256 }` |
| `notes.db` | `VACUUM INTO` snapshot (consistent, includes WAL) |
| `attachments/<file>` | every valid attachment |
| `settings.json` | preferences (kept in the zip; not applied on restore) |

- The snapshot is taken under the database lock; zipping happens without it, so saving continues during a backup. Written to `.partial`, renamed, then re-verified.
- Restore: verify → extract only expected names into `libraries/<lib>.restoring` → open (migrates older schemas) → back up the current library → close the live connection → rename old aside → move restored in → reopen; any failure rolls back.
- Automatic backups are scheduled by the UI (1 min after start, then hourly) when the interval has passed **and** a note changed since the last backup. Only `scratch-auto-*` files are pruned.

## Export

`Scratch export <date time>/Library|Inbox|Archive/<title>.md|.txt` plus `_attachments/`. Rich notes are Markdown (via the headless editor) with YAML front matter; `att:` links are rewritten to `../_attachments/<file>`. Paths are sanitised in Rust and can't leave the export folder.

## Saving

1. The editor debounces document changes into the store (250 ms).
2. `autosave.ts` subscribes to the store, tracks changed note ids and workspace fields, and writes them in one transaction ~350 ms later. Writes are serialised; failures are retried every 3 s and shown in the status bar.
3. Window blur and the close button flush everything immediately. If the final save fails, the window stays open with a warning.

Verified end-to-end: text typed 1 s before a forced process kill is present after restart (see DEVELOPMENT.md).

## Windows integration (`system.rs`, `persist/system.ts`, `capture/`)

- Two web views share one page: `main` and `capture` (`main.tsx` picks the UI by window label). The capture window is created hidden at startup and reused.
- The global hotkey (tauri-plugin-global-shortcut) shows the capture window centred on the cursor's monitor. The capture UI writes its note directly through `save_notes`; on Esc/Ctrl+Enter it emits `capture-saved` to `main`, which fetches the note (`get_note`) and opens it as a tab. Settings changes are broadcast with `settings-changed`.
- Tray actions are forwarded to `main` as `tray-action` events. *Exit* emits `app-quit`. The main window calls `quit_app` after both windows confirm their pending saves. If a save fails, Scratch stays open and shows an error.
- Close button: `closeToTray` = true (hide), false (quit), null (ask once). The main window starts hidden and is shown in `setup` unless launched with `--hidden` (autostart). Window-state does not restore visibility.
- Clipboard for tray actions is read natively (tauri-plugin-clipboard-manager); pictures are PNG-encoded and stored as attachments.
- Daily notes: `kv` key `daily:YYYY-MM-DD` → note id.

## Security

- Strict CSP: scripts and styles only from the app; images only from the app, `data:`/`blob:` and the attachment scheme. Remote images in pasted HTML become links instead of being fetched.
- Capabilities grant only the window operations the UI uses. Rust commands validate inputs (attachment names, settings JSON).
- No telemetry or Scratch accounts. Network use: sync (only if turned on, to the provider chosen), update checks against GitHub (can be turned off), and downloading web images when asked.

## Sync (`src-tauri/src/sync/`)

- **Clocks** (`hlc.rs`): `<wall ms:13>:<counter:4>:<device>`; string order = time order. Every save stamps changed field groups in `notes.clocks` (`content`, `title`, `status`, `tags`, `style`); deletes stamp tombstones; tag colours stamp `tags.hlc`; sidebar groups stamp `note_groups.hlc` (newest wins, deletes included).
- **Device file**: `{format:"scratch-sync", version:1, deviceId, deviceName, libraryId, schemaVersion, notes[], tombstones[], tags[], groups[], attachments[]}`, gzipped JSON. Each note carries its clocks and `base` (= `content_base`, the content clock last shared).
- **Run** (`commands::run_sync`): download changed other-device files → `merge` each (one transaction) → fetch missing attachments (hash-checked) → export own file, upload if the fingerprint changed, then set `content_base = content clock` for what was published → upload attachments the shared place lacks. The DB lock is never held during network I/O.
- **Merge**: metadata groups LWW by clock. Content uses `decide()` (three-way on `content_base`): Same / TakeRemote / KeepLocal / Conflict. Conflict: newer clock wins on both devices; the other text becomes `conflict-<hash(id,text)>` (same id everywhere, so no duplicates); text replaced locally is first saved as a `before-sync` revision. Tombstones purge, except a note whose clocks are newer than the tombstone is re-identified as `rescued-<hash>`.
- **Stale-save guard** (`db::save_notes`): the UI sends `baseHlc` (content clock it loaded); if the stored clock differs and the text differs, the incoming text is saved as a conflict copy and the stored text kept.
- **Providers** (`provider.rs`): `folder.rs` (`<folder>/Scratch Sync/<library>/devices|attachments`, atomic writes) and `gdrive.rs` (`drive.file`, folder "Scratch Sync", files tagged with `appProperties`; OAuth installed-app flow with PKCE and a loopback redirect; refresh token in Windows Credential Manager).
- Config per library in `kv.sync_config`; seen-file tags in `kv.sync_seen:<device>`; device identity in `kv.device_id` / `device_name`.

## Libraries (`libraries.rs`)

`<data>/libraries.json` lists libraries and the active one; each lives in `<data>/libraries/<id>/`. Switching swaps the open connection and reloads the UI. Workspace (open tabs), sync config and device id live inside each library's database. Backups for non-Personal libraries go to `backups/<id>/`.
## Updates (`persist/updates.ts`, `components/UpdateDialog.tsx`, `scripts/release.ps1`)

- `tauri-plugin-updater` reads `https://github.com/everclearcrypto/scratch/releases/latest/download/latest.json` (GitHub redirects to the newest published release). The manifest names the version, release notes (the CHANGELOG section) and the signed NSIS installer.
- Installers are signed with a minisign key (`%USERPROFILE%\.tauri\scratch-updater.key` on the build PC, never in the repo); the public key is in `tauri.conf.json`. A download that doesn't verify is refused. This is separate from Windows code signing, which Scratch doesn't use (SmartScreen warns on a first manual install).
- Checks: 15 s after start, then every 6 h (toggle in Settings → System; dev builds only check on request). Nothing downloads until the user clicks *Install and restart*.
- Installing: download → flush all pending saves → `prepare_update` (window position, capture window's text) → the plugin runs the installer in passive mode and ends the process with `exit(0)`; the installer reopens Scratch. Data in `%APPDATA%` is never touched by the installer; schema migrations on the new version back up the database first as usual.

## Web clipper (`clipper.rs`, `persist/clips.ts`, `lib/clip.ts`, `browser-extension/`)

- **Transport:** browser native messaging. Scratch registers itself at every start (installed builds only, never with `SCRATCH_DATA_DIR`): manifests in `<data>/clipper/` and per-user registry keys for Chrome, Edge, Brave, Chromium and Firefox. Only the extension's fixed id may connect.
- **Host mode:** the browser runs `scratch.exe chrome-extension://…/` (Firefox: manifest path + add-on id). `run()` spots that before Tauri starts, reads length-prefixed JSON from stdin, validates the clip, writes it atomically to `<data>/clips/<ms>-<rand>.json`, answers, and exits. No window, no database access.
- **Starting Scratch:** the running app holds `<data>/scratch.lock` open unshared; if the host can open it, Scratch isn't running, so it starts `scratch.exe --hidden --from-clipper` (tray only; std handles made non-inheritable first so the browser's pipes close). The single-instance handler ignores `--from-clipper`, so a running Scratch never pops up.
- **Import:** a thread checks `clips/` every second and emits `clips-pending`. The UI cleans the HTML (inert `DOMParser`; scripts, frames, forms, event and style attributes removed; links only http/https/mailto), stores images the extension fetched as attachments (others become links), adds a source line, converts with the editor's schema, inserts the note as a background tab (id `clip-<file>`), saves, and only then deletes the queue file. A file whose note already exists is just removed, so a crash can't duplicate a clip; unreadable files move to `clips/bad/`.
- **Test isolation:** with `SCRATCH_DATA_DIR` set, the single-instance lock is skipped and WebView2's data folder moves into the test library, so tests run beside a running, installed Scratch without touching it.
