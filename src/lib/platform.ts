// Thin wrapper over native window APIs so the UI also runs in a plain browser
// (used for design screenshots), where these calls become no-ops.

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function current() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow();
}

export const nativeWindow = {
  async minimize() {
    if (isTauri) await (await current()).minimize();
  },
  async toggleMaximize() {
    if (isTauri) await (await current()).toggleMaximize();
  },
  async close() {
    if (isTauri) await (await current()).close();
  },
  async setAlwaysOnTop(on: boolean) {
    if (isTauri) await (await current()).setAlwaysOnTop(on);
  },
  async isMaximized(): Promise<boolean> {
    return isTauri ? (await current()).isMaximized() : false;
  },
  async onResized(cb: () => void): Promise<() => void> {
    if (!isTauri) return () => {};
    return (await current()).onResized(cb);
  },
};
