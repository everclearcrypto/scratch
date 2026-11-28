import { useUi } from '../components/uiStore';
import { flushRequired } from '../persist/autosave';
import { backend } from '../persist/backend';
import { applyChanges } from '../persist/sync';
import { useLibraries } from '../state/libraries';
import { useStore } from '../state/store';
import { displayTitle } from './notes';
import { isTauri } from './platform';

export function requestCaptureDestination(id: string) {
  const s = useStore.getState();
  if (!isTauri) {
    s.showToast('Appending captures works in the desktop app');
    return;
  }
  const ui = useUi.getState();
  if (ui.appendSourceId || ui.noteLinkSourceId || s.switcherOpen) {
    s.showToast('Capture saved. Choose a destination when ready.', undefined, {
      label: 'Append to a note',
      run: () => requestCaptureDestination(id),
    });
    return;
  }
  ui.setAppendSource(id);
}

export async function appendCapture(sourceId: string, destinationId: string) {
  const libraryId = useLibraries.getState().active;
  await flushRequired();
  await backend.appendCapture(sourceId, destinationId, libraryId);
  await applyChanges([destinationId, sourceId], []);
  const s = useStore.getState();
  s.close(sourceId);
  useStore.setState((state) => ({ closedStack: state.closedStack.filter((id) => id !== sourceId) }));
  useUi.getState().setView(null);
  s.activate(destinationId);
  const destination = useStore.getState().notes[destinationId];
  if (destination) s.showToast(`Appended to “${displayTitle(destination)}”`);
}
