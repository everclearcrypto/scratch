# SCRATCH — Personal Scratchpad & Note Management Application

## 1. Project overview

I want to build a custom Windows desktop application tentatively named **Scratch**.

Scratch is a lightweight, incredibly fast, tab-based scratchpad and personal note management application that combines the best aspects of Notepad++, Notion, Obsidian, and modern rich-text editors without becoming unnecessarily complicated.

This is primarily an application for my own personal use, although I want it built with enough quality and architectural integrity that it could eventually be distributed publicly.

I recently built another custom application called Stash, which replaces Toby for browser tab management and synchronizes between my two Windows computers, Odin and Bahamut. Scratch should ideally become another application in my personal software ecosystem.

### The problem

I currently use Notepad++ extensively, but not primarily for programming.

I use it because I can:

- Open the application instantly.
- Create a new tab and immediately begin typing.
- Quickly paste information from my clipboard.
- Keep dozens of temporary notes open.
- Close the application without losing any of those notes.
- Navigate between notes using both horizontal tabs and a vertical sidebar.
- Save important notes to actual files and close them when I no longer need them open.

However, Notepad++ is fundamentally a plain-text editor. I frequently wish I could paste screenshots, images, formatted text, hyperlinks, tables, checklists, and other rich content directly into my notes.

I have considered applications like Notion, but they feel far too heavy for this workflow. I don't want to navigate a workspace, create a page, choose a location, name something, or deal with complex block-based interfaces simply to jot down a thought.

Scratch should solve this problem.

### Core product philosophy

**Creating a note should never require a decision.**

I should be able to open Scratch, create a new tab, and begin typing immediately.

No mandatory title.

No mandatory category.

No mandatory folder.

No mandatory tags.

No save dialog.

No templates.

No setup process.

Everything should be automatically and reliably saved in the background. Organization should always be available but never required.

The application should have three conceptual layers:

1. **Capture:** Immediately record information with virtually zero friction.
2. **Work:** Edit, reference, and navigate currently active notes.
3. **Organize:** Preserve, categorize, search, and retrieve information worth keeping.

The application should remain useful even if I never create a single tag or manually organize a single note.

---

## 2. Application architecture and technology

Before implementing the application, evaluate the most appropriate technology stack for a lightweight Windows desktop application with a modern rich-text editor.

Potential technologies worth evaluating include:

- Tauri
- Electron
- React
- TypeScript
- TipTap / ProseMirror
- Lexical
- CodeMirror or Monaco for plain-text editing
- SQLite for local storage and indexing

These are suggestions, not mandatory requirements. Choose technologies based on reliability, performance, maintainability, Windows integration, and the quality of the editing experience.

I care more about the application being fast, reliable, and pleasant to use than I do about using a particular framework.

Key architectural principles:

- Local-first functionality.
- Full offline functionality.
- No mandatory cloud services.
- No subscription dependencies.
- No required external APIs.
- Modular, maintainable architecture.
- Clear separation between the editor, user interface, persistence, search, import/export, and synchronization.
- Reliable handling of large numbers of notes and embedded images.
- Graceful recovery from crashes, interrupted writes, and unexpected shutdowns.
- Ability to add functionality later without rewriting the entire application.
- User ownership of all stored information.
- No analytics or telemetry by default.

Investigate the architecture and synchronization mechanism used in my existing Stash application if its source code is available. Reuse relevant approaches where appropriate, but do not assume browser extension storage or synchronization methods are automatically suitable for a desktop note-taking application.

Do not require a cloud account simply to start using Scratch.

---

## 3. Main application interface

The interface should be visually polished, modern, compact, and desktop-oriented.

Imagine a combination of:

- Notepad++'s convenient document navigation.
- A modern dark-mode desktop application.
- A lightweight rich-text document editor.
- A simple personal library.

The application should not resemble a large enterprise productivity platform or a web application awkwardly placed inside a desktop window.

### General layout

The primary application window should contain:

- A top application/menu bar.
- A resizable vertical sidebar on the left.
- Horizontal document tabs across the top of the editor.
- A compact, unobtrusive formatting toolbar.
- A large central editing area.
- An optional note metadata or tags area.
- A compact bottom status bar.

The editor should occupy as much available screen space as possible.

Avoid unnecessary panels, excessive padding, enormous buttons, oversized headers, and wasted whitespace.

### Visual design

Prioritize an attractive dark theme.

The default aesthetic should be:

- Dark charcoal backgrounds.
- Subtle separation between panels.
- Soft, muted accent colors.
- Highly readable typography.
- Clear active and inactive tab states.
- Minimal visual noise.
- Small, purposeful icons.
- Subtle hover effects.
- Compact desktop-appropriate controls.

Also support:

- Light mode.
- System theme detection.
- Customizable accent color.
- Adjustable editor font and font size.
- Adjustable interface density.
- Configurable line spacing.
- A distraction-free or focus mode.

Avoid excessive gradients, glassmorphism, animations, or decorative UI elements that detract from the purpose of the application.

---

## 4. Dual document navigation — essential feature

One of my favorite features in Notepad++ is having BOTH horizontal tabs and a vertical document list.

Scratch must support both simultaneously.

Do not treat these as interchangeable features or force me to choose between them.

### Horizontal tabs

The top tab bar should display currently open notes.

Features should include:

- A plus button to create a new note.
- Close buttons on tabs.
- Drag-and-drop tab reordering.
- Middle-click to close.
- Right-click context menus.
- Clear active tab highlighting.
- Horizontal scrolling or an overflow menu when many tabs are open.
- Optional tab pinning.
- Optional tab colors.
- Tooltips showing the full note title when truncated.
- A visual distinction between unnamed scratchpads and deliberately saved notes.

Tabs should remain compact.

### Vertical open-note sidebar

The left sidebar should also display a vertical list of all currently open notes.

This is extremely important because vertical lists are much easier to scan when many notes are open.

The list should:

- Mirror the currently open horizontal tabs.
- Highlight the active note.
- Allow clicking a note to activate it.
- Support drag-and-drop reordering.
- Support right-click context menus.
- Display longer note titles than the horizontal tab bar.
- Support optional icons, colors, and pinned states.
- Allow individual notes to be closed.
- Remain usable with dozens of open notes.

Reordering notes in either location should update the order in both locations.

The sidebar must be resizable and collapsible.

Both navigation systems should be visible by default.

### Tab context menu

Include appropriate actions such as:

- Rename
- Save to Library
- Save As
- Add or edit tags
- Pin / Unpin
- Set tab color
- Duplicate note
- Copy note contents
- Copy note as Markdown
- Close tab
- Close other tabs
- Close tabs to the right
- Close all tabs
- Archive note
- Move to Trash

Destructive actions must behave predictably and should never silently result in data loss.

---

## 5. Note lifecycle and persistence

This is one of the most important aspects of the application.

Scratch should distinguish between a note's content, its organizational status, and whether it is currently open.

A note being closed must not mean that it has been deleted or archived.

### Scratchpads

When I create a new note, it should initially exist as a scratchpad.

A scratchpad:

- Is automatically persisted immediately.
- Does not require a filename.
- Does not require a title.
- Does not require tags.
- Appears in the open tab bar and sidebar.
- Can remain open indefinitely.
- Survives application closure, crashes, and Windows restarts.
- Can later become a deliberately saved library note.

A new scratchpad may initially be named Untitled, Untitled 2, Untitled 3, etc.

Optionally use the first meaningful line of text to generate an automatic display title.

Automatic titles should never modify the actual contents of the note. A manually renamed note should retain its chosen title.

Completely empty, untouched scratchpads may be discarded when closed. Any scratchpad containing meaningful content must be retained unless explicitly deleted.

### Saved library notes

When a scratchpad contains information I want to preserve, I should be able to save it into my permanent note library.

This should be a straightforward action that optionally lets me:

- Rename the note.
- Assign one or more tags.
- Choose a physical file location if desired.
- Close the note after saving.

Include both **Save to Library** and **Save & Close** actions.

Saving to the library does not mean that the note becomes read-only. It remains fully editable whenever reopened.

A note that is saved and closed should disappear from both the open-tab bar and vertical open-note list, but remain accessible in the library.

I should be able to reopen it at any time.

### Closing a note

Closing a note should simply remove it from the active working session.

It should not:

- Delete the note.
- Remove its tags.
- Archive the note.
- Remove it from search.
- Require exporting it.

If an unorganized scratchpad containing content is closed without being explicitly saved to the library, retain it in an accessible Closed Scratchpads or Inbox section.

Provide a Recently Closed list and a shortcut to reopen the most recently closed note.

Never silently discard meaningful content.

### Archived notes

Archiving is a distinct organizational action for information I no longer actively need but may want to reference in the future.

Archived notes should:

- Be hidden from ordinary active library views.
- Remain accessible in a dedicated Archive view.
- Remain searchable when archived results are included.
- Retain all contents, images, attachments, metadata, and tags.
- Be restorable with a single action.

Restoring a note should put it back into its original library context and preserve all its tags.

### Trash

Deleting a note should initially move it to the Trash.

Trash should support:

- Restoring individual notes.
- Permanently deleting individual notes.
- Emptying the Trash.
- Displaying deletion dates.
- Optional automatic retention periods.

Require confirmation before permanent deletion.

### Important distinction

A note's organizational status and open/closed status should be represented independently.

For example, a note could be:

- An open scratchpad.
- A closed scratchpad.
- An open saved library note.
- A closed saved library note.
- An archived note temporarily opened for reference.

Do not design a rigid state machine that prevents sensible combinations.

---

## 6. Rich-text editing experience

The editor must feel like a normal, immediate document editor.

I do not want to click through blocks, create components, or deal with a complicated Notion-style editing system.

When I create a note, the cursor should already be focused inside the editor, and I should be able to start typing immediately.

### Formatting capabilities

Support:

- Bold
- Italics
- Underline
- Strikethrough
- Headings
- Paragraphs
- Bulleted lists
- Numbered lists
- Nested lists
- Checkboxes and checklists
- Blockquotes
- Horizontal dividers
- Hyperlinks
- Inline code
- Code blocks
- Tables
- Text colors
- Highlight colors
- Undo and redo
- Find and replace

The most commonly used formatting options should be accessible from a compact toolbar.

Less common options can be placed in secondary menus.

### Markdown shortcuts

Support common Markdown shortcuts while typing in rich-text mode.

Examples:

- Typing `# ` creates a heading.
- Typing `## ` creates a smaller heading.
- Typing `- ` creates a bullet list.
- Typing `1. ` creates a numbered list.
- Typing `[ ] ` creates a checkbox.
- Typing `> ` creates a blockquote.
- Typing three backticks can create a code block.

These behaviors should be configurable.

Markdown-style formatting should not interfere with plain-text mode or make it difficult to enter literal Markdown syntax when desired.

### Clipboard behavior

Copying and pasting must be exceptionally reliable.

Support:

- Plain text.
- Formatted text copied from websites.
- Formatted text copied from AI applications.
- Content copied from Microsoft Office.
- Tables copied from spreadsheets where possible.
- Hyperlinks.
- Images copied to the clipboard.
- Screenshots.
- Multi-line content with existing indentation.

Ctrl+V should paste content normally, retaining supported formatting.

Ctrl+Shift+V should paste as plain text.

Provide explicit actions for copying:

- With formatting.
- As plain text.
- As Markdown.
- As HTML where useful.

Sanitize imported or pasted HTML. Do not execute scripts or unsafe embedded content from the clipboard.

Copying text out of Scratch and into applications like Slack, ClickUp, Gmail, Discord, and other editors should work naturally.

### Editor quality

Pay particular attention to:

- Correct cursor positioning.
- Text selection behavior.
- Undo and redo reliability.
- Copy and paste reliability.
- Keyboard navigation.
- List indentation.
- Table editing.
- Spellcheck.
- Right-click menus.
- Smooth scrolling.
- Performance with large documents.

Do not underestimate the importance of the editor itself. A beautiful application with a frustrating editor is a failed project.

---

## 7. Images and attachments

The ability to paste images directly into notes is one of the main reasons I want this application.

### Image support

I should be able to:

- Take a screenshot using Windows Snipping Tool.
- Switch to Scratch.
- Press Ctrl+V.
- Immediately see the screenshot embedded within my note.

No file-saving dialog or attachment workflow should be required.

Also support:

- Dragging image files into a note.
- Pasting images copied from browsers.
- Inserting images through a file picker.
- Resizing images visually.
- Copying images back to the clipboard.
- Opening images at full resolution.
- Saving images to external files.
- Removing images from notes.

Preserve original image quality unless I explicitly choose to compress an image.

Resizing an image in the editor should change its displayed dimensions, not destructively alter the original.

### Attachment storage

Store images and attachments reliably using a suitable managed attachment system.

Avoid unnecessarily embedding large Base64 strings into every note record if a better architecture is available.

Consider storing attachments as separate managed files with unique identifiers and references from note documents.

Handle:

- Duplicate filenames.
- Attachment deduplication where practical.
- Missing attachments.
- Safe attachment deletion.
- Attachment backups.
- Attachment synchronization.
- Orphaned attachment cleanup.
- Restoring deleted notes and their attachments.

Never delete an attachment that is still referenced by a note, recovery snapshot, or retained version.

### Other attachments

Eventually support attaching:

- PDF files.
- Documents.
- Spreadsheets.
- Text files.
- ZIP files.
- Other common file types.

These do not all need rich embedded previews in the initial version.

A simple attachment card displaying the filename, file type, and size is sufficient.

Clicking an attachment should open it using an appropriate application, with normal security precautions.

Do not automatically fetch remote website previews or execute active embedded content.

---

## 8. Plain-text mode

Although rich-text editing is a major feature, Scratch must not sacrifice the simplicity of a traditional text editor.

Some notes will contain:

- Raw data.
- AI prompts.
- Logs.
- Transcripts.
- Code.
- JSON.
- Markdown source.
- Configuration files.
- Lists that should remain completely unformatted.

Support a dedicated plain-text editing mode.

Plain-text mode should include:

- Monospace fonts.
- Optional line numbers.
- Word wrap toggle.
- Search and replace.
- Preservation of whitespace and indentation.
- UTF-8 support.
- Optional syntax highlighting.
- Tab indentation.
- Large text file handling.

Allow me to configure the default mode for new notes.

Consider a dropdown or split new-note button for creating:

- Rich-text note.
- Plain-text note.
- Markdown-source note.

Switching from rich text to plain text must not silently destroy formatting, images, or attachments.

If converting a document would be destructive, offer to create a plain-text copy or retain the original rich document.

---

## 9. Library and organization

Scratch should include a persistent library of notes that I deliberately want to retain.

However, the application should never require organization before capturing information.

### Sidebar views

The left sidebar should provide easy access to:

- Open Notes
- Library
- Inbox / Closed Scratchpads
- Recent Notes
- Recently Closed
- Pinned Notes
- Tags
- Smart Collections
- Archive
- Trash

The sidebar design should prioritize the Open Notes view because that is where I expect to spend most of my time.

Consider allowing the Open Notes list and Library navigation to exist as independently collapsible sections, or provide a compact switch between Open Notes and Library.

The interface should make it easy to find saved notes without cluttering my active workspace.

### Library view

The library should support:

- Searching saved notes.
- Sorting by title.
- Sorting by creation date.
- Sorting by last modified date.
- Sorting by last opened date.
- Filtering by tags.
- Filtering by note type.
- Filtering by presence of attachments.
- Optional previews or excerpts.
- Multi-selection.
- Bulk tagging.
- Bulk archiving.
- Bulk deletion with recovery.

Clicking or double-clicking a saved note should reopen it as a regular tab.

If the note is already open, activate the existing tab instead of creating a duplicate.

### Tags

I generally prefer tags over traditional folder hierarchies.

A single note should support multiple tags.

For example, a note about a custom FFXIV submarine plugin might have these tags:

- FFXIV
- Submarines
- SubLedger
- Vibe Coding
- Reference

The same note should be accessible under all relevant tags without duplicating the underlying document.

Tag functionality should include:

- Creating tags.
- Renaming tags.
- Deleting tags without deleting their associated notes.
- Assigning multiple tags to a note.
- Removing tags from a note.
- Custom tag colors.
- Autocomplete when tagging.
- Recently used tags.
- Bulk tag management.
- Filtering by one or multiple tags.
- Optional nested tags if implemented cleanly.

Support filtering by both AND and OR conditions.

For example:

- FFXIV AND Reference.
- FFXIV OR Gaming.

Tags should be metadata and should not be inserted into the note body unless explicitly requested.

### Smart Collections

Smart Collections are optional saved filters that behave like dynamic folders.

Examples:

- All notes tagged FFXIV.
- All notes tagged both FFXIV and Reference.
- All work-related notes modified within the past seven days.
- All notes containing images.
- All untagged saved notes.
- All notes containing unfinished checklists.

The collection should update automatically as notes change.

These provide the convenience of folders without requiring each note to belong to exactly one location.

### Physical folders

Although tags should be the primary organizational system inside Scratch, I also want the ability to save individual notes as actual files into normal Windows folders.

For example, I might want to save a particular FFXIV guide into a folder on my computer.

Support both the managed library and traditional filesystem workflows.

Clearly distinguish between:

- Saving a note into the internal Scratch library.
- Exporting a standalone copy to an external file.
- Opening and editing an existing external file.

Do not silently create multiple competing versions of the same note.

If externally linked files are supported, clearly indicate their linked status and handle external modifications safely.

---

## 10. File formats and data ownership

One of my biggest priorities is avoiding vendor lock-in — even if the vendor is technically myself.

I do not want to discover in five years that all of my notes are trapped inside an undocumented proprietary database.

### Internal storage

Choose a reliable internal document representation that supports:

- Rich text.
- Images.
- Attachments.
- Tables.
- Metadata.
- Tags.
- Stable note identifiers.
- Version history.
- Search indexing.

A structured editor document format combined with a local SQLite database and managed attachment files may be appropriate.

Evaluate this architecture before implementation.

Each note should have a stable unique identifier independent of its display title or physical filename.

Potential metadata includes:

- Unique ID
- Title
- Document format
- Content
- Creation timestamp
- Last modified timestamp
- Last opened timestamp
- Organizational status
- Tags
- Pinned status
- Tab color
- Attachment references
- Revision information
- Synchronization information

Use schema versioning and migrations so future application updates do not break existing notes.

### Import formats

Prioritize importing:

- TXT
- MD
- HTML
- Scratch's native backup or interchange format

Consider supporting:

- RTF
- DOCX
- Bulk folder imports

I would particularly like to be able to import existing Notepad++ text documents.

For bulk imports, preserve filenames as titles and optionally convert source folder names into tags.

### Export formats

Support individual note exports in:

**Plain text (.txt)**

Traditional plain text without formatting or embedded images.

**Markdown (.md)**

Standard, human-readable Markdown suitable for opening in other editors or supplying to AI applications.

When Markdown references images or attachments, export them alongside the document using portable relative paths. Offer a ZIP option for convenient transfer.

**HTML (.html)**

A standalone, visually readable document that opens in any modern browser.

Where appropriate, offer a self-contained HTML export with embedded images.

**Scratch native interchange format**

A documented structured format capable of preserving the full note, rich-text content, metadata, tags, images, and attachments.

Consider a ZIP-based format or bundle where useful.

### Full library export

Provide a full library export that includes:

- Every note.
- Every attachment.
- All tags.
- Metadata.
- Organizational states.
- Relevant version history.
- Application schema version.

Also provide a human-readable bulk export organized into files so users can access their notes independently of Scratch.

A full backup must be restorable into a fresh installation of the application.

---

## 11. Automatic saving and crash recovery

Automatic saving is absolutely non-negotiable.

I should never worry about whether I remembered to save my notes.

The application should:

- Automatically persist new notes.
- Automatically save content changes.
- Save titles, tags, and other metadata.
- Save tab order and open-note state.
- Save cursor and scroll positions where practical.
- Survive application crashes.
- Survive Windows restarts.
- Recover from unexpected shutdowns.
- Clearly report actual write failures.

Use an appropriate combination of debounced persistence, reliable transactions, and recovery mechanisms.

Balance disk activity with minimizing the potential loss of recently typed content.

Do not rely exclusively on saving when the application exits.

A subtle status indicator may display:

- Saving...
- Saved locally
- Syncing...
- Sync complete
- Offline
- Save failed
- Sync conflict

Do not display modal confirmation dialogs for normal automatic saving.

If a save fails, make the failure obvious and retain the unsaved content for recovery.

### Session restoration

When I reopen Scratch, restore:

- Previously open notes.
- Horizontal tab order.
- Vertical sidebar order.
- Previously active note.
- Unnamed scratchpads.
- Pinned tabs.
- Tab colors.
- Window position and size.
- Sidebar width.
- Sidebar visibility.
- Relevant editor view state.
- Scroll and cursor position where practical.

The experience should closely resemble reopening Notepad++ and finding everything exactly where I left it.

### Version history

Implement basic note revision history or periodic recovery snapshots.

Allow me to:

- View previous versions.
- See when versions were created.
- Restore an earlier version.
- Recover accidentally overwritten text.
- Preserve the current version when restoring an older one.

Version history does not need to be as sophisticated as Git.

It simply needs to protect me from common mistakes.

Provide a reasonable, configurable retention policy to prevent unlimited storage growth.

### Automatic backups

Support automatic local backups.

Include:

- Configurable backup location.
- Configurable backup frequency.
- Configurable backup retention.
- Manual backup creation.
- Restore functionality.
- Backup integrity validation where practical.

Synchronization is not a replacement for backups.

---

## 12. Global quick capture

One particularly appealing feature is the ability to create a quick note without navigating the main application.

Scratch should support a system-wide quick-capture window.

For example, pressing a configurable keyboard shortcut such as Ctrl+Shift+Space could open a small floating editor above the currently active application.

The quick-capture window should:

- Open extremely quickly.
- Automatically focus the editor.
- Allow immediate typing.
- Accept pasted text.
- Accept pasted screenshots.
- Support basic rich-text formatting.
- Automatically save changes.
- Close using Escape.
- Optionally expand into the main Scratch window.
- Create a regular scratchpad accessible later.

I do not frequently use complicated keyboard shortcuts, so this functionality should also be accessible through the Windows system tray.

Possible quick-capture actions:

- Create new scratchpad.
- Create new plain-text scratchpad.
- Create note from clipboard.
- Append clipboard contents to an existing note.
- Open today's daily scratchpad.

The application should not continuously monitor or record my clipboard.

Clipboard actions should occur only when I explicitly invoke them.

### Always-on-top mode

Support an optional always-on-top editing window.

This could be useful when taking notes during a meeting, playing a game, or watching a video.

Allow the user to toggle always-on-top easily.

Consider supporting a compact floating note mode for existing notes as well as new quick captures.

---

## 13. Windows integration

Scratch should behave like a proper Windows desktop application.

Support:

- Normal Windows installation.
- Start menu shortcut.
- Desktop shortcut where desired.
- Windows taskbar integration.
- System tray icon.
- Configurable launch at Windows startup.
- Configurable minimize-to-tray behavior.
- Configurable close-to-tray behavior.
- High-DPI displays.
- Multiple monitors.
- Appropriate window sizing and position restoration.
- Native clipboard integration.
- Drag and drop from Windows Explorer.
- Native file-open and save dialogs.
- Standard Windows keyboard shortcuts.

Closing the window and exiting the application entirely should be clearly distinguishable if close-to-tray is enabled.

The system tray menu could include:

- Open Scratch
- New Note
- Quick Capture
- New Note from Clipboard
- Today's Scratchpad
- Recently Closed
- Settings
- Exit

Keep background CPU and memory usage low.

The application should not significantly impact gaming performance or other desktop activities.

---

## 14. Search

Search is critical because I should be able to capture information without worrying about how to organize it.

### Search within a note

Support standard Find and Replace functionality:

- Find next.
- Find previous.
- Highlight matches.
- Replace one.
- Replace all.
- Case sensitivity.
- Whole-word matching.
- Optional regular expressions in appropriate editing modes.

### Global search

Provide a fast global search across all relevant notes.

Search should include:

- Note titles.
- Full note contents.
- Tags.
- Attachment filenames.
- Optional metadata.

Search should work across:

- Currently open notes.
- Closed scratchpads.
- Saved library notes.
- Archived notes when enabled.

Exclude Trash by default, with an option to search it explicitly.

Results should display:

- Note title.
- Matching text excerpt.
- Relevant tags.
- Last modified date.
- Note status.

Clicking a result should open the note and ideally navigate directly to the matching content.

Use an appropriate local full-text indexing system.

Search should remain responsive even when the library contains thousands of notes.

Search filters should be available but not required for basic searches.

A simple search field that immediately starts returning results is the priority.

---

## 15. Additional productivity features

The following features would improve the application but should not compromise the core experience.

### Daily scratchpad

Provide an optional daily scratchpad.

Clicking a button should open or create a note for the current calendar date.

The daily scratchpad could serve as a running record of:

- Meeting notes.
- Random thoughts.
- Reminders.
- Interesting information.
- Things to follow up on.

Do not automatically create empty daily notes simply because a new day has begun.

### Timestamp insertion

Allow inserting the current local date or time using a shortcut or context-menu action.

Useful formats could include:

- 2:34 PM
- 14:34
- November 26, 2026
- 2026-11-26
- 2026-11-26 14:34

Make the preferred format configurable.

### Split-pane editing

Eventually support viewing two notes side by side.

Useful for:

- Comparing documents.
- Referencing notes while writing new ones.
- Copying information between notes.
- Viewing reference material during meetings.

### Note duplication

Provide a simple Duplicate Note action.

Duplicate content, formatting, tags, and attachment references safely.

### Templates

Allow optional user-created templates in a later version.

Templates should never become part of the mandatory new-note workflow.

### Status bar

Potential status-bar information:

- Character count.
- Word count.
- Line count.
- Current editor mode.
- Cursor position in plain-text mode.
- Save status.
- Sync status.
- Current library.

Make status-bar items configurable where useful.

### Command palette

Consider a searchable command palette for quickly performing application actions.

For example:

- New note
- Find note
- Save to Library
- Add tag
- Export Markdown
- Switch theme
- Open today's scratchpad

This is optional and should not replace normal visible controls.

---

## 16. Synchronization between computers

I have two primary Windows computers named Odin and Bahamut.

I would ideally like my personal Scratch notes to synchronize between both computers, similar to my existing Stash application.

However, synchronization must be designed carefully because notes can contain attachments, large amounts of text, and conflicting edits.

### Local-first design

Every computer must maintain a functional local copy of its relevant notes.

I should be able to:

- Use Scratch while offline.
- Create and edit notes while offline.
- Reconnect later and synchronize changes.
- Access my data without the synchronization service being available.

Cloud connectivity must not be required for normal editing.

### Synchronization options

Investigate the synchronization method used by Stash if available.

Also evaluate other suitable approaches, such as:

- A user-selected synchronization folder.
- An existing cloud storage provider.
- A lightweight synchronization backend.
- File-based synchronization with stable note identifiers and revisions.

Prefer an approach that requires little ongoing maintenance and no unnecessary subscription.

Do not simply place an actively written SQLite database inside a cloud synchronization folder and assume it will synchronize safely across multiple computers.

If SQLite is used for local storage, synchronize appropriate document records, attachments, manifests, or change sets rather than relying on unsafe concurrent database-file synchronization.

### Conflict handling

Synchronization must handle:

- The same note being edited on both computers.
- An offline computer reconnecting.
- A note being renamed on one computer.
- A note being deleted on one computer.
- Tag changes.
- Attachment changes.
- Interrupted synchronization.
- Duplicate files.
- Out-of-order updates.

Use stable note IDs, revision metadata, and appropriate deletion markers.

Do not silently overwrite conflicting edits.

If a conflict cannot be resolved safely, preserve both versions and present a clear conflict-resolution interface.

### Workspace synchronization

Consider allowing the user to choose whether synchronization includes:

- Note contents.
- Attachments.
- Tags.
- Library organization.
- Pinned notes.
- Open tabs.
- Tab order.
- Application preferences.

I may want my personal notes available on both computers but different active tabs on each.

Open-tab synchronization should therefore be independently configurable.

### Separate libraries

Support separate libraries or profiles.

For example:

**Personal**

Contains personal projects, FFXIV information, finances, hobbies, reference material, and general scratchpads.

May synchronize between Odin and Bahamut.

**Work**

Contains temporary work-related notes and meeting information.

Should be local-only by default unless the relevant storage and synchronization arrangements are explicitly approved.

Work and personal libraries must have genuinely separate storage and synchronization boundaries, not merely different tags.

Search, quick capture, backups, and exports should respect the selected library and its storage policies.

Make it obvious which library is currently active.

---

## 17. Performance requirements

Scratch should feel extremely responsive.

Performance priorities:

- Fast application startup.
- Near-instant new-note creation.
- Immediate typing responsiveness.
- Fast switching between open notes.
- Fast global search.
- Reliable editing of large notes.
- Efficient image handling.
- Low idle resource usage.
- Smooth navigation with many open tabs.
- No unnecessary background network activity.

Avoid:

- Loading every full note into memory at startup.
- Rendering every open document simultaneously.
- Rebuilding the entire search index on every edit.
- Saving enormous documents unnecessarily on every keystroke.
- Blocking the main interface during imports, backups, or synchronization.
- Heavy animations or visual effects.

Use lazy loading, appropriate indexing, background processing, and caching where they provide meaningful improvements.

Performance should be tested rather than merely assumed.

Target a library containing thousands of notes and potentially hundreds of embedded images without the application becoming frustrating to use.

---

## 18. Privacy and security

Scratch may contain personal, financial, professional, or otherwise sensitive information.

Design around the assumption that the contents of notes may be private.

Requirements:

- Local-first storage.
- No telemetry by default.
- No unexpected external network requests.
- No automatic AI analysis.
- No automatic uploading of note contents.
- No continuous clipboard monitoring.
- No external image or link fetching without appropriate user intent.
- Sanitization of imported HTML and rich-text content.
- Safe handling of external attachments.
- Appropriate separation of personal and work libraries.
- Secure storage of synchronization credentials.
- Clear indication of what is being synchronized and where.

If using a web-based desktop framework, restrict privileged APIs and prevent arbitrary remote content from accessing the local filesystem or native application functionality.

Do not store credentials or secrets directly in source code.

Consider optional encryption in a future version, but do not make unreliable encryption claims. Be explicit about what is and is not encrypted.

---

## 19. Settings

Create a well-organized settings interface.

Possible settings categories:

### General

- Launch at Windows startup.
- Restore previous session.
- Minimize to tray.
- Close to tray.
- Default note type.
- Default library.
- Automatic note titles.

### Appearance

- Theme.
- Accent color.
- Editor font.
- Editor font size.
- Plain-text font.
- Interface density.
- Sidebar width.
- Tab appearance.
- Formatting toolbar visibility.
- Status bar visibility.

### Editor

- Markdown shortcuts.
- Spellcheck.
- Word wrap.
- Line numbers.
- Automatic list continuation.
- Default paste behavior.
- Preferred date and time format.
- Default tab indentation.

### Shortcuts

- New note.
- Close note.
- Save to Library.
- Save & Close.
- Quick capture.
- Global search.
- Reopen closed note.
- Insert timestamp.
- Focus mode.

### Storage and backups

- Storage location.
- Attachment location where appropriate.
- Backup location.
- Backup frequency.
- Retention policy.
- Create backup.
- Restore backup.
- Export entire library.

### Synchronization

- Synchronization enabled or disabled.
- Synchronization provider or location.
- Last successful sync.
- Device identity.
- Workspace synchronization preferences.
- Conflict resolution.
- Library-specific synchronization settings.

Do not expose advanced configuration options unnecessarily.

Use sensible defaults so the application is immediately usable after installation.

---

## 20. Keyboard shortcuts

Implement familiar shortcuts where possible.

Suggested defaults:

- Ctrl+N — New note
- Ctrl+O — Open file
- Ctrl+S — Save to Library or save linked external file
- Ctrl+Shift+S — Save As
- Ctrl+W — Close current tab
- Ctrl+Shift+T — Reopen recently closed tab
- Ctrl+Tab — Next tab
- Ctrl+Shift+Tab — Previous tab
- Ctrl+F — Find within note
- Ctrl+H — Find and replace
- Ctrl+Shift+F — Global search
- Ctrl+B — Bold
- Ctrl+I — Italic
- Ctrl+U — Underline
- Ctrl+Z — Undo
- Ctrl+Y — Redo
- Ctrl+Shift+V — Paste as plain text
- Ctrl+Shift+Space — Global quick capture

These are starting suggestions.

Make important shortcuts configurable and avoid overriding normal editor behaviors in inappropriate contexts.

All important actions should also be accessible through menus, buttons, or context menus. Do not require memorizing keyboard shortcuts.

---

## 21. Branding

The working application name is **Scratch**.

The name reflects the application's core purpose: a digital scratchpad that can become a permanent knowledge library when needed.

The brand should feel:

- Approachable.
- Creative.
- Fast.
- Lightweight.
- Practical.
- Modern.
- Slightly playful without being childish.

Potential visual motifs:

- A notepad.
- Layered pieces of paper.
- A scribbled line.
- A stylized pencil.
- A simple handwritten mark.
- A minimal combination of paper and lightning.

The application icon should be visually recognizable at small sizes, including:

- Windows taskbar.
- System tray.
- Desktop shortcuts.
- Start menu.
- Application title bar.

Avoid a complicated logo with tiny text or excessive detail.

The working name can change later, so avoid unnecessarily coupling the application's storage architecture to its branding.

---

## 22. Development priorities

This is a substantial application. Do not attempt to implement every feature simultaneously.

Build the project in phases, ensuring each phase is stable before introducing unnecessary complexity.

### Phase 1 — Core scratchpad

Highest priority.

Implement:

- Windows desktop application.
- Main application window.
- Dark theme.
- Rich-text editor.
- Horizontal tabs.
- Vertical open-note sidebar.
- Instant new-note creation.
- Clipboard text pasting.
- Clipboard image pasting.
- Local persistence.
- Automatic saving.
- Tab reordering.
- Tab renaming.
- Tab closing.
- Session restoration.

The application should already be useful enough to replace a substantial portion of my Notepad++ workflow after this phase.

### Phase 2 — Note library

Implement:

- Saved notes.
- Save to Library.
- Save & Close.
- Closed scratchpads.
- Reopening saved notes.
- Tags.
- Library browsing.
- Global search.
- Recently Closed.
- Archive.
- Trash.
- Basic note metadata.

### Phase 3 — Editing improvements

Implement:

- Plain-text mode.
- Markdown shortcuts.
- Tables.
- Checklists.
- Image resizing.
- Attachment support.
- Find and replace.
- Improved formatting toolbar.
- Editor preferences.
- Copy and paste improvements.

### Phase 4 — Data ownership and reliability

Implement:

- TXT import/export.
- Markdown import/export.
- HTML import/export.
- Traditional Save As.
- Full library backups.
- Library restore.
- Basic revision history.
- Crash recovery improvements.
- Migration and recovery testing.

Design the persistence layer for backups and recovery from Phase 1, even if the full backup interface arrives here.

### Phase 5 — Quick capture and Windows integration

Implement:

- System tray.
- Global quick-capture shortcut.
- Quick capture from tray.
- Always-on-top mode.
- Startup preferences.
- Daily scratchpad.
- Timestamp insertion.
- Native Windows integration improvements.

### Phase 6 — Synchronization

Implement:

- Odin and Bahamut synchronization.
- Attachment synchronization.
- Conflict detection and preservation.
- Offline support.
- Device identity.
- Separate personal and work libraries.
- Configurable workspace synchronization.

Design with these storage boundaries and synchronization requirements in mind from the beginning, even though full implementation occurs later.

### Phase 7 — Advanced organization and polish

Implement as appropriate:

- Smart Collections.
- Advanced tag filtering.
- Bulk operations.
- Split-pane editing.
- Optional templates.
- Command palette.
- Custom themes.
- Additional performance improvements.
- Installer and distribution improvements.

---

## 23. Acceptance tests

The application should be tested against real workflows rather than merely checking that individual buttons exist.

### Test 1 — Instant meeting notes

1. Open Scratch.
2. Click the new-note button.
3. Immediately start typing.
4. Paste a screenshot.
5. Continue typing beneath the screenshot.
6. Close the application.
7. Reopen it.
8. Verify that the note, image, formatting, and tab state are intact.

### Test 2 — Active workspace

1. Create 20 separate notes.
2. Rename several of them.
3. Reorder notes through the horizontal tab bar.
4. Verify that the vertical sidebar reflects the new order.
5. Reorder notes through the sidebar.
6. Verify that the horizontal tabs reflect the new order.
7. Restart Scratch.
8. Verify that the workspace is restored correctly.

### Test 3 — Save and close

1. Create a note about FFXIV.
2. Add text, images, and hyperlinks.
3. Assign FFXIV and Reference tags.
4. Save the note to the library and close it.
5. Verify that the tab and open-sidebar entry disappear.
6. Search for the note.
7. Reopen it.
8. Verify that all formatting, attachments, tags, and metadata remain intact.

### Test 4 — Archive and restore

1. Archive a saved note containing multiple tags.
2. Verify that it disappears from ordinary library views.
3. Locate it in the Archive.
4. Restore it.
5. Verify that it reappears under all original tags.
6. Verify that its contents and metadata are unchanged.

### Test 5 — Accidental closure

1. Create an unnamed scratchpad.
2. Enter meaningful text.
3. Close the tab without deliberately saving it to the library.
4. Reopen it using Recently Closed.
5. Verify that no information was lost.

### Test 6 — Crash recovery

1. Create and modify multiple notes.
2. Paste several images.
3. Forcefully terminate the application.
4. Restart it.
5. Verify that persisted data is recovered.
6. Measure whether recent unsaved edits were lost and improve recovery behavior where necessary.

### Test 7 — File portability

1. Create a rich note with images and formatting.
2. Export it as HTML.
3. Open the exported file independently in Chrome.
4. Export it as Markdown with attachments.
5. Open the exported Markdown and verify that image references work.
6. Create a full library backup.
7. Restore that backup into a separate test installation.
8. Verify that all notes, tags, attachments, and metadata are present.

### Test 8 — Quick capture

1. Open a different Windows application.
2. Invoke Scratch's global quick-capture shortcut.
3. Type several sentences.
4. Paste an image.
5. Press Escape.
6. Return to the previous application.
7. Open Scratch normally.
8. Verify that the captured note is available.

### Test 9 — Synchronization

1. Create a note on Odin.
2. Synchronize it to Bahamut.
3. Verify that embedded images transfer correctly.
4. Edit the note on Bahamut.
5. Verify that Odin receives the changes.
6. Edit the same note independently on both computers while offline.
7. Reconnect both computers.
8. Verify that conflicting content is safely preserved.

### Test 10 — Library isolation

1. Create a personal note and a work note.
2. Enable synchronization for the personal library only.
3. Verify that personal notes synchronize.
4. Verify that work notes, attachments, metadata, and backups are not accidentally uploaded through personal synchronization.
5. Verify that search and quick capture respect library selection.

### Test 11 — Performance

Test the application with:

- 1,000 or more notes.
- Dozens of simultaneously open tabs.
- Large plain-text documents.
- Long rich-text documents.
- Hundreds of embedded images.
- Frequent switching between notes.

Identify and resolve unnecessary performance bottlenecks.

---

## 24. Development instructions

I want this built as a real, usable application, not merely a UI mockup or proof of concept.

Before writing substantial code:

1. Inspect the available development environment.
2. Check whether the existing Stash source code is available.
3. Evaluate suitable frameworks and editor libraries.
4. Recommend a technology stack and explain major tradeoffs concisely.
5. Establish the project architecture.
6. Establish the storage model and note lifecycle.
7. Establish how attachments will be managed.
8. Account for future synchronization requirements.
9. Create a phased implementation roadmap.
10. Begin implementing the core application.

Do not spend excessive time discussing theoretical architecture. Make reasonable technical decisions and begin building.

If a decision is reversible, choose a sensible default rather than repeatedly asking me for permission.

Ask me questions only when a decision materially affects the product, data security, data ownership, or an important aspect of the user experience.

### Code quality

- Use clear, maintainable code.
- Organize code into logical modules.
- Avoid unnecessary dependencies.
- Respect third-party software licenses.
- Verify compatibility with current framework and library versions.
- Do not invent library APIs.
- Do not create fake functionality.
- Do not populate the actual library with mock data without my permission.
- Handle errors explicitly.
- Write automated tests for critical persistence, lifecycle, search, import/export, and synchronization logic.
- Avoid implementing destructive operations without recovery mechanisms.
- Test migrations against existing data.
- Document important technical decisions.

Prioritize the safety and reliability of user data over cosmetic improvements.

### Development documentation

Maintain useful project documentation, including:

- README.md
- DEVELOPMENT.md
- ARCHITECTURE.md
- ROADMAP.md
- CHANGELOG.md

Include:

- Installation instructions.
- Build instructions.
- Development instructions.
- Storage locations.
- Database and document format information.
- Backup and restore procedures.
- Synchronization architecture when implemented.
- Known limitations.
- Outstanding features.
- Testing instructions.

Maintain the roadmap and changelog throughout development so that another AI coding assistant or human developer could continue the project later without having to rediscover everything.

### Final deliverables

Ultimately, I want:

- A functional Windows desktop application.
- A convenient installer or appropriate portable build.
- A dedicated application icon.
- Complete source code.
- Reliable local data storage.
- Documented data formats.
- Backup and restore capability.
- Clear installation and development instructions.
- A maintainable foundation for future updates.

---

## 25. What Scratch should NOT become

Do not turn this into:

- A Notion clone.
- A project management platform.
- A collaborative workspace.
- A task management platform.
- A social application.
- A complicated personal knowledge graph.
- A database builder.
- A subscription service.
- An AI-first writing application.
- An overly engineered productivity system.

Do not add AI functionality simply because AI is available.

Do not require users to organize information before capturing it.

Do not prioritize advanced features at the expense of immediate startup, typing responsiveness, reliable saving, and simple navigation.

The application should never feel like work to use.

---

## 26. Final guiding principle

Every major design decision should be evaluated against this question:

**Does this make it easier for me to get information out of my head, preserve it, and retrieve it later without interrupting what I am doing?**

If the answer is no, reconsider whether the feature belongs in Scratch.

I want the convenience of opening Notepad++, creating a blank tab, and immediately typing, but with the ability to paste images, use rich text, organize important notes, close them without losing them, and find everything again later.

Scratch should be powerful underneath and deceptively simple on the surface.

Build the application accordingly.

Begin by evaluating the technical architecture and then implement Phase 1.