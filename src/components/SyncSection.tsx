import { useEffect, useState } from 'react';
import { Cloud, FolderSync, HardDrive, Link2Off, LogIn, RefreshCw } from 'lucide-react';
import { useStore } from '../state/store';
import { isTauri } from '../lib/platform';
import { backend } from '../persist/backend';
import { refreshSyncInfo, syncNow, useSync } from '../persist/sync';
import { ago } from './Browser';
import { useUi } from './uiStore';

const toast = (t: string, tone?: 'error') => useStore.getState().showToast(t, tone);

export function SyncSection({ libraryName }: { libraryName: string }) {
  const { info, state, error } = useSync();
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [name, setName] = useState('');
  const [choosingGoogle, setChoosingGoogle] = useState(false);

  useEffect(() => {
    void refreshSyncInfo();
  }, []);
  useEffect(() => {
    if (info) {
      setName(info.deviceName);
      setClientId(info.config.clientId ?? '');
      setSecret(info.config.clientSecret ?? '');
    }
  }, [info?.deviceId, info?.config.clientId]); // only when the library/account changes

  if (!isTauri) return <p className="setting-hint">Sync works in the desktop app.</p>;
  if (!info) return <p className="setting-hint">Loading…</p>;
  const saved = info.config.provider === 'folder' || info.config.provider === 'gdrive' ? info.config.provider : 'off';
  // Google Drive is only saved once an account is connected; until then the
  // choice lives here, so refreshes (e.g. renaming the PC) don't undo it.
  const provider = saved === 'off' && choosingGoogle ? 'gdrive' : saved;
  const others = Object.entries(info.devices);

  const setProvider = async (p: 'off' | 'folder' | 'gdrive', folder: string | null = info.config.folder) => {
    try {
      if (p !== 'off' && info.libraryId !== 'personal') {
        const ok = await new Promise<boolean>((res) =>
          useUi.getState().ask({
            title: `Sync the “${libraryName}” library?`,
            body: `Notes, tags, images and attachments in ${libraryName} will be copied to ${p === 'gdrive' ? 'your Google Drive' : 'the chosen folder'} so your other PCs can get them. Only do this if that's allowed for this kind of information.`,
            confirmLabel: 'Sync it',
            onConfirm: () => res(true),
            onCancel: () => res(false),
          }),
        );
        if (!ok) return;
      }
      await backend.syncSetConfig(p, folder);
      await refreshSyncInfo();
      if (p !== 'off') void syncNow(true);
    } catch (e) {
      toast(String(e), 'error');
    }
  };

  return (
    <>
      <div className="sheet-label first">This PC</div>
      <div className="setting-row">
        <span>Name</span>
        <input
          className="text-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== info.deviceName && void backend.syncSetDeviceName(name).then(refreshSyncInfo)}
          placeholder="e.g. Odin"
        />
      </div>

      <div className="sheet-label">Sync “{libraryName}” with</div>
      <div className="seg" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <button
          className={provider === 'off' ? 'on' : ''}
          onClick={() => {
            setChoosingGoogle(false);
            if (saved !== 'off') void setProvider('off');
          }}
        >
          <HardDrive size={14} /> This PC only
        </button>
        <button
          className={provider === 'folder' ? 'on' : ''}
          onClick={async () => {
            const dir = info.config.folder ?? (await backend.pickFolder('Choose a folder that your other PCs also sync'));
            if (dir) {
              setChoosingGoogle(false);
              void setProvider('folder', dir);
            }
          }}
        >
          <FolderSync size={14} /> A folder
        </button>
        <button
          className={provider === 'gdrive' ? 'on' : ''}
          onClick={() => (info.config.account ? void setProvider('gdrive') : setChoosingGoogle(true))}
        >
          <Cloud size={14} /> Google Drive
        </button>
      </div>

      {provider === 'off' && (
        <p className="setting-hint">
          {libraryName} stays on this PC. {info.libraryId === 'personal' ? 'Pick a folder or Google Drive to share it with your other PCs.' : 'Recommended for work notes unless sharing them is allowed.'}
        </p>
      )}

      {provider === 'folder' && (
        <>
          <p className="setting-hint">
            Each PC writes its own file into <code className="inline">Scratch Sync</code> inside this folder; the folder app (Proton Drive, OneDrive, a NAS…) carries
            them between PCs. Pick the same folder on every PC.
          </p>
          <div className="setting-row">
            <span className="path-label" title={info.config.folder ?? ''}>
              {info.config.folder}
            </span>
            <button
              className="btn small"
              onClick={async () => {
                const dir = await backend.pickFolder('Choose the sync folder');
                if (dir) void setProvider('folder', dir);
              }}
            >
              Change…
            </button>
          </div>
        </>
      )}

      {provider === 'gdrive' && (
        <>
          {info.config.account ? (
            <div className="setting-row">
              <span>
                Connected as <b>{info.config.account}</b>
              </span>
              <button
                className="btn small ghost"
                onClick={() => {
                  setChoosingGoogle(true); // stay on Google Drive so reconnecting is one click
                  void backend.googleDisconnect().then(refreshSyncInfo).catch((e) => toast(String(e), 'error'));
                }}
              >
                <Link2Off size={14} /> Disconnect
              </button>
            </div>
          ) : (
            <>
              <p className="setting-hint">
                One-time setup: create a Google “Desktop app” OAuth client (steps in <code className="inline">GOOGLE_DRIVE_SETUP.md</code>), then paste its ID and
                secret here. Scratch can only see the files it creates, in a “Scratch Sync” folder in your Drive.
              </p>
              <label className="form-row">
                <span>Client ID</span>
                <input className="text-input wide" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="….apps.googleusercontent.com" />
              </label>
              <label className="form-row">
                <span>Client secret</span>
                <input className="text-input wide" value={secret} onChange={(e) => setSecret(e.target.value)} type="password" />
              </label>
              <button
                className="btn primary wide"
                disabled={connecting || !clientId.trim() || !secret.trim()}
                onClick={async () => {
                  setConnecting(true);
                  try {
                    const email = await backend.googleConnect(clientId, secret);
                    toast(`Connected as ${email}`);
                    await refreshSyncInfo();
                    void syncNow(true);
                  } catch (e) {
                    toast(String(e), 'error');
                  } finally {
                    setConnecting(false);
                  }
                }}
              >
                <LogIn size={16} /> {connecting ? 'Finish signing in in your browser…' : 'Connect Google account'}
              </button>
            </>
          )}
        </>
      )}

      {provider !== 'off' && (
        <>
          <div className="sheet-label">Status</div>
          <div className={`backup-status${state === 'error' || info.lastError ? ' none' : ''}`}>
            <RefreshCw size={18} className={state === 'syncing' ? 'spin' : ''} />
            <span>
              {state === 'syncing' ? 'Syncing…' : info.lastSync ? `Last synced ${ago(info.lastSync)}` : 'Not synced yet'}
              <small>{error ?? info.lastError ?? 'Syncs on start, every 10 minutes and a minute after you edit.'}</small>
            </span>
          </div>
          <button className="btn wide" disabled={state === 'syncing'} onClick={() => void syncNow(true)}>
            <RefreshCw size={16} /> Sync now
          </button>
          {others.length > 0 && (
            <div className="backup-list">
              {others.map(([id, d]) => (
                <div key={id} className="backup-row">
                  <span className="bk-kind">PC</span>
                  <span className="bk-when">{d.name}</span>
                  <span className="bk-size">seen {ago(d.lastSeen)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <div className="sheet-label">What syncs</div>
      <p className="setting-hint">
        Notes (including Inbox, Archive and Trash), titles, tags and tag colours, pins and tab colours, images and attachments. Each PC keeps its own open
        tabs, settings and version history. If a note is edited on two PCs before they sync, both versions are kept and you choose.
      </p>
    </>
  );
}
