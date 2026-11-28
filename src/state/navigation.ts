import { create } from 'zustand';
import { useUi, type BrowserOptions, type BrowserView } from '../components/uiStore';
import { useCollections } from './collections';
import { useSettings } from './settings';
import { useStore } from './store';

type Destination =
  | { view: BrowserView; key: string | null; options: BrowserOptions }
  | { view: null; noteId: string | null };
type Direction = -1 | 1;

const LIMIT = 100;

function currentDestination(): Destination {
  const { view, viewKey, browserOptions } = useUi.getState();
  return view ? { view, key: viewKey, options: browserOptions } : { view: null, noteId: useStore.getState().activeId };
}

function sameDestination(a: Destination, b: Destination) {
  return a.view === null ? b.view === null && a.noteId === b.noteId : b.view === a.view && a.key === b.key;
}

function isAvailable(destination: Destination) {
  const { notes, groups, openIds } = useStore.getState();
  switch (destination.view) {
    case null: {
      const note = destination.noteId ? notes[destination.noteId] : null;
      return destination.noteId ? !!note && note.status !== 'trashed' : !openIds.length;
    }
    case 'group':
      return !!destination.key && !!groups[destination.key];
    case 'collection':
      return useCollections.getState().list.some((c) => c.id === destination.key);
    case 'inbox':
      return useSettings.getState().showInbox;
    case 'recent':
      return useSettings.getState().showRecent;
    default:
      return true;
  }
}

export const useNavigation = create<{ canBack: boolean; canForward: boolean }>(() => ({ canBack: false, canForward: false }));

let entries: Destination[] = [];
let cursor = -1;
let scheduled = false;

function nextIndex(direction: Direction) {
  for (let i = cursor + direction; i >= 0 && i < entries.length; i += direction) {
    if (isAvailable(entries[i])) return i;
  }
  return -1;
}

function refreshButtons() {
  const { canBack, canForward } = useNavigation.getState();
  const back = nextIndex(-1) >= 0;
  const forward = nextIndex(1) >= 0;
  if (back !== canBack || forward !== canForward) useNavigation.setState({ canBack: back, canForward: forward });
}

function record() {
  const destination = currentDestination();
  const current = entries[cursor];
  if (current && sameDestination(current, destination)) {
    // Editing a filter updates this visit without creating a history entry.
    entries[cursor] = destination;
  } else {
    entries = [...entries.slice(0, cursor + 1), destination].slice(-LIMIT);
    cursor = entries.length - 1;
  }
  refreshButtons();
}

function scheduleRecord() {
  if (scheduled) return;
  scheduled = true;
  // Note selection and closing a list often happen in the same handler.
  queueMicrotask(() => {
    if (!scheduled) return;
    scheduled = false;
    record();
  });
}

export function startNavigation() {
  record();
  useStore.subscribe((s, prev) => {
    if (s.activeId !== prev.activeId || s.notes !== prev.notes || s.groups !== prev.groups) scheduleRecord();
  });
  useUi.subscribe((s, prev) => {
    if (s.view !== prev.view || s.viewKey !== prev.viewKey || s.browserOptions !== prev.browserOptions) scheduleRecord();
  });
  useCollections.subscribe(scheduleRecord);
  useSettings.subscribe(scheduleRecord);
}

export function navigateHistory(direction: Direction) {
  if (scheduled) {
    scheduled = false;
    record();
  }
  const index = nextIndex(direction);
  if (index < 0) return;

  cursor = index;
  const entry = entries[index];
  if (entry.view) useUi.getState().setView(entry.view, entry.key, entry.options);
  else {
    if (entry.noteId) useStore.getState().activate(entry.noteId);
    useUi.getState().setView(null);
  }
  refreshButtons();
}
