# Scratch

A fast, local-first scratchpad for Windows. Open it, make a tab, type. Everything saves as you go, survives closing and crashes, and stays on your PC.

Built with Tauri 2 (Rust) + React + TipTap. Windows is the supported platform; the stack also builds for macOS and Linux.

## What works today

- Tabs across the top **and** a list of open notes down the side, kept in the same order. Drag to reorder in either.
- Rich-text notes (headings, lists, checklists, quotes, code, tables, links, colours, highlights) with Markdown shortcuts (`# `, `- `, `1. `, `[ ] `, `> `, ` ``` `).
- Plain-text notes for code, prompts and raw data, with optional syntax colouring.
- Line numbers on any note, rich or plain, switched per note with the # button (defaults in Settings → Editor). Switch any note between rich and plain.
- Find & Replace (regex supported), file attachments, copy as Markdown / formatted / plain.
- Paste screenshots straight in (Win+Shift+S, then Ctrl+V). Images are resizable.
- Autosave (about half a second after you stop typing), session restore, Recently-closed (Ctrl+Shift+T).
- Tags on any note from the toolbar's tag button, with suggestions as you type (nest them like `FFXIV/Dyes`); Library, saved smart collections, Inbox for closed scratchpads, Archive, Trash with undo, and fast full-text search.
- Name, colour, fold, and move groups in the sidebar and tab bar. Close a group to put it away, then reopen it from **Groups** in the sidebar. Group membership syncs with the notes. Add labelled dividers to organise your workspace.
- Command palette (Ctrl+Shift+P), templates with `{{date}}` placeholders, split view for two notes side by side.
- Select notes in the Library to apply or remove tags or move them to a group in one action. Back and Forward beside **Jump to a note** revisit notes, views and their filters. Focus mode gives the active note the full editor area and restores your layout on exit.
- Link to other notes in the same library and use **Linked from** to see which notes point back. Search also finds attachment filenames.
- Web clipper for Brave, Chrome, Edge and Firefox: right-click → **Send to Scratch** on text, images and links. The popup can send to a new tab or let you choose an existing note. Set it up under Settings → System → Web clipper. [Web Clipper instructions](browser-extension/README.md)
- Optional offline OCR for saved images. Install a language under Settings → System → **Text recognition (OCR)**, then right-click an image and choose **Extract text…**. Scratch can install the language from that menu too. An English installation downloads about 8 MB. Other languages share the same engine. [Tesseract.js](https://github.com/naptha/tesseract.js) · [Tesseract fast language models](https://github.com/tesseract-ocr/tessdata_fast)
- Sync between PCs through Google Drive or any synced folder; separate libraries (e.g. Personal and Work).
- Version history: automatic snapshots, named versions, compare, restore as a new note or over the current one.
- Backups (automatic, verified), restore, and export of everything as plain files.
- Quick capture from anywhere (Ctrl+Shift+Space), tray icon, start with Windows, today's scratchpad, timestamps.
- Append Quick Capture, clipboard, or web clips to an existing note. The original capture is kept in Trash after the append succeeds.
- Save a copy of any note as `.txt`, `.md` (images saved next to it) or a self-contained `.html` page.
- Open `.txt` / `.md` files as notes; one-click import of your open Notepad++ tabs.
- Nine themes in dark and light, accent gradients, custom colours, gradient or plain sidebar / title bar / status bar, pure-black mode.
- Hex colour codes show a swatch; click it to copy the code.

## Install

Download `Scratch_x.y.z_x64-setup.exe` from the [latest release](https://github.com/everclearcrypto/scratch/releases/latest) and run it. It installs per-user; no admin rights needed. WebView2 ships with Windows 11; the installer fetches it on older systems.

Windows may say *"Windows protected your PC"* the first time, because the installer isn't code-signed with a paid certificate: click **More info → Run anyway**.

## Updating

Scratch checks for new versions on start and every few hours. When one is out, an **Update** button appears in the title bar: it shows what's new, and **Install and restart** saves everything, installs, and reopens Scratch. You can also check from Settings → System → Updates or the command palette. Updates are signed, and Scratch refuses any download that isn't a genuine release.

Installing a newer installer by hand works too: it upgrades in place. Either way your notes are never touched: they live in AppData, not in the program folder.

## Where notes are stored

`%APPDATA%\app.scratchpad.desktop\`

| Path | Contents |
|---|---|
| `libraries\personal\notes.db` | SQLite database: notes, revision snapshots, workspace |
| `libraries\personal\attachments\` | Pasted images, named by their SHA-256 hash |
| `settings.json` | Appearance and layout preferences |

Settings → Data → *Show in Explorer* opens this folder. See [ARCHITECTURE.md](ARCHITECTURE.md) for the formats.

## Keyboard

| Keys | Action |
|---|---|
| Ctrl+N / Ctrl+Shift+N | New note / new plain-text note |
| Double-click empty tab bar or sidebar space | New note |
| Ctrl+W | Close note (kept in Recently closed) |
| Ctrl+Shift+T | Reopen last closed note |
| Ctrl+Tab / Ctrl+Shift+Tab, Ctrl+1…9 | Switch notes |
| Ctrl+Shift+P or Ctrl+K | Command palette: run any action by name |
| Ctrl+P | Jump to any note by title or text |
| Ctrl+O | Open .txt / .md files as notes |
| Ctrl+Shift+Space (anywhere) | Quick capture |
| Ctrl+Shift+D | Today's scratchpad |
| Alt+Shift+D / Alt+Shift+T | Insert date / time |
| Ctrl+F / Ctrl+H | Find / Find & replace in the note |
| Ctrl+click a link | Open a linked note in Scratch or a web link in the browser |
| Ctrl+S | Save to Library (title & tags) |
| Tag button in the toolbar | Edit the note's tags in place |
| Ctrl+Shift+F | Search all notes |
| Alt+Left / Alt+Right | Back / Forward through notes and views |
| Ctrl+Shift+H | Version history |
| Ctrl+Shift+S | Save a copy as a file |
| Ctrl+Shift+V | Paste as plain text |
| F2 | Rename |
| Ctrl+\ | Show / hide sidebar |
| Ctrl+, | Settings |
| Ctrl+Alt+Enter | Enter / exit Focus mode |

Development: see [DEVELOPMENT.md](DEVELOPMENT.md). Plans: [ROADMAP.md](ROADMAP.md).
