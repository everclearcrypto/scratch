import type { NoteFormat, NoteGroup, NoteStatus, TabColor } from '../types';

// Typed bridge to the Rust commands in src-tauri/src. Only used inside the
// desktop app; the browser preview never calls these.

export interface NoteRow {
  id: string;
  title: string | null;
  untitledNumber: number;
  format: NoteFormat;
  plainText: string;
  status: NoteStatus;
  pinned: boolean;
  color: TabColor | null;
  createdAt: number;
  updatedAt: number;
  openedAt: number;
  trashedAt: number | null;
  prevStatus: NoteStatus | null;
  hasImages: boolean;
  tags: string[];
  syntax: string | null;
  lineNumbers?: boolean | null;
  groupId?: string | null;
  contentHlc: string | null;
  conflictOf: string | null;
  conflictDevice: string | null;
}

export interface NoteSave extends Omit<NoteRow, 'hasImages' | 'contentHlc' | 'conflictOf' | 'conflictDevice'> {
  /** Content clock the editor started from (stale saves become conflict copies). */
  baseHlc: string | null;
  /** null = content unchanged/not loaded; keep what is stored. */
  content: string | null;
  hasImages: boolean;
  searchTitle: string;
}

export interface RevisionMeta {
  id: number;
  createdAt: number;
  reason: 'auto' | 'large-change' | 'before-restore' | 'before-convert' | 'before-sync' | 'before-append' | 'manual';
  label: string | null;
  title: string | null;
  format: NoteFormat;
  chars: number;
  preview: string;
}

export interface Revision {
  id: number;
  noteId: string;
  createdAt: number;
  title: string | null;
  format: NoteFormat;
  content: string;
  plainText: string;
}

export interface TagInfo {
  name: string;
  color: TabColor | null;
  count: number;
}

export interface SearchHit {
  id: string;
  /** Matches are wrapped in \u0001 … \u0002. */
  snippet: string;
  attachmentMatch?: boolean;
}

export interface NppTab {
  title: string;
  ext: string;
  text: string;
  source: string;
  unsaved: boolean;
}

export interface OpenedFile {
  name: string;
  ext: string;
  text: string;
}

export interface BackupManifest {
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  createdAt: number;
  library: string;
  kind: string;
  notes: number;
  revisions: number;
  attachments: number;
}

export interface BackupFile {
  path: string;
  name: string;
  size: number;
  modified: number;
  kind: string;
}

export interface AttachmentReport {
  files: number;
  bytes: number;
  unused: { name: string; size: number }[];
  unusedBytes: number;
}

export interface LibraryInfo {
  id: string;
  name: string;
  color: string | null;
}

export interface SyncInfo {
  config: { provider: '' | 'off' | 'folder' | 'gdrive'; folder: string | null; clientId: string | null; clientSecret: string | null; account: string | null };
  libraryId: string;
  deviceId: string;
  deviceName: string;
  lastSync: number | null;
  lastError: string | null;
  devices: Record<string, { name: string; lastSeen: number }>;
}

export interface SyncReport {
  changed: string[];
  deleted: string[];
  conflicts: string[];
  groupsChanged?: boolean;
  uploaded: boolean;
  attachmentsDown: number;
  attachmentsUp: number;
  devices: number;
  provider: string;
}

export interface ExportPayload {
  suggestedName: string;
  defaultExt: 'txt' | 'md' | 'html';
  txt: string;
  md: string;
  html: string;
  attachments: string[];
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

export const backend = {
  loadIndex: () => invoke<NoteRow[]>('load_index'),
  loadContents: (ids: string[]) => invoke<Record<string, string>>('load_contents', { ids }),
  saveNotes: (notes: NoteSave[], libraryId?: string) => invoke<{ hlcs: Record<string, string>; conflicts: string[] }>('save_notes', { notes, libraryId }),
  deleteNotes: (ids: string[], libraryId?: string) => invoke<void>('delete_notes', { ids, libraryId }),
  getKv: (key: string) => invoke<string | null>('get_kv', { key }),
  setKv: (key: string, value: string, libraryId?: string) => invoke<void>('set_kv', { key, value, libraryId }),

  listRevisions: (noteId: string) => invoke<RevisionMeta[]>('list_revisions', { noteId }),
  getRevision: (id: number) => invoke<Revision | null>('get_revision', { id }),
  snapshotNote: (noteId: string, reason: 'manual' | 'before-restore' | 'before-convert', label?: string) =>
    invoke<number | null>('snapshot_note', { noteId, reason, label: label ?? null }),
  labelRevision: (id: number, label: string | null) => invoke<void>('label_revision', { id, label }),

  listTags: () => invoke<TagInfo[]>('list_tags'),
  setTagColor: (name: string, color: TabColor | null) => invoke<void>('set_tag_color', { name, color }),
  renameTag: (from: string, to: string) => invoke<void>('rename_tag', { from, to }),
  deleteTag: (name: string) => invoke<void>('delete_tag', { name }),

  listGroups: () => invoke<NoteGroup[]>('list_groups'),
  saveGroups: (groups: NoteGroup[]) => invoke<void>('save_groups', { groups }),
  deleteGroups: (ids: string[]) => invoke<void>('delete_groups', { ids }),

  searchNotes: (query: string, includeArchived: boolean, includeTrashed: boolean) =>
    invoke<SearchHit[]>('search_notes', { query, includeArchived, includeTrashed }),
  listBacklinks: (ids: string[]) => invoke<string[]>('list_backlinks', { ids }),
  appendCapture: (sourceId: string, destinationId: string, libraryId: string) =>
    invoke<void>('append_capture', { sourceId, destinationId, libraryId }),
  expiredTrash: (days: number) => invoke<string[]>('expired_trash', { days }),

  async saveAttachment(bytes: Uint8Array, ext: string): Promise<string> {
    const core = await import('@tauri-apps/api/core');
    return core.invoke<string>('save_attachment', bytes, { headers: { 'x-ext': ext } });
  },
  pickAttachments: () => invoke<{ file: string; name: string; size: number }[]>('pick_attachments'),
  openAttachment: (file: string, name: string) => invoke<void>('open_attachment', { file, name }),
  saveAttachmentAs: (file: string, name: string) => invoke<string | null>('save_attachment_as', { file, name }),
  exportNote: (payload: ExportPayload) => invoke<string | null>('export_note', { payload }),
  openTextFiles: () => invoke<OpenedFile[]>('open_text_files'),
  scanNotepadpp: () => invoke<NppTab[] | null>('scan_notepadpp'),
  createBackup: (dir: string | null, kind: 'auto' | 'manual', keep: number, stamp: string) =>
    invoke<{ path: string; size: number; manifest: BackupManifest }>('create_backup', { dir, kind, keep, stamp }),
  listBackups: (dir: string | null) => invoke<BackupFile[]>('list_backups', { dir }),
  inspectBackup: (path: string) => invoke<BackupManifest>('inspect_backup', { path }),
  pickBackupFile: () => invoke<string | null>('pick_backup_file'),
  pickFolder: (title: string) => invoke<string | null>('pick_folder', { title }),
  restoreBackup: (path: string, stamp: string) => invoke<BackupManifest>('restore_backup', { path, stamp }),
  writeExport: (root: string, files: { path: string; content: string }[]) => invoke<number>('write_export', { root, files }),
  exportAttachments: (root: string, folder: string, names: string[]) => invoke<number>('export_attachments', { root, folder, names }),
  attachmentReport: () => invoke<AttachmentReport>('attachment_report'),
  deleteUnusedAttachments: () => invoke<AttachmentReport>('delete_unused_attachments'),
  fetchImage: (url: string) => invoke<string>('fetch_image', { url }),
  syncInfo: () => invoke<SyncInfo>('sync_info'),
  syncSetConfig: (provider: 'off' | 'folder' | 'gdrive', folder: string | null) => invoke<void>('sync_set_config', { provider, folder }),
  syncSetDeviceName: (name: string) => invoke<void>('sync_set_device_name', { name }),
  googleConnect: (clientId: string, clientSecret: string) => invoke<string>('google_connect', { clientId, clientSecret }),
  googleDisconnect: () => invoke<void>('google_disconnect'),
  syncNow: () => invoke<SyncReport>('sync_now'),
  getNote: (id: string) => invoke<[NoteRow, string] | null>('get_note', { id }),
  listLibraries: () => invoke<{ active: string; libraries: LibraryInfo[] }>('list_libraries'),
  createLibrary: (name: string) => invoke<LibraryInfo>('create_library', { name }),
  renameLibrary: (id: string, name: string) => invoke<void>('rename_library', { id, name }),
  switchLibrary: (id: string) => invoke<void>('switch_library', { id }),
  dataInfo: () => invoke<{ dataDir: string; libraryDir: string }>('data_info'),
  openDataDir: () => invoke<void>('open_data_dir'),
};
