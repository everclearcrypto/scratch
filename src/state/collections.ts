import { create } from 'zustand';
import { isTauri } from '../lib/platform';
import { backend } from '../persist/backend';
import { newId } from '../lib/notes';
import { upgradeFilter, type NoteFilter, type SmartCollection } from '../lib/collections';

// Smart Collections: saved Library filters, stored per library (kv "collections").

export const useCollections = create<{ list: SmartCollection[] }>(() => ({ list: [] }));

async function persist(list: SmartCollection[]) {
  useCollections.setState({ list });
  if (isTauri) await backend.setKv('collections', JSON.stringify(list));
}

export async function loadCollections() {
  if (!isTauri) return;
  try {
    const raw = await backend.getKv('collections');
    const list: SmartCollection[] = raw ? JSON.parse(raw) : [];
    useCollections.setState({ list: list.map((c) => ({ ...c, filter: upgradeFilter(c.filter) })) });
  } catch {
    useCollections.setState({ list: [] });
  }
}

export async function saveCollection(name: string, filter: NoteFilter): Promise<SmartCollection> {
  const c: SmartCollection = { id: newId(), name, filter };
  await persist([...useCollections.getState().list, c]);
  return c;
}

export async function updateCollection(id: string, filter: NoteFilter) {
  await persist(useCollections.getState().list.map((c) => (c.id === id ? { ...c, filter } : c)));
}

export async function renameCollection(id: string, name: string) {
  await persist(useCollections.getState().list.map((c) => (c.id === id ? { ...c, name } : c)));
}

export async function deleteCollection(id: string) {
  await persist(useCollections.getState().list.filter((c) => c.id !== id));
}
