import { create } from 'zustand';
import { isTauri } from '../lib/platform';
import { backend, type LibraryInfo } from '../persist/backend';
import { flushAll } from '../persist/autosave';

// Libraries are separate storage (own database, attachments, sync, backups).
// Switching closes one and opens the other, then reloads the window.

export const useLibraries = create<{ active: string; libraries: LibraryInfo[] }>(() => ({
  active: 'personal',
  libraries: [{ id: 'personal', name: 'Personal', color: null }],
}));

export const activeLibraryName = () => {
  const s = useLibraries.getState();
  return s.libraries.find((l) => l.id === s.active)?.name ?? 'Personal';
};

export async function loadLibraries() {
  if (!isTauri) return;
  useLibraries.setState(await backend.listLibraries());
}

export async function switchLibrary(id: string) {
  if (id === useLibraries.getState().active) return;
  await flushAll();
  await backend.switchLibrary(id);
  window.location.reload();
}

export async function createLibrary(name: string) {
  const lib = await backend.createLibrary(name);
  await loadLibraries();
  return lib;
}

export async function renameLibrary(id: string, name: string) {
  await backend.renameLibrary(id, name);
  await loadLibraries();
}
