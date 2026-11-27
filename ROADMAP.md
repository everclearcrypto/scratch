# Roadmap

Spec: [scratch_spec.md](scratch_spec.md).

## Done

- **Phase 0 — design pass.** Visual system, themes, layout, approved by the owner.
- **Phase 1 — core scratchpad.** Rich editor, tabs + sidebar, image paste, SQLite persistence, autosave, session restore, recently closed, revision snapshots (storage only), settings panel, surfaces, save-a-copy (.txt/.md/.html), open files, Notepad++ import, single instance, window state.

- **Phase 2 — Library.** Save to Library / Save & Close (Ctrl+S), Inbox, Library (sort, tag AND/OR, type and image filters, bulk actions), Recently closed, Tags (colours, rename/merge, delete), full-text search (Ctrl+Shift+F) with jump-to-match, Archive, Trash with undo, restore, delete forever and optional retention.
- **Version history (from phase 4, pulled forward).** Automatic snapshots with tiered retention, named versions, preview and line diff, restore as new note or replace current.

- **Phase 3 — Editing.** CodeMirror plain-text editor with per-note syntax colouring, find & replace in both editors, rich↔plain conversion (version saved first), copy with formatting / Markdown / plain, table controls, file attachments as cards, image context menu, Ctrl+click links, editor preferences.

## Next

Carried over from phase 3: downloading remote images from pasted web content on request; copying a *selection* with images to other apps (whole-note "Copy with formatting" already embeds them).

### Phase 4 — Data ownership
Full library backup/restore (zip), automatic backups, human-readable bulk export, attachment orphan cleanup (must keep anything referenced by notes *or* revisions).

### Phase 5 — Windows integration
Tray icon and menu, global quick-capture hotkey (Ctrl+Shift+Space), launch at startup, minimise/close to tray, daily scratchpad, timestamp insertion, compact floating note.

### Phase 6 — Sync
Google Drive sync between Odin and Bahamut (Stash-style per-device files, HLC merge, conflict copies), attachment sync, device identity, separate Personal/Work libraries with independent sync settings.

### Phase 7 — Polish
Command palette, split panes, templates, custom themes, performance passes with 1,000+ notes.

## Known limitations

- Hovering the custom maximise button doesn't show Windows 11 snap layouts (Win+Z works).
- Plain-text notes use a basic text box until CodeMirror lands.
- Undo history lives in the editor: it survives switching between the 8 most recently used notes, not a restart. Version history covers longer spans.
- Smart Collections and nested tags are not built (deferred).
- Copying an image out of a note to another app copies only what the browser engine provides; a proper "copy image" action is planned.
