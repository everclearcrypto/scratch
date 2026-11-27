// Builds the Scratch Web Clipper for Chromium browsers (Brave, Chrome, Edge) and
// Firefox from one source: browser-extension/dist/chromium and dist/firefox.
// Run by `npm run build` (so the Scratch installer ships both); the version
// follows Scratch's.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// The public key fixes the extension's id (jkknammnfeofbbendodfpmaphgckhnde), which
// Scratch's native-messaging manifest allows. There's no private key: none is
// needed to load the extension unpacked.
const { key } = JSON.parse(readFileSync(join(here, 'key.json'), 'utf8'));

const common = {
  manifest_version: 3,
  name: 'Scratch Web Clipper',
  short_name: 'Scratch Clipper',
  description: 'Send text, images and links from any page to Scratch as a new note.',
  version,
  permissions: ['contextMenus', 'nativeMessaging', 'scripting', 'activeTab', 'storage'],
  // Needed to save copies of images (fetched with the page's cookies) instead of links.
  host_permissions: ['<all_urls>'],
  action: { default_title: 'Scratch Web Clipper', default_popup: 'popup.html', default_icon: { 32: 'icons/32.png', 128: 'icons/128.png' } },
  icons: { 32: 'icons/32.png', 128: 'icons/128.png' },
  commands: {
    'clip-selection': { suggested_key: { default: 'Alt+Shift+S' }, description: 'Send the selected text to Scratch' },
  },
};

const targets = {
  chromium: { ...common, key, background: { service_worker: 'background.js' }, minimum_chrome_version: '116' },
  firefox: {
    ...common,
    background: { scripts: ['background.js'] },
    browser_specific_settings: { gecko: { id: 'clipper@scratch.app', strict_min_version: '128.0' } },
  },
};

for (const [name, manifest] of Object.entries(targets)) {
  const out = join(here, 'dist', name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'icons'), { recursive: true });
  cpSync(join(here, 'src'), out, { recursive: true });
  cpSync(join(root, 'src-tauri', 'icons', '32x32.png'), join(out, 'icons', '32.png'));
  cpSync(join(root, 'src-tauri', 'icons', '128x128.png'), join(out, 'icons', '128.png'));
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}
console.log(`Scratch Web Clipper ${version} → browser-extension/dist/{chromium,firefox}`);
