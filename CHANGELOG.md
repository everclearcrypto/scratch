# Changelog

## 0.14.1 — 2026-12-04

- Sync recognizes consecutive edits from the same PC when another PC relays an older revision, preventing false conflict copies during an upload.

## 0.14.0 — 2026-11-28

- Install optional **Text recognition (OCR)** in Settings → System. Right-click a saved image and choose **Extract text…** to scan it locally and copy the results. English, French, German, Japanese, and Spanish are available as separate downloads.
- Web Clipper append requests wait for the note finder and other destination pickers to close. The picker shows which clip is being appended. If the browser is running an older clipper background process, the popup asks you to reload it.

## 0.13.1 — 2026-11-28

- Drag group rows to reorder them on the **Groups** page. The sidebar and tab bar use the same group order.
- Filter Library with any combination of **Open**, **Closed**, and **Archived**. **All notes** selects all three.
- Choose **Remove link** from the rich-text Link menu to keep the text and remove its hyperlink.
- Quick Capture has a labelled **Append to note…** button in its footer. **Jump to a note** now links to the command palette.

## 0.13.0 — 2026-11-28

- Open **Groups** in the sidebar to browse saved groups and expand their note lists. Choose **Close group** to put it away, or **Reopen group** to restore it. You can also close a group from its sidebar or tab-bar menu.
- Use the Back and Forward buttons beside **Jump to a note** (or **Alt+Left** and **Alt+Right**) to revisit notes and views, with their search terms and filters.
- Library's **All notes** includes archived notes whether their tabs are open or closed. Archived notes have a badge, and Trash still has its own view.
- Select one or more notes in Library and choose **Remove tags…** to remove only the tags you pick.

- Insert links to notes in the same library. **Copy note link** and **Linked from** are in the note menu. Links work after a rename or archive, and Scratch shows a warning before you permanently delete a note that others link to.
- Find attached files by filename in global search.
- Append Quick Capture, clipboard captures, and web clips to existing notes. The source is retained in Trash after success, and retrying the same append does not duplicate its content.
- Scratch waits for saves before quitting or installing an update. Library switching also waits for pending saves and is unavailable while sync or Quick Capture is active.
- Database schema 7 adds the local link index, attachment filename search, and capture retry records. Scratch takes a pre-migration backup.

## 0.12.0 — 2026-11-27

- Right-click a group for **View all notes** or **Reopen all**. Reopening a group restores its closed scratchpads and saved notes together.
- Select multiple notes in the Library to **Apply tags** or **Move to group**. Existing tags are kept, and moving a note leaves it open or closed as before.
- Press **Ctrl+Alt+Enter** or use the title bar to toggle **Focus mode**. It gives the active note the full writing area and restores your layout when you leave.
- Closing a tab now keeps text you just typed, even if autosave has yet to run. Rich notes containing only an attachment are also kept.
- The **Start typing…** placeholder stays beside the gutter when rich-text row numbering is on.

## 0.11.1 — 2026-11-27

- Empty groups appear in the sidebar and tab bar as soon as you create them. Drag a group title to move it, or right-click an empty group and choose **Delete group**.
- The tab bar now shows each group title above its tabs, inside a rounded outline. The active tab keeps its own underline.
- The new-group dialog uses *Projects* as its example name.

## 0.11.0 — 2026-11-27

Groups and dividers for your open notes. Database schema 6 (adds groups; the previous file is kept as `notes.pre-v6.bak`).

- **Groups**: right-click a note → **Add to group → New group…** and name it (say *Projects*). Its notes sit together in the sidebar under a small title, inside an outline in the group's colour. Each new group gets its own colour; right-click the title to pick another.
- **Drag** notes into a group, out of it, or between groups. Drag a group's title to move the whole group with its notes. Drop a note in the empty space at the bottom of the list to make it loose again at the end.
- **Click a group's title to fold it** down to one line with a count. Opening a note that's folded away unfolds its group.
- **Right-click a group's title** to rename it, change its colour, add a new note to it, fold it, close all its notes, or **Ungroup**. Ungroup only removes the group; its notes stay where they are.
- **Tabs show groups too**, like browser tab groups: a coloured label in front of the group's tabs, with a line in the group's colour under them. Click the label to hide or show those tabs.
- **Dividers**: right-click a note → **Add divider below**, or right-click empty space in the list. Drag dividers anywhere. Double-click one to give it a label, or leave it as a plain line.
- **Close a grouped note and reopen it later, and it goes back into its group.** A group stays saved while none of its notes are open.
- **Groups follow your notes to your other PC**: names, colours and who's in which group all sync. Where groups sit in the sidebar, which are folded, and dividers are kept per PC, like your open tabs.
- Groups are separate from tags: tagging a note never moves it into a group.
- Settings → Layout → Note colours → **Groups**: *Tinted* (default) or *Outline only*.
- Right-click menus can now have submenus, and very long menus scroll instead of running off the screen.
- Sync: update Scratch on both PCs. Until the other PC has 0.11, it shows "update this PC" instead of syncing.

## 0.10.4 — 2026-11-27

- **Fixed: the Library and tags showed nothing** unless a note had been saved with Ctrl+S, so tags added from the toolbar seemed to do nothing. The Library now lists **all your notes** (open or closed, tagged or not), and clicking a tag shows every note with it. Only Archive and Trash stay separate. To see just notes saved to the Library, pick *Saved to Library only* in the Library's filter.
- Smart collections saved earlier now include all notes too.

## 0.10.3 — 2026-11-27

- **What's new** inside Scratch: the full list of changes, newest first, with your installed version marked. Open it from Settings → System → Updates → **What's new in Scratch**, or type *What's new* in the command palette. It's built into the app, so it works offline.

## 0.10.2 — 2026-11-27

- **No more accidental archiving**: Archive and Trash on tabs and sidebar notes now appear after you rest the mouse there for a moment, and can't be clicked before that. A quick click always opens the tab.
- Tabs with short titles are wider (at least 170 px), so the title stays visible and clickable next to those buttons.

## 0.10.1 — 2026-11-27

- **Coloured notes in the sidebar** can now be tinted like the tabs: Settings → Layout → Note colours → Sidebar: **Tinted** or **Icon only** (the previous look, still the default). Tabs keep their own choice.

## 0.10.0 — 2026-11-27

Line numbers on any note. Database schema 5 (adds the per-note setting; previous file kept as `notes.pre-v5.bak`).

- **Line numbers per note**: the **#** button in the toolbar turns them on or off for that note. Right-click its tab or use the command palette for the same thing. The choice is saved with the note and syncs to your other PCs.
- **Rich-text notes can be numbered too**: each paragraph, heading, list item, checklist item, quote, code block and table counts as one row. Wrapped text keeps one number, like Notepad++ with word wrap on.
- **Defaults** in Settings → Editor → Line numbers: one for rich-text notes (off to start) and one for plain-text notes (on, as before).
- Sync: update Scratch on both PCs. Until the other PC has 0.10, it shows "update this PC" instead of syncing.

## 0.9.0 — 2026-11-27

**Scratch Web Clipper**: send things from your browser to Scratch.

- In Brave, Chrome, Edge or Firefox: highlight text and right-click → **Send to Scratch**; right-click an image → **Save image to Scratch**; right-click a link → **Send link to Scratch**; or right-click the page → **Send page link to Scratch**. **Alt+Shift+S** sends the selection too, and the toolbar button has the same options.
- Each clip opens as a **new tab named after the page**, without taking you away from what you're doing. Headings, lists, bold, links and images come along. Images are saved into Scratch (not linked), and a line at the bottom links back to the page with the date.
- Scratch doesn't need to be open: clipping starts it quietly in the tray. If anything gets in the way, clips wait safely and arrive the next time Scratch runs.
- Setup: Settings → System → **Web clipper** shows the extension's folder and the steps for each browser (it's loaded as an unpacked extension).

## 0.8.4 — 2026-11-27

- **Counts in the sidebar** can be turned off (Settings → Layout → Sidebar). The numbers beside Open, Library, Trash and the rest go away; each list still shows its total next to its title when you open it.
- The sidebar section that holds Library, Tags, Archive and Trash is now called **Notes**, so it no longer reads "Library" twice.

## 0.8.3 — 2026-11-27

Tags on the note, and quicker tidying.

- **Tag a note right where it is**: the **tag button** in the toolbar (next to version history), or right-click a tab or sidebar note → **Tags…**, opens a tag box under the toolbar. Type and press Enter; your existing tags are suggested as you type. Click into the note, press Esc or **Done** when finished. No need to save to the Library first. The palette has *Edit tags* too.
- **Archive · Trash · Close** on every tab and sidebar note: hover and the Archive and Trash buttons appear beside the X. Both have Undo. Turn the extra two off in Settings → Layout.
- Tabs are a bit wider, and when they don't all fit, **◀ ▶ buttons** appear at the ends of the tab bar (the mouse wheel scrolls them too).
- **Select all** at the top of every note list (Library, Inbox, Recently closed, Archive, Trash, search, collections). It selects everything the current filter shows.

## 0.8.2 — 2026-11-27

Fewer things you didn't ask for.

- **Archive button** next to the close button on tabs and in the sidebar's open-notes list: one click puts the note in the Archive and closes it (Undo in the message that follows). It's there when you hover; turn it off in Settings → Layout.
- **Turn off what you don't use** (Settings → Layout → Sidebar):
  - **Today's scratchpad**: off removes it from the sidebar, the + menu, the tray menu, the command palette and Ctrl+Shift+D.
  - **Inbox**: off hides the list and its count. Notes you close without saving are still kept, in Recently closed and search.
  - **Recently closed**.
- Selecting notes in the Library, Inbox, Archive and Trash lists is easier: the whole area around the checkbox selects, so a near-miss no longer opens the note instead.

## 0.8.1 — 2026-11-27

Google Drive setup fixes.

- Choosing **Google Drive** in Settings → Sync no longer jumps back to *This PC only* while you're filling in the Client ID and secret.
- Sync errors now say what Google actually objected to and how to fix it, instead of a general "refused access (403)". For example, if Drive access wasn't ticked on Google's sign-in page, or the Drive API is off in the Cloud project the client belongs to.
- Connecting now checks straight away that Google Drive access was allowed.
- After **Disconnect**, the Google Drive form stays open so you can connect again in one click.

## 0.8.0 — 2026-11-27

In-app updates.

- **Updates from inside Scratch**: it checks for a new version when it starts and every few hours. When one is out, an **Update** button appears in the title bar with what's new; **Install and restart** saves everything, installs, and reopens Scratch in a few seconds. Nothing installs without your click.
- Settings → System → **Updates**: your version, *Check now*, and a switch for automatic checks. Also in the command palette (*Check for updates*).
- Every update is signed and checked before it installs, so only real Scratch releases can be installed this way.
- Your notes, settings and backups are untouched by updates (they live in your AppData folder, not the program folder).

## 0.7.0 — 2026-11-27

Polish.

- **Command palette** (**Ctrl+Shift+P** or **Ctrl+K**): run anything by typing part of its name: new notes, templates, views, this-note actions, themes and light/dark, layout toggles, sync, backup, switch library. Accents don't matter ("rose" finds Rosé Pine).
- **Smart collections**: in the Library, filter by tags, type, images or text, then *Save as collection*. Collections sit in the sidebar with a live count and update as notes change. Rename or delete from their right-click menu.
- **Nested tags**: name a tag `FFXIV/Dyes` and filtering by `FFXIV` includes it. The Tags view shows the hierarchy.
- **Templates**: right-click a tab → *Save as template*, then create notes from the **+** menu next to the tabs or the palette. `{{date}}`, `{{time}}` and `{{weekday}}` are filled in using your timestamp formats. Manage them in Settings → Editor.
- **Split view**: right-click a tab → *Open in split view* to edit two notes side by side. Swap them or close the split from its header.
- **Custom colours**: Settings → Appearance → Custom colours fine-tunes the gradient, window, sidebar, page and text colours of the current theme, kept separately for dark and light, with a one-click reset.
- **Faster with big libraries** (2,000 notes, 50 images, 40 open tabs): opening the Library went from 496 ms to 231 ms and filtering while you type from 242 ms to 50 ms. Long lists render in chunks as you scroll.
- Toolbars that don't fit (split view, portrait windows) scroll sideways with the mouse wheel.

## 0.6.0 — 2026-11-27

Sync and separate libraries. Database schema 4 (adds sync clocks; previous file kept as `notes.pre-v4.bak`).

- **Sync between PCs** (Settings → Sync), per library: through **a folder** (Proton Drive, OneDrive, NAS…) or **Google Drive** (see GOOGLE_DRIVE_SETUP.md). Each PC writes only its own file; the database is never synced.
- Titles, tags, pins/colours and status merge independently; text edits made on both PCs before syncing are **both kept** (conflict copy + *Compare / Use this version / Keep original*). Text replaced by sync is saved in version history first. Permanent deletes travel, but never erase a later edit.
- Images and attachments sync, verified by their content hash.
- Saves from an editor that missed a newer version (e.g. sync arrived mid-typing) become a conflict copy instead of overwriting.
- **Libraries**: click the library chip in the sidebar to switch, create (e.g. Work) or rename. Each has its own notes, attachments, sync setting and backups; new libraries are local-only until you choose otherwise.
- Status bar shows the library and sync state; click to sync now.

## 0.5.0 — 2026-11-26

Windows integration.

- **Quick capture**: press **Ctrl+Shift+Space** anywhere (even in a game) for a small always-on-top note on the monitor your mouse is on. Type or paste (screenshots too); it saves as you go. **Esc** saves and returns you to what you were doing, and the note appears as a tab in Scratch; **Ctrl+Enter** opens it in Scratch. Empty captures leave nothing behind. The window is pre-loaded so it appears instantly.
- **Tray icon**: Open, New note, Quick capture, New note from clipboard, Append clipboard to today's note, Today's scratchpad, Reopen last closed, Settings, Exit. Left-click opens Scratch.
- **Close / minimise to tray**: the first time you close the window Scratch asks whether to keep running in the tray (needed for the hotkey) or quit; change it later in Settings → System. Exit from the tray saves everything first.
- **Start with Windows** (starts quietly in the tray).
- **Today's scratchpad** (Ctrl+Shift+D, sidebar *Today*, tray): one note per day with the date as its heading, tagged *Daily*; only created when you ask for it.
- **Timestamps**: Alt+Shift+D inserts the date, Alt+Shift+T the time, or use the clock in the toolbar; formats are configurable (November 26, 2026 · 2026-11-26 · 11/26/2026 · Thu, Nov 26; 2:34 PM or 14:34).
- **New note from clipboard** and **Append clipboard to today's note** (text or a copied picture), read natively so they work from the tray.
- Settings → System: shortcut recorder, enable/disable the hotkey, try it, startup, close and minimise behaviour, timestamp formats.
- Second launch focuses the running Scratch (as before), now including when it's hidden in the tray.

## 0.4.0 — 2026-11-26

Backups and data ownership.

- **Backups** (Settings → Data): one zip with a consistent database snapshot (notes, tags, every saved version), all attachments, settings, and a manifest of SHA-256 checksums. Every backup is re-read and checked after writing.
- **Automatic backups**: daily by default (off / 6 h / daily / weekly), only when something changed, newest 14 kept (7–60). Manual and safety backups are never pruned. Backup folder can be moved, e.g. to another drive or a synced folder.
- **Restore** from the recent list or any backup file: shows what's in it, backs up the current library first, swaps safely (rolls back if anything fails), and reloads.
- **Export all notes as files**: `Library/`, `Inbox/`, `Archive/` folders; rich notes as Markdown with front matter (title, tags, dates), plain notes as text; attachments in `_attachments/` with working relative links. Trash is not exported.
- **Attachment storage check** and cleanup of files no note, trashed note or saved version uses (files from the last 24 h are never touched).
- **Web images in pastes**: they still arrive as links, and a *Download them* button fetches them into the note on request (images only, 25 MB limit).
- **Copying a selection with images** now carries the actual pictures to other apps; a single copied image is also offered as PNG.

## 0.3.0 — 2026-11-26

Editing. Database schema 3 (adds a per-note syntax mode); the previous file is kept as `notes.pre-v3.bak`.

- **Plain-text notes now use CodeMirror**: line numbers, word wrap, tab indentation, active-line highlight, and optional syntax colouring (Markdown, JSON, JavaScript/TypeScript, Python, CSS, HTML) chosen per note.
- **Find & Replace** (Ctrl+F / Ctrl+H) in both rich and plain notes: match count, next/previous, match case, whole word, regular expressions with `$1` groups; Replace All is one undo step.
- **Convert between rich and plain text** (toolbar switch or right-click). Always saves a version first; asks before dropping formatting, and offers to turn Markdown into formatting when going back to rich.
- **Copy a whole note** with formatting (images included), as Markdown, or as plain text.
- **Table controls** appear in the toolbar inside a table (rows, columns, header, delete).
- **File attachments**: paste, drop or attach (paperclip) PDFs, zips, documents and more; shown as cards with Open and Save as… Programs and scripts are never opened from a note.
- **Images**: right-click to view full size, copy, save as, or remove. Files can now be dropped from Explorer.
- Ctrl+click opens links (web and email only).
- Editor settings: Markdown shortcuts, spellcheck, paste as plain text by default, line numbers, word wrap, tab width.

## 0.2.0 — 2026-11-26

Library, search and version history. Opening this version upgrades the database (schema 2); a copy of the old one is kept as `notes.pre-v2.bak`.

- **Save to Library** (Ctrl+S) with optional title and tags; *Save & close*. Status chip in the status bar.
- Sidebar: Inbox (closed scratchpads), Library, Recently closed, Tags, Archive, Trash, with counts.
- Library view: filter, sort, tag filters with All/Any, rich/plain and has-images filters, multi-select bulk actions.
- Tags: autocomplete, colours, rename (renaming onto an existing tag merges), delete without touching notes; tag strip on tagged notes.
- **Search** (Ctrl+Shift+F): full-text over titles, text and tags, word prefixes, highlighted matches, optional Archive/Trash; opening a result selects the match.
- **Archive** and **Trash** with one-click Undo, restore to where the note came from, Delete forever and Empty Trash (both confirmed), optional auto-delete after 30/60/90 days (off by default).
- **Version history** (Ctrl+Shift+H or toolbar clock): automatic snapshots after a break, every 10 minutes while editing and before big deletions; tiered retention; *Save version now* and named versions; preview and line-by-line compare; **Restore as new note** or **Replace current** (snapshots first; Ctrl+Z undoes).
- Undo depth raised to 1,000 steps.
- Fixed: reopening version history could not re-select the same version.

## 0.1.0 — 2026-11-26

First usable build.

- Tabs and sidebar list of open notes, in sync; drag to reorder, pin, colour, rename, middle-click close, double-click empty space for a new note.
- Rich-text editor with Markdown shortcuts, checklists, tables, colours, highlights, links, code; plain-text notes.
- Screenshots and image files paste/drop straight in, stored once as files, resizable.
- Local SQLite storage with autosave, crash safety, session and window restore, recently closed (Ctrl+Shift+T), automatic revision snapshots.
- Save a copy as .txt, .md (with images) or self-contained .html; open .txt/.md as notes; Notepad++ session import.
- Settings: 9 themes × dark/light, accent gradients, gradient/plain sidebar, title bar and status bar, pure black, tinted or icon tab colours, show/hide tab bar, sidebar, toolbar and status bar, default note type, text size.
- Hex colour swatches with click-to-copy.
- Quick switcher (Ctrl+P) over all notes.
