import { Node, mergeAttributes } from '@tiptap/core';

// A non-image file attached to a note, shown as a card. The file lives in the
// library's attachment store; `src` is `att:<sha256>.<ext>`.

export interface FileAttachmentAttrs {
  src: string;
  name: string;
  size: number;
}

export function formatSize(bytes: number): string {
  if (!bytes) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

const KIND: [RegExp, string][] = [
  [/\.(pdf)$/i, 'PDF'],
  [/\.(zip|7z|rar|tar|gz)$/i, 'Archive'],
  [/\.(xlsx?|csv|ods)$/i, 'Spreadsheet'],
  [/\.(docx?|odt|rtf)$/i, 'Document'],
  [/\.(pptx?|odp|key)$/i, 'Slides'],
  [/\.(txt|md|log|json)$/i, 'Text'],
  [/\.(mp3|wav|flac|m4a|ogg)$/i, 'Audio'],
  [/\.(mp4|mov|mkv|webm|avi)$/i, 'Video'],
];
export const fileKind = (name: string) => KIND.find(([re]) => re.test(name))?.[1] ?? 'File';

export interface FileAttachmentOptions {
  onOpen: (attrs: FileAttachmentAttrs) => void;
  onSaveAs: (attrs: FileAttachmentAttrs) => void;
}

export const FileAttachment = Node.create<FileAttachmentOptions>({
  name: 'fileAttachment',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { onOpen: () => {}, onSaveAs: () => {} };
  },

  addAttributes() {
    return {
      src: { default: null, parseHTML: (el) => el.getAttribute('data-src') },
      name: { default: 'file', parseHTML: (el) => el.getAttribute('data-name') ?? 'file' },
      size: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-size') ?? 0) },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="file-attachment"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { src, name, size } = node.attrs as FileAttachmentAttrs;
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'file-attachment', 'data-src': src, 'data-name': name, 'data-size': String(size), class: 'file-card' }),
      `📎 ${name}${size ? ` (${formatSize(size)})` : ''}`,
    ];
  },

  renderMarkdown: (node: { attrs?: Record<string, unknown> }) => {
    const a = (node.attrs ?? {}) as unknown as FileAttachmentAttrs;
    return `[📎 ${a.name}](${a.src})`;
  },

  addNodeView() {
    return ({ node }) => {
      const attrs = node.attrs as FileAttachmentAttrs;
      const dom = document.createElement('div');
      dom.className = 'file-card';
      dom.contentEditable = 'false';
      dom.dataset.type = 'file-attachment';
      const icon = document.createElement('span');
      icon.className = 'fc-icon';
      icon.textContent = fileKind(attrs.name).slice(0, 3).toUpperCase();
      const text = document.createElement('span');
      text.className = 'fc-text';
      const title = document.createElement('span');
      title.className = 'fc-name';
      title.textContent = attrs.name;
      const meta = document.createElement('span');
      meta.className = 'fc-meta';
      meta.textContent = [fileKind(attrs.name), formatSize(attrs.size)].filter(Boolean).join(' · ');
      text.append(title, meta);
      const btn = (label: string, fn: () => void) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          fn();
        });
        return b;
      };
      const actions = document.createElement('span');
      actions.className = 'fc-actions';
      actions.append(btn('Open', () => this.options.onOpen(attrs)), btn('Save as…', () => this.options.onSaveAs(attrs)));
      dom.append(icon, text, actions);
      dom.addEventListener('dblclick', () => this.options.onOpen(attrs));
      return { dom };
    };
  },
});
