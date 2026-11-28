import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { useLibraries, switchLibrary } from '../state/libraries';
import { useUi } from '../components/uiStore';
import { THEMES } from '../theme/themes';
import { isTauri } from './platform';
import { showsLineNumbers } from './notes';
import { attachFiles, copyNoteAs, openFiles, requestConvert, saveCopy } from './actions';
import { insertTimestamp, newNoteFromClipboard, openDaily } from './daily';
import { newFromTemplate, saveAsTemplate, useTemplates } from '../state/templates';
import { copyNoteLink } from './noteLinks';

export interface Command {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  /** Extra words that should match (synonyms). */
  keywords?: string;
  run: () => void;
}

const active = () => useStore.getState().activeId;
const withNote = (fn: (id: string) => void) => () => {
  const id = active();
  if (id) fn(id);
};

/** Everything the palette can do right now (depends on the active note, libraries…). */
export function allCommands(): Command[] {
  const s = useStore.getState();
  const ui = useUi.getState();
  const settings = useSettings.getState();
  const note = s.activeId ? s.notes[s.activeId] : undefined;
  const cmds: Command[] = [
    { id: 'new', label: 'New note', group: 'Notes', shortcut: 'Ctrl+N', run: () => s.newNote() },
    { id: 'new-plain', label: 'New plain-text note', group: 'Notes', shortcut: 'Ctrl+Shift+N', run: () => s.newNote('plain') },
    ...(settings.showToday ? [{ id: 'daily', label: "Open today's scratchpad", group: 'Notes', shortcut: 'Ctrl+Shift+D', keywords: 'daily journal date', run: () => void openDaily() }] : []),
    { id: 'clip', label: 'New note from clipboard', group: 'Notes', keywords: 'paste', run: () => void newNoteFromClipboard() },
    ...(isTauri ? [{ id: 'clip-append', label: 'Append clipboard to a note…', group: 'Notes', keywords: 'capture paste into add to existing note', run: () => void newNoteFromClipboard(true) }] : []),
    { id: 'reopen', label: 'Reopen last closed note', group: 'Notes', shortcut: 'Ctrl+Shift+T', keywords: 'undo close', run: () => s.reopenClosed() },
    { id: 'jump', label: 'Jump to a note…', group: 'Notes', shortcut: 'Ctrl+P', keywords: 'switch open find', run: () => s.setSwitcher(true) },
    { id: 'search', label: 'Search all notes', group: 'Notes', shortcut: 'Ctrl+Shift+F', keywords: 'find full text', run: () => ui.setView('search') },
    { id: 'open-files', label: 'Open .txt / .md files…', group: 'Notes', shortcut: 'Ctrl+O', keywords: 'import', run: () => void openFiles() },
    { id: 'import-npp', label: 'Import Notepad++ tabs…', group: 'Notes', keywords: 'notepad', run: () => ui.setImport(true) },
    ...useTemplates.getState().list.map((t) => ({ id: `tpl-${t.id}`, label: `New from template: ${t.name}`, group: 'Notes', keywords: 'template', run: () => newFromTemplate(t.id) })),
    ...(['inbox', 'library', 'groups', 'recent', 'tags', 'archive', 'trash'] as const).filter((v) => (v !== 'inbox' || settings.showInbox) && (v !== 'recent' || settings.showRecent)).map((v) => ({
      id: `view-${v}`,
      label: `Show ${v === 'recent' ? 'Recently closed' : v[0].toUpperCase() + v.slice(1)}`,
      group: 'Go to',
      run: () => ui.setView(v),
    })),
  ];
  if (note) {
    cmds.push(
      { id: 'line-numbers', label: showsLineNumbers(note, settings) ? 'Hide line numbers for this note' : 'Show line numbers for this note', group: 'This note', keywords: 'rows count gutter', run: withNote((id) => s.setLineNumbers(id, !showsLineNumbers(note, settings))) },
      { id: 'tags', label: 'Edit tags', group: 'This note', keywords: 'tag label category', run: withNote((id) => ui.setTagEdit(id)) },
      { id: 'save-lib', label: note.status === 'library' ? 'Edit title & tags…' : 'Save to Library…', group: 'This note', shortcut: 'Ctrl+S', keywords: 'tag rename keep', run: withNote((id) => ui.setSaveDialog(id)) },
      { id: 'rename', label: 'Rename note', group: 'This note', shortcut: 'F2', run: withNote((id) => s.setRenaming({ id, where: settings.showTabs ? 'tab' : 'sidebar' })) },
      { id: 'history', label: 'Version history…', group: 'This note', shortcut: 'Ctrl+Shift+H', keywords: 'restore undo revisions', run: withNote((id) => ui.setHistory(id)) },
      { id: 'link-note', label: 'Insert note link…', group: 'This note', keywords: 'internal link reference', run: withNote((id) => {
        ui.setView(null);
        ui.setNoteLinkSource(id);
      }) },
      { id: 'copy-note-link', label: 'Copy note link', group: 'This note', run: withNote((id) => void copyNoteLink(id)) },
      { id: 'backlinks', label: 'Linked from…', group: 'This note', keywords: 'backlinks references', run: withNote((id) => ui.setBacklinks(id)) },
      { id: 'find', label: 'Find in note', group: 'This note', shortcut: 'Ctrl+F', run: () => ui.openFind('find') },
      { id: 'replace', label: 'Find & replace', group: 'This note', shortcut: 'Ctrl+H', run: () => ui.openFind('replace') },
      { id: 'pin', label: note.pinned ? 'Unpin tab' : 'Pin tab', group: 'This note', run: withNote((id) => s.togglePin(id)) },
      ...(ui.splitId ? [{ id: 'split-close', label: 'Close split view', group: 'View', run: () => ui.setSplit(null) }] : []),
      { id: 'dup', label: 'Duplicate note', group: 'This note', run: withNote((id) => s.duplicate(id)) },
      { id: 'save-tpl', label: 'Save note as template…', group: 'This note', keywords: 'template', run: withNote((id) => void saveAsTemplate(id)) },
      { id: 'copy-md', label: 'Copy note as Markdown', group: 'This note', keywords: 'clipboard', run: withNote((id) => void copyNoteAs(id, 'markdown')) },
      { id: 'copy-fmt', label: 'Copy note with formatting', group: 'This note', keywords: 'clipboard html', run: withNote((id) => void copyNoteAs(id, 'formatted')) },
      { id: 'copy-txt', label: 'Copy note as plain text', group: 'This note', keywords: 'clipboard', run: withNote((id) => void copyNoteAs(id, 'plain')) },
      { id: 'export', label: 'Save a copy as file (.txt / .md / .html)…', group: 'This note', shortcut: 'Ctrl+Shift+S', keywords: 'export download', run: withNote((id) => void saveCopy(id)) },
      {
        id: 'convert',
        label: note.format === 'rich' ? 'Convert to plain text…' : 'Convert to rich text',
        group: 'This note',
        keywords: 'format type',
        run: withNote((id) => requestConvert(id, note.format === 'rich' ? 'plain' : 'rich')),
      },
      { id: 'date', label: 'Insert date', group: 'This note', shortcut: 'Alt+Shift+D', keywords: 'timestamp today', run: () => insertTimestamp('date') },
      { id: 'time', label: 'Insert time', group: 'This note', shortcut: 'Alt+Shift+T', keywords: 'timestamp now', run: () => insertTimestamp('time') },
      { id: 'attach', label: 'Attach files…', group: 'This note', keywords: 'pdf image upload', run: () => void attachFiles() },
      { id: 'archive', label: 'Archive note', group: 'This note', run: withNote((id) => s.archive([id])) },
      { id: 'trash', label: 'Move note to Trash', group: 'This note', keywords: 'delete remove', run: withNote((id) => s.trash([id])) },
      { id: 'close', label: 'Close note', group: 'This note', shortcut: 'Ctrl+W', run: withNote((id) => s.close(id)) },
    );
  }
  cmds.push(
    { id: 'whats-new', label: "What's new", group: 'App', keywords: 'changelog release notes version history updates', run: () => ui.setChangelog(true) },
    { id: 'settings', label: 'Open settings', group: 'App', shortcut: 'Ctrl+,', keywords: 'preferences options', run: () => ui.setSettings(true) },
    { id: 'focus-mode', label: ui.focusMode ? 'Exit Focus mode' : 'Enter Focus mode', group: 'View', shortcut: 'Ctrl+Alt+Enter', keywords: 'distraction free', run: ui.toggleFocusMode },
    { id: 'toggle-sidebar', label: settings.showSidebar ? 'Hide sidebar' : 'Show sidebar', group: 'View', shortcut: 'Ctrl+\\', run: () => settings.set({ showSidebar: !settings.showSidebar }) },
    { id: 'toggle-tabs', label: settings.showTabs ? 'Hide tab bar' : 'Show tab bar', group: 'View', run: () => settings.set({ showTabs: !settings.showTabs }) },
    { id: 'toggle-toolbar', label: settings.showToolbar ? 'Hide formatting toolbar' : 'Show formatting toolbar', group: 'View', run: () => settings.set({ showToolbar: !settings.showToolbar }) },
    { id: 'toggle-status', label: settings.showStatus ? 'Hide status bar' : 'Show status bar', group: 'View', run: () => settings.set({ showStatus: !settings.showStatus }) },
    { id: 'mode-dark', label: 'Dark mode', group: 'Theme', keywords: 'appearance night', run: () => settings.set({ mode: 'dark' }) },
    { id: 'mode-light', label: 'Light mode', group: 'Theme', keywords: 'appearance day', run: () => settings.set({ mode: 'light' }) },
    { id: 'mode-system', label: 'Match Windows light/dark', group: 'Theme', keywords: 'appearance system auto', run: () => settings.set({ mode: 'system' }) },
    ...THEMES.map((t) => ({ id: `theme-${t.id}`, label: `Theme: ${t.name}`, group: 'Theme', keywords: 'appearance colors', run: () => settings.set({ family: t.id }) })),
  );
  if (isTauri) {
    cmds.push(
      { id: 'capture', label: 'Quick capture', group: 'App', shortcut: settings.captureShortcut, run: () => void import('@tauri-apps/api/core').then((c) => c.invoke('open_capture')) },
      { id: 'update', label: 'Check for updates', group: 'App', keywords: 'upgrade version new release', run: () => void import('../persist/updates').then((m) => m.checkForUpdates(true)) },
      { id: 'sync', label: 'Sync now', group: 'App', keywords: 'google drive cloud', run: () => void import('../persist/sync').then((m) => m.syncNow(true)) },
      { id: 'backup', label: 'Back up now', group: 'App', keywords: 'save zip', run: () => void import('../persist/backups').then((m) => m.backupNow('manual')).then(() => s.showToast('Backed up')) },
      ...useLibraries
        .getState()
        .libraries.filter((l) => l.id !== useLibraries.getState().active)
        .map((l) => ({ id: `lib-${l.id}`, label: `Switch to library: ${l.name}`, group: 'Libraries', keywords: 'work personal', run: () => void switchLibrary(l.id) })),
    );
  }
  return cmds;
}

/** Simple ranked match: every typed word must appear; earlier/whole-word hits rank higher. */
/** Lower-case without accents, so "rose" finds "Rosé Pine". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function matchCommands(cmds: Command[], query: string): Command[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return cmds;
  const scored: { c: Command; score: number }[] = [];
  for (const c of cmds) {
    const label = fold(c.label);
    const hay = `${label} ${fold(c.group)} ${fold(c.keywords ?? '')}`;
    if (!words.every((w) => hay.includes(w))) continue;
    let score = 0;
    for (const w of words) {
      const i = label.indexOf(w);
      score += i < 0 ? 50 : i === 0 ? 0 : label[i - 1] === ' ' ? 5 : 20;
    }
    scored.push({ c, score });
  }
  return scored.sort((a, b) => a.score - b.score).map((x) => x.c);
}
