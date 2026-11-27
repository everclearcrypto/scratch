import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Shows a small colour dot before any #RRGGBB / #RRGGBBAA code. Clicking the
// dot copies the code. Purely visual: the note text is never changed.

const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6})(?![0-9a-zA-Z])/g;
const key = new PluginKey<DecorationSet>('hexSwatch');

function build(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    for (const m of node.text.matchAll(HEX)) {
      const hex = m[0];
      const from = pos + (m.index ?? 0);
      decos.push(
        Decoration.widget(
          from,
          () => {
            const el = document.createElement('span');
            el.className = 'hex-swatch';
            el.style.setProperty('--swatch', hex);
            el.dataset.hex = hex;
            el.title = `Copy ${hex.toUpperCase()}`;
            el.contentEditable = 'false';
            return el;
          },
          { side: -1, key: `${hex}@${from}`, ignoreSelection: true },
        ),
      );
    }
  });
  return DecorationSet.create(doc, decos);
}

export interface HexSwatchOptions {
  onCopy: (hex: string) => void;
}

export const HexSwatch = Extension.create<HexSwatchOptions>({
  name: 'hexSwatch',
  addOptions() {
    return { onCopy: () => {} };
  },
  addProseMirrorPlugins() {
    const { onCopy } = this.options;
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => build(state.doc),
          apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old),
        },
        props: {
          decorations: (state) => key.getState(state),
          handleDOMEvents: {
            mousedown: (_view, event) => {
              const el = event.target as HTMLElement | null;
              const hex = el?.classList?.contains('hex-swatch') ? el.dataset.hex : undefined;
              if (!hex) return false;
              event.preventDefault();
              void navigator.clipboard.writeText(hex.toUpperCase()).then(() => onCopy(hex.toUpperCase()));
              return true;
            },
          },
        },
      }),
    ];
  },
});
