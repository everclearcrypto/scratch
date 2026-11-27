import { useEffect, useState, type ReactNode } from 'react';
import { Check, FileType2, FolderOpen, Import, Monitor, Moon, StickyNote, Sun, X, FileUp } from 'lucide-react';
import { ACCENTS, THEMES, type Palette } from '../theme/themes';
import { resolveMode, useSettings, type ModePref, type Settings, type SurfaceStyle } from '../state/settings';
import { isTauri } from '../lib/platform';
import { backend } from '../persist/backend';
import { openFiles } from '../lib/actions';
import { useUi } from './uiStore';
import { BackupSection, CleanupSection, ExportSection } from './DataSections';
import { SystemSection } from './SystemSection';
import { SyncSection } from './SyncSection';
import { TemplatesList } from './TemplatesList';
import { CustomColors } from './CustomColors';
import { useLibraries } from '../state/libraries';

function Thumb({ p }: { p: Palette }) {
  return (
    <span className="theme-thumb" style={{ background: p.bg1 }}>
      <span className="tt-bar" style={{ background: `linear-gradient(90deg, ${p.a1}, ${p.a2}, ${p.a3})` }} />
      <span className="tt-side" style={{ background: `linear-gradient(180deg, ${p.a1}55, ${p.a2}40, ${p.a3}35), ${p.bg0}` }}>
        <i style={{ background: p.a2 }} />
        <i style={{ background: p.faint }} />
        <i style={{ background: p.faint }} />
      </span>
      <span className="tt-page" style={{ background: p.bg2 }}>
        <i style={{ background: p.text, width: '70%' }} />
        <i style={{ background: p.muted, width: '85%' }} />
        <i style={{ background: p.muted, width: '55%' }} />
      </span>
    </span>
  );
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string; icon?: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map((o) => (
        <button key={o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button className="toggle-row" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="toggle-text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <span className={`switch${on ? ' on' : ''}`}>
        <i />
      </span>
    </button>
  );
}

function SurfaceRow({ label, value, onChange }: { label: string; value: SurfaceStyle; onChange: (v: SurfaceStyle) => void }) {
  return (
    <div className="setting-row">
      <span>{label}</span>
      <Seg value={value} onChange={onChange} options={[{ id: 'gradient', label: 'Gradient' }, { id: 'plain', label: 'Plain' }]} />
    </div>
  );
}

type Section = 'appearance' | 'layout' | 'editor' | 'system' | 'sync' | 'data';

export function SettingsPanel() {
  const open = useUi((s) => s.settingsOpen);
  const setOpen = useUi((s) => s.setSettings);
  const setImport = useUi((s) => s.setImport);
  const s = useSettings();
  const [section, setSection] = useState<Section>('appearance');
  const libraryName = useLibraries((l) => l.libraries.find((x) => x.id === l.active)?.name ?? 'Personal');
  const [dataDir, setDataDir] = useState('');
  const shownMode = resolveMode(s.mode);
  const set = (patch: Partial<Settings>) => s.set(patch);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', key);
    if (isTauri) void backend.dataInfo().then((d) => setDataDir(d.dataDir));
    return () => window.removeEventListener('keydown', key);
  }, [open, setOpen]);

  if (!open) return null;
  const modes: { id: ModePref; label: string; icon: ReactNode }[] = [
    { id: 'dark', label: 'Dark', icon: <Moon size={14} /> },
    { id: 'light', label: 'Light', icon: <Sun size={14} /> },
    { id: 'system', label: 'System', icon: <Monitor size={14} /> },
  ];

  return (
    <div className="overlay soft" onMouseDown={() => setOpen(false)}>
      <div className="drawer" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Settings">
        <div className="drawer-head">
          <h2>Settings</h2>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <nav className="drawer-tabs">
          {(['appearance', 'layout', 'editor', 'system', 'sync', 'data'] as Section[]).map((id) => (
            <button key={id} className={section === id ? 'on' : ''} onClick={() => setSection(id)}>
              {id[0].toUpperCase() + id.slice(1)}
            </button>
          ))}
        </nav>

        <div className="drawer-body">
          {section === 'appearance' && (
            <>
              <Seg value={s.mode} onChange={(mode) => set({ mode })} options={modes} />
              <div className="sheet-label">Theme</div>
              <div className="theme-grid">
                {THEMES.map((t) => {
                  const p = t[shownMode] ?? t.dark ?? t.light!;
                  const missing = !t[shownMode];
                  return (
                    <button key={t.id} className={`theme-card${s.family === t.id ? ' on' : ''}`} onClick={() => set({ family: t.id })}>
                      <Thumb p={p} />
                      <span className="theme-name">
                        {t.name}
                        {s.family === t.id && <Check size={13} />}
                      </span>
                      <span className="theme-blurb">{missing ? `${t.dark ? 'Dark' : 'Light'} only` : t.blurb}</span>
                    </button>
                  );
                })}
              </div>

              <div className="sheet-label">Accent</div>
              <div className="accent-row">
                <button className={`accent-dot theme-default${s.accent === null ? ' on' : ''}`} onClick={() => set({ accent: null })} title="Theme default">
                  <span>Auto</span>
                </button>
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    className={`accent-dot${s.accent === a.id ? ' on' : ''}`}
                    style={{ background: `linear-gradient(135deg, ${a.stops[0]}, ${a.stops[1]}, ${a.stops[2]})` }}
                    title={a.name}
                    onClick={() => set({ accent: a.id })}
                  />
                ))}
              </div>

              <CustomColors />

              <div className="sheet-label">Surfaces</div>
              <SurfaceRow label="Sidebar" value={s.sidebarStyle} onChange={(v) => set({ sidebarStyle: v })} />
              <SurfaceRow label="Title bar" value={s.titlebarStyle} onChange={(v) => set({ titlebarStyle: v })} />
              <SurfaceRow label="Status bar" value={s.statusStyle} onChange={(v) => set({ statusStyle: v })} />
              <Toggle
                on={s.pureBlack}
                onChange={(pureBlack) => set({ pureBlack })}
                label="Pure black background"
                hint={shownMode === 'dark' ? 'True black behind everything (dark mode)' : 'Applies in dark mode'}
              />
            </>
          )}

          {section === 'layout' && (
            <>
              <div className="sheet-label first">Show</div>
              <Toggle on={s.showTabs} onChange={(showTabs) => set({ showTabs })} label="Tab bar" hint="Open notes across the top" />
              <Toggle on={s.showSidebar} onChange={(showSidebar) => set({ showSidebar })} label="Sidebar" hint="Open notes listed down the side · Ctrl+\" />
              <Toggle on={s.showToolbar} onChange={(showToolbar) => set({ showToolbar })} label="Formatting toolbar" />
              <Toggle on={s.showStatus} onChange={(showStatus) => set({ showStatus })} label="Status bar" />
              <Toggle
                on={s.showQuickActions}
                onChange={(showQuickActions) => set({ showQuickActions })}
                label="Archive and Trash buttons on tabs"
                hint="Shown on hover beside the close button, on tabs and in the sidebar"
              />
              <div className="sheet-label">Sidebar</div>
              <Toggle
                on={s.showToday}
                onChange={(showToday) => set({ showToday })}
                label="Today's scratchpad"
                hint="One note per day (Ctrl+Shift+D). Off removes it from the sidebar, menus and shortcut"
              />
              <Toggle
                on={s.showInbox}
                onChange={(showInbox) => set({ showInbox })}
                label="Inbox"
                hint="Notes you closed without saving to the Library. Off just hides the list; those notes stay in Recently closed and search"
              />
              <Toggle on={s.showRecent} onChange={(showRecent) => set({ showRecent })} label="Recently closed" hint="Everything you closed, newest first (Ctrl+Shift+T reopens)" />
              <Toggle
                on={s.showCounts}
                onChange={(showCounts) => set({ showCounts })}
                label="Counts in the sidebar"
                hint="The numbers beside Open, Library, Trash and so on. Each list still shows its total when you open it"
              />
              <div className="sheet-label">Note colours</div>
              <div className="setting-row">
                <span>Tabs</span>
                <Seg
                  value={s.tabColorStyle}
                  onChange={(tabColorStyle) => set({ tabColorStyle })}
                  options={[{ id: 'background', label: 'Tinted' }, { id: 'icon', label: 'Icon only' }]}
                />
              </div>
              <div className="setting-row">
                <span>Sidebar</span>
                <Seg
                  value={s.sidebarColorStyle}
                  onChange={(sidebarColorStyle) => set({ sidebarColorStyle })}
                  options={[{ id: 'background', label: 'Tinted' }, { id: 'icon', label: 'Icon only' }]}
                />
              </div>
              <div className="setting-row">
                <span>Groups</span>
                <Seg
                  value={s.groupColorStyle}
                  onChange={(groupColorStyle) => set({ groupColorStyle })}
                  options={[{ id: 'background', label: 'Tinted' }, { id: 'outline', label: 'Outline only' }]}
                />
              </div>
              <p className="setting-hint">Right-click a tab or a note in the sidebar to give it a colour, or to put it in a group. Right-click a group's title to change its colour.</p>
            </>
          )}

          {section === 'editor' && (
            <>
              <div className="sheet-label first">New notes</div>
              <Seg
                value={s.defaultFormat}
                onChange={(defaultFormat) => set({ defaultFormat })}
                options={[
                  { id: 'rich', label: 'Rich text', icon: <StickyNote size={14} /> },
                  { id: 'plain', label: 'Plain text', icon: <FileType2 size={14} /> },
                ]}
              />
              <p className="setting-hint">Ctrl+N makes this kind; Ctrl+Shift+N always makes plain text.</p>
              <div className="sheet-label">Rich text</div>
              <Toggle
                on={s.markdownShortcuts}
                onChange={(markdownShortcuts) => set({ markdownShortcuts })}
                label="Markdown shortcuts"
                hint="Typing # , - , 1. , [ ] , > or ``` formats as you type"
              />
              <Toggle on={s.spellcheck} onChange={(spellcheck) => set({ spellcheck })} label="Spellcheck" hint="Right-click a word for suggestions" />
              <Toggle
                on={s.pastePlain}
                onChange={(pastePlain) => set({ pastePlain })}
                label="Paste as plain text by default"
                hint="Off: Ctrl+V keeps formatting and Ctrl+Shift+V pastes plain"
              />
              <div className="sheet-label">Line numbers</div>
              <Toggle
                on={s.lineNumbersRich}
                onChange={(lineNumbersRich) => set({ lineNumbersRich })}
                label="Rich-text notes"
                hint="Numbers each paragraph, heading and list item"
              />
              <Toggle on={s.lineNumbers} onChange={(lineNumbers) => set({ lineNumbers })} label="Plain-text notes" />
              <p className="setting-hint">These are the defaults. Switch any note on or off with the # button in its toolbar, or right-click its tab.</p>
              <div className="sheet-label">Plain text</div>
              <Toggle on={s.wrapPlain} onChange={(wrapPlain) => set({ wrapPlain })} label="Word wrap" />
              <div className="setting-row">
                <span>Tab width</span>
                <Seg
                  value={String(s.tabSize) as '2' | '4' | '8'}
                  onChange={(v) => set({ tabSize: Number(v) })}
                  options={[{ id: '2', label: '2' }, { id: '4', label: '4' }, { id: '8', label: '8' }]}
                />
              </div>
              <TemplatesList />
              <div className="sheet-label">Text size</div>
              <div className="setting-row">
                <input
                  type="range"
                  min={12}
                  max={22}
                  step={1}
                  value={s.editorSize}
                  onChange={(e) => set({ editorSize: Number(e.target.value) })}
                />
                <span className="range-value">{s.editorSize}px</span>
              </div>
            </>
          )}

          {section === 'system' && <SystemSection />}
          {section === 'sync' && <SyncSection libraryName={libraryName} />}

          {section === 'data' && (
            <>
              <div className="sheet-label first">Bring notes in</div>
              <button className="btn wide" onClick={() => { setOpen(false); setImport(true); }} disabled={!isTauri}>
                <Import size={16} /> Import Notepad++ tabs…
              </button>
              <button className="btn wide" onClick={() => { setOpen(false); void openFiles(); }} disabled={!isTauri}>
                <FileUp size={16} /> Open .txt / .md files… <kbd>Ctrl O</kbd>
              </button>
              <div className="sheet-label">Trash</div>
              <div className="setting-row">
                <span>Delete notes in Trash for good</span>
                <select value={s.trashRetentionDays} onChange={(e) => set({ trashRetentionDays: Number(e.target.value) })}>
                  <option value={0}>Never (empty it yourself)</option>
                  <option value={30}>After 30 days</option>
                  <option value={60}>After 60 days</option>
                  <option value={90}>After 90 days</option>
                </select>
              </div>
              <div className="sheet-label">Where your notes live</div>
              <p className="setting-hint">
                Everything is stored on this PC. Notes are in a SQLite database and pasted images are ordinary files beside it. Nothing is
                uploaded.
              </p>
              {dataDir && <code className="path">{dataDir}</code>}
              <button className="btn wide" onClick={() => void backend.openDataDir()} disabled={!isTauri}>
                <FolderOpen size={16} /> Show in Explorer
              </button>
              <BackupSection />
              <ExportSection />
              <CleanupSection />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
