import { useMemo } from 'react';
import { CircleAlert, CircleCheck, Cloud, CloudOff, LoaderCircle, RefreshCw } from 'lucide-react';
import { syncNow, useSync } from '../persist/sync';
import { useLibraries } from '../state/libraries';
import { ago } from './Browser';
import { useStore } from '../state/store';
import { wordCount } from '../lib/notes';
import { isTauri } from '../lib/platform';
import { useSaveStatus } from '../persist/autosave';
import { useSettings } from '../state/settings';
import { findFamily } from '../theme/themes';
import { useUi } from '../components/uiStore';

const STATUS = { scratch: 'Scratchpad', library: 'In Library', archived: 'Archived', trashed: 'In Trash' } as const;

function SaveIndicator() {
  const { state, error } = useSaveStatus();
  if (!isTauri)
    return (
      <span className="sb-item sb-warn" title="Browser preview: nothing is saved.">
        <CircleAlert size={12} /> Preview · not saved
      </span>
    );
  if (state === 'error')
    return (
      <span className="sb-item sb-error" title={error ?? ''}>
        <CircleAlert size={12} /> Save failed · retrying
      </span>
    );
  if (state === 'saving')
    return (
      <span className="sb-item sb-saving">
        <LoaderCircle size={12} className="spin" /> Saving…
      </span>
    );
  return (
    <span className="sb-item sb-saved" title="Everything is saved on this PC">
      <CircleCheck size={12} /> Saved
    </span>
  );
}

function SyncIndicator() {
  const { state, info, error } = useSync();
  const lib = useLibraries((l) => l.libraries.find((x) => x.id === l.active)?.name ?? 'Personal');
  const open = () => useUi.getState().setSettings(true);
  if (state === 'off')
    return (
      <span className="sb-item sb-lib" title="This library isn't synced (Settings → Sync)">
        <span className="library-dot" /> {lib} · on this PC
      </span>
    );
  if (state === 'syncing')
    return (
      <span className="sb-item sb-lib">
        <RefreshCw size={12} className="spin" /> {lib} · syncing…
      </span>
    );
  if (state === 'error')
    return (
      <button className="sb-item sb-error" title={error ?? ''} onClick={open}>
        <CloudOff size={12} /> {lib} · sync problem
      </button>
    );
  return (
    <button className="sb-item sb-lib" title={info?.lastSync ? new Date(info.lastSync).toLocaleString() : ''} onClick={() => void syncNow(true)}>
      <Cloud size={12} /> {lib} · synced {info?.lastSync ? ago(info.lastSync) : ''}
    </button>
  );
}

export function StatusBar() {
  const note = useStore((s) => (s.activeId ? s.notes[s.activeId] : undefined));
  const familyId = useSettings((s) => s.family);
  const text = note?.plain ?? '';
  const stats = useMemo(
    () => ({ words: wordCount(text), chars: text.length, lines: text ? text.split('\n').length : 0 }),
    [text],
  );

  return (
    <footer className="statusbar">
      <SaveIndicator />
      {note && (
        <>
          <button className="sb-item sb-status" title={note.status === 'library' ? 'Edit title & tags' : 'Save to Library (Ctrl+S)'} onClick={() => useUi.getState().setSaveDialog(note.id)}>
            {STATUS[note.status]}
          </button>
          <span className="sb-item">{note.format === 'rich' ? 'Rich text' : 'Plain text'}</span>
          <span className="sb-item">{stats.words.toLocaleString()} words</span>
          <span className="sb-item">{stats.chars.toLocaleString()} chars</span>
          {note.format === 'plain' && <span className="sb-item">{stats.lines} lines</span>}
        </>
      )}
      <span className="grow" />
      <span className="sb-item">{findFamily(familyId).name}</span>
      <SyncIndicator />
    </footer>
  );
}
