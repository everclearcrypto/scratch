import { useEffect, useState } from 'react';
import { Copy, FolderOpen } from 'lucide-react';
import { isTauri } from '../lib/platform';
import { useStore } from '../state/store';

interface ClipperInfo {
  chromiumDir: string | null;
  firefoxDir: string | null;
  registered: boolean | null;
  error: string | null;
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>) {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

function FolderRow({ path, which }: { path: string | null; which: 'chromium' | 'firefox' }) {
  if (!path) return <p className="import-error">The extension files are missing. Reinstall Scratch.</p>;
  return (
    <div className="clipper-folder">
      <code className="inline" title={path}>
        {path}
      </code>
      <button
        className="icon-btn small"
        title="Copy folder path"
        onClick={() => void navigator.clipboard.writeText(path).then(() => useStore.getState().showToast('Folder path copied'))}
      >
        <Copy size={14} />
      </button>
      <button className="btn small" onClick={() => void invoke('open_clipper_folder', { which }).catch((e) => useStore.getState().showToast(String(e), 'error'))}>
        <FolderOpen size={14} /> Show
      </button>
    </div>
  );
}

/** Settings → System: install the browser extension (loaded unpacked from Scratch's folder). */
export function ClipperSection() {
  const [info, setInfo] = useState<ClipperInfo | null>(null);
  useEffect(() => {
    if (isTauri) void invoke<ClipperInfo>('clipper_info').then(setInfo);
  }, []);

  return (
    <>
      <div className="sheet-label">Web clipper</div>
      <p className="setting-hint">
        Highlight text on any website, right-click and choose <b>Send to Scratch</b>, or right-click an image or link. Each clip opens as a new tab here, named after the
        page, with a link back to it. Scratch doesn't need to be open: it starts quietly in the tray.
      </p>
      {!isTauri ? null : !info ? (
        <p className="setting-hint">Loading…</p>
      ) : (
        <>
          {info.registered === false && <p className="import-error">Browsers can't reach Scratch yet: {info.error}</p>}
          {info.registered === null && <p className="setting-hint">Development build: the clipper connects to the installed Scratch, not this one.</p>}
          <div className="clipper-steps">
            <b>Brave, Chrome or Edge</b>
            <ol>
              <li>
                Open the extensions page (<code className="inline">brave://extensions</code>, <code className="inline">chrome://extensions</code> or{' '}
                <code className="inline">edge://extensions</code>).
              </li>
              <li>Turn on <b>Developer mode</b>.</li>
              <li>
                Click <b>Load unpacked</b> and choose this folder:
              </li>
            </ol>
            <FolderRow path={info.chromiumDir} which="chromium" />
            <b>Firefox</b>
            <ol>
              <li>
                Open <code className="inline">about:debugging#/runtime/this-firefox</code> and click <b>Load Temporary Add-on…</b>
              </li>
              <li>
                Choose <code className="inline">manifest.json</code> in this folder. Firefox removes it when it restarts unless the add-on is signed by Mozilla.
              </li>
            </ol>
            <FolderRow path={info.firefoxDir} which="firefox" />
            <p className="setting-hint">After updating Scratch, reload Scratch Web Clipper on your browser’s extensions page or restart the browser.</p>
          </div>
        </>
      )}
    </>
  );
}
