import { describe, expect, it, vi } from 'vitest';
import { useStore } from '../state/store';
import { flushRequired, startAutosave } from './autosave';
import { backend } from './backend';

vi.mock('./backend', () => ({
  backend: {
    saveNotes: vi.fn().mockResolvedValue({ hlcs: {}, conflicts: [] }),
    setKv: vi.fn().mockResolvedValue(undefined),
  },
}));

describe('required saves', () => {
  it('reports a failed save without dropping the draft, then retries in its original library', async () => {
    startAutosave('work');
    const save = vi.mocked(backend.saveNotes);
    save.mockRejectedValueOnce(new Error('Disk write failed'));
    const id = useStore.getState().newNote('plain');
    useStore.getState().updatePlain(id, 'Keep the draft');

    await expect(flushRequired()).rejects.toThrow('Disk write failed');
    expect(useStore.getState().notes[id].plain).toBe('Keep the draft');
    await expect(flushRequired()).resolves.toBeUndefined();
    expect(save).toHaveBeenLastCalledWith([expect.objectContaining({ id, content: 'Keep the draft' })], 'work');
  });
});
