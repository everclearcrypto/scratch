# Roadmap

Spec: [scratch_spec.md](scratch_spec.md).

## Done

- **Phase 0 — design pass.** Visual system, themes, layout, approved by the owner.
- **Phase 1 — core scratchpad.** Rich editor, tabs + sidebar, image paste, SQLite persistence, autosave, session restore, recently closed, revision snapshots (storage only), settings panel, surfaces, save-a-copy (.txt/.md/.html), open files, Notepad++ import, single instance, window state.

- **Phase 2 — Library.** Save to Library / Save & Close (Ctrl+S), Inbox, Library (sort, tag AND/OR, type and image filters, bulk actions), Recently closed, Tags (colours, rename/merge, delete), full-text search (Ctrl+Shift+F) with jump-to-match, Archive, Trash with undo, restore, delete forever and optional retention.
- **Version history (from phase 4, pulled forward).** Automatic snapshots with tiered retention, named versions, preview and line diff, restore as new note or replace current.

- **Phase 3 — Editing.** CodeMirror plain-text editor with per-note syntax colouring, find & replace in both editors, rich↔plain conversion (version saved first), copy with formatting / Markdown / plain, table controls, file attachments as cards, image context menu, Ctrl+click links, editor preferences.

- **Phase 4 — Data ownership.** Verified zip backups (manual, automatic with retention, safety backup before restore), restore with rollback, export of all notes as Markdown/text folders, unused-attachment cleanup. Phase 3 leftovers done: download pasted web images on request; copy selections with real images.

- **Phase 5 — Windows integration.** Tray icon and menu, global quick-capture window (Ctrl+Shift+Space, configurable), close/minimise to tray, start with Windows (hidden), today's scratchpad, timestamp insertion, new note from / append clipboard.

- **Phase 6 — Sync & libraries.** Per-device sync files with hybrid clocks, per-field-group merge, three-way content merge with deterministic conflict copies, tombstones with rescue of later edits, attachment sync with hash checks, folder and Google Drive providers, stale-save protection, separate libraries with per-library sync (new libraries local-only), conflict UI. Google Drive confirmed with the owner's account (0.8.1).

- **Phase 7 — Polish.** Command palette, smart collections, nested tags, templates with date placeholders, split view, custom theme colours, performance pass with 2,000 notes (`scripts/perf.mjs`), one-command regression run (`scripts/e2e-all.ps1`).

- **In-app updates (0.8.0).** Signed releases on GitHub (`scripts/release.ps1`), checks on start and every 6 h, update dialog with release notes, save-before-install. Tested with a real install updating itself.

- **Sidebar groups and dividers (0.11.0).** Named, coloured, foldable groups of open notes in the sidebar and tab bar, with drag and drop; labelled dividers. Membership and group names sync; placement is per PC.

- **Reopen groups.** Browse all notes in a group and reopen its closed scratchpads and saved notes together. Closing tabs flushes pending editor changes first.

- **Bulk organization and Focus mode (0.12.0).** Apply tags and move notes into groups from the Library. Toggle Focus mode to write in one pane and restore your workspace afterward.

- **Groups and navigation (0.13.0).** Close and reopen groups from a dedicated view, navigate back and forward through notes and views, and remove tags from selected notes in the Library.

- **Note links and capture destinations.** Links use note IDs within a library, with a Linked from panel and deletion warnings. Quick Capture, clipboard and web clips can append to an existing note. Global search includes attachment filenames.

- **Web clipper (0.9.0).** Browser extension for Chromium browsers and Firefox over native messaging; selection, image, link and page clips become background tabs; clips queue safely when Scratch is closed and start it in the tray.

- **Optional OCR (0.14.0).** Install the engine and a language from Scratch, then extract text from saved images offline on demand.

## Next

- **Clipper, later:** simplified-article and screenshot modes, choosing tags in the popup, a recipe mode (ingredients and steps), Firefox signing so it stays installed.
- **Mobile companion** (reads/writes the same Google Drive sync files).
- Proper "copy image" action in the image menu.

## Decided against

- **Code signing** with a paid certificate (owner's call, 2026-11-27). First-time installs show the SmartScreen warning (*More info → Run anyway*); in-app updates are unaffected.

## Known limitations

- Hovering the custom maximise button doesn't show Windows 11 snap layouts (Win+Z works).
- Undo history lives in the editor: it survives switching between the 8 most recently used notes, not a restart. Version history covers longer spans.
- Copying an image out of a note to another app copies only what the browser engine provides; a proper "copy image" action is planned.
- Split view shows one extra note; the formatting toolbar follows the left note.
