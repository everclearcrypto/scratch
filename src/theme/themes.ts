// Theme palettes. Each theme supplies a small set of seed colours; every other
// token (hover, borders, selection, soft accents) is derived in CSS with
// color-mix(), so adding a theme means adding one object here.
//
// Community palettes are ports of their published MIT-licensed colour values:
// Catppuccin, Rosé Pine, Tokyo Night, Dracula, Nord, Kanagawa, Everforest.

export type Mode = 'dark' | 'light';

export interface Palette {
  bg0: string; // window base / deepest layer
  bg1: string; // chrome: title bar, sidebar, tab strip
  bg2: string; // editor surface
  bg3: string; // raised: popovers, menus, active tab
  text: string;
  muted: string;
  faint: string;
  a1: string; // gradient start
  a2: string; // gradient middle / primary accent
  a3: string; // gradient end
  link: string;
  mark: string; // default highlight
  danger: string;
  success: string;
  warn: string;
}

export interface ThemeFamily {
  id: string;
  name: string;
  blurb: string;
  dark?: Palette;
  light?: Palette;
}

export const THEMES: ThemeFamily[] = [
  {
    id: 'scratch',
    name: 'Nebula',
    blurb: 'Scratch default',
    dark: {
      bg0: '#0a0b13', bg1: '#0e0f1a', bg2: '#13141f', bg3: '#1b1c2c',
      text: '#e8e9f5', muted: '#a2a4c0', faint: '#676a87',
      a1: '#6ea4ff', a2: '#a47dff', a3: '#ff78c6',
      link: '#8fb6ff', mark: 'rgba(255, 196, 92, 0.28)',
      danger: '#ff6b81', success: '#5fd4a0', warn: '#ffc46b',
    },
    light: {
      bg0: '#e9ebf5', bg1: '#eef0f8', bg2: '#ffffff', bg3: '#ffffff',
      text: '#1a1c2e', muted: '#55587a', faint: '#9093ad',
      a1: '#2f6bff', a2: '#7444ff', a3: '#df3f96',
      link: '#2a55d8', mark: 'rgba(255, 190, 60, 0.38)',
      danger: '#d93654', success: '#1f9a66', warn: '#b7791f',
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    blurb: 'Mocha · Latte',
    dark: {
      bg0: '#11111b', bg1: '#181825', bg2: '#1e1e2e', bg3: '#28283b',
      text: '#cdd6f4', muted: '#a6adc8', faint: '#6c7086',
      a1: '#89b4fa', a2: '#cba6f7', a3: '#f5c2e7',
      link: '#74c7ec', mark: 'rgba(249, 226, 175, 0.26)',
      danger: '#f38ba8', success: '#a6e3a1', warn: '#fab387',
    },
    light: {
      bg0: '#dce0e8', bg1: '#e6e9ef', bg2: '#eff1f5', bg3: '#f8f9fb',
      text: '#4c4f69', muted: '#6c6f85', faint: '#9ca0b0',
      a1: '#1e66f5', a2: '#8839ef', a3: '#ea76cb',
      link: '#209fb5', mark: 'rgba(223, 142, 29, 0.25)',
      danger: '#d20f39', success: '#40a02b', warn: '#df8e1d',
    },
  },
  {
    id: 'rosepine',
    name: 'Rosé Pine',
    blurb: 'Main · Dawn',
    dark: {
      bg0: '#12101c', bg1: '#191724', bg2: '#1f1d2e', bg3: '#26233a',
      text: '#e0def4', muted: '#908caa', faint: '#6e6a86',
      a1: '#9ccfd8', a2: '#c4a7e7', a3: '#eb6f92',
      link: '#9ccfd8', mark: 'rgba(246, 193, 119, 0.26)',
      danger: '#eb6f92', success: '#9ccfd8', warn: '#f6c177',
    },
    light: {
      bg0: '#f2e9e1', bg1: '#f7f0e8', bg2: '#fffaf3', bg3: '#ffffff',
      text: '#575279', muted: '#797593', faint: '#9893a5',
      a1: '#286983', a2: '#907aa9', a3: '#b4637a',
      link: '#286983', mark: 'rgba(234, 157, 52, 0.25)',
      danger: '#b4637a', success: '#56949f', warn: '#ea9d34',
    },
  },
  {
    id: 'tokyonight',
    name: 'Tokyo Night',
    blurb: 'Night',
    dark: {
      bg0: '#121219', bg1: '#16161e', bg2: '#1a1b26', bg3: '#24283b',
      text: '#c0caf5', muted: '#a9b1d6', faint: '#565f89',
      a1: '#7dcfff', a2: '#7aa2f7', a3: '#bb9af7',
      link: '#7dcfff', mark: 'rgba(224, 175, 104, 0.26)',
      danger: '#f7768e', success: '#9ece6a', warn: '#e0af68',
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    blurb: 'Dracula · Alucard',
    dark: {
      bg0: '#191a21', bg1: '#1e1f29', bg2: '#282a36', bg3: '#343746',
      text: '#f8f8f2', muted: '#bcbdd0', faint: '#6272a4',
      a1: '#8be9fd', a2: '#bd93f9', a3: '#ff79c6',
      link: '#8be9fd', mark: 'rgba(241, 250, 140, 0.22)',
      danger: '#ff5555', success: '#50fa7b', warn: '#ffb86c',
    },
    light: {
      bg0: '#f2ecd6', bg1: '#f7f2de', bg2: '#fffbeb', bg3: '#ffffff',
      text: '#1f1f1f', muted: '#5f5d55', faint: '#9a978a',
      a1: '#036a96', a2: '#644ac9', a3: '#a3144d',
      link: '#036a96', mark: 'rgba(132, 110, 21, 0.2)',
      danger: '#cb3a2a', success: '#14710a', warn: '#a34d14',
    },
  },
  {
    id: 'kanagawa',
    name: 'Kanagawa',
    blurb: 'Wave · Lotus',
    dark: {
      bg0: '#16161d', bg1: '#1a1a22', bg2: '#1f1f28', bg3: '#2a2a37',
      text: '#dcd7ba', muted: '#a9a594', faint: '#727169',
      a1: '#7e9cd8', a2: '#957fb8', a3: '#d27e99',
      link: '#7fb4ca', mark: 'rgba(230, 195, 132, 0.24)',
      danger: '#e46876', success: '#98bb6c', warn: '#e6c384',
    },
    light: {
      bg0: '#e7dba0', bg1: '#ede4b6', bg2: '#f2ecbc', bg3: '#f7f3d5',
      text: '#545464', muted: '#716e61', faint: '#a09cac',
      a1: '#4d699b', a2: '#624c83', a3: '#b35b79',
      link: '#4e8ca2', mark: 'rgba(119, 113, 63, 0.2)',
      danger: '#c84053', success: '#6f894e', warn: '#77713f',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    blurb: 'Polar night',
    dark: {
      bg0: '#242933', bg1: '#2a303b', bg2: '#2e3440', bg3: '#3b4252',
      text: '#eceff4', muted: '#b5bfd0', faint: '#6b7589',
      a1: '#88c0d0', a2: '#81a1c1', a3: '#b48ead',
      link: '#88c0d0', mark: 'rgba(235, 203, 139, 0.24)',
      danger: '#bf616a', success: '#a3be8c', warn: '#ebcb8b',
    },
  },
  {
    id: 'everforest',
    name: 'Everforest',
    blurb: 'Forest greens',
    dark: {
      bg0: '#232a2e', bg1: '#293136', bg2: '#2d353b', bg3: '#374247',
      text: '#d3c6aa', muted: '#a8b2a6', faint: '#7a8478',
      a1: '#83c092', a2: '#a7c080', a3: '#dbbc7f',
      link: '#7fbbb3', mark: 'rgba(219, 188, 127, 0.24)',
      danger: '#e67e80', success: '#a7c080', warn: '#dbbc7f',
    },
    light: {
      bg0: '#efebd4', bg1: '#f4f0d9', bg2: '#fdf6e3', bg3: '#fffbef',
      text: '#5c6a72', muted: '#7a8478', faint: '#a6b0a0',
      a1: '#35a77c', a2: '#8da101', a3: '#dfa000',
      link: '#3a94c5', mark: 'rgba(223, 160, 0, 0.22)',
      danger: '#f85552', success: '#8da101', warn: '#dfa000',
    },
  },
  {
    id: 'ember',
    name: 'Ember',
    blurb: 'Warm reds',
    dark: {
      bg0: '#0f0b0b', bg1: '#141010', bg2: '#1a1514', bg3: '#251d1c',
      text: '#f2e8e4', muted: '#b9a39d', faint: '#7a6661',
      a1: '#ffb35c', a2: '#ff6f5e', a3: '#ff4d7d',
      link: '#ff9f7a', mark: 'rgba(255, 179, 92, 0.26)',
      danger: '#ff5a6e', success: '#7fd48a', warn: '#ffb35c',
    },
    light: {
      bg0: '#f3e9e5', bg1: '#f8f0ed', bg2: '#fffaf8', bg3: '#ffffff',
      text: '#2b1d1a', muted: '#6e5953', faint: '#a8948e',
      a1: '#d9730d', a2: '#e0412f', a3: '#c71f5b',
      link: '#c4431f', mark: 'rgba(217, 115, 13, 0.22)',
      danger: '#c8243c', success: '#2f8a4c', warn: '#b45f06',
    },
  },
];

// Accent overrides replace the three gradient stops. Light variants are
// darkened automatically so they stay readable on pale backgrounds.
export interface AccentPreset {
  id: string;
  name: string;
  stops: [string, string, string];
}

export const ACCENTS: AccentPreset[] = [
  { id: 'aurora', name: 'Aurora', stops: ['#6ea4ff', '#a47dff', '#ff78c6'] },
  { id: 'orchid', name: 'Orchid', stops: ['#b07cff', '#e86cff', '#ff8fb0'] },
  { id: 'lagoon', name: 'Lagoon', stops: ['#45d4c8', '#4f9dff', '#8a7bff'] },
  { id: 'sunset', name: 'Sunset', stops: ['#ffb36b', '#ff6b8b', '#c46bff'] },
  { id: 'forest', name: 'Forest', stops: ['#8ddc7a', '#3fc1a5', '#4fb0d9'] },
  { id: 'ember', name: 'Ember', stops: ['#ffc15c', '#ff7a59', '#ff4d6d'] },
];

export function findFamily(id: string): ThemeFamily {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
