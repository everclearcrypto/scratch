# Scratch Web Clipper

A browser extension that sends text, images and links to Scratch. Each clip opens as a new tab in Scratch, named after the page, with a link back to it.

- Highlight text → right-click → **Send to Scratch** (or **Alt+Shift+S**)
- Right-click an image → **Save image to Scratch**
- Right-click a link → **Send link to Scratch**; right-click the page → **Send page link to Scratch**
- Toolbar button: connection status and the same actions
- Check **Choose a note to append to in Scratch** in the popup to pick a destination in the active library. A clip remains a scratchpad if you cancel.

Works in Brave, Chrome, Edge (and other Chromium browsers) and Firefox 128+.

## Install (unpacked)

Scratch ships the extension. Settings → System → **Web clipper** shows the folder and the steps.

- **Brave / Chrome / Edge:** open `brave://extensions` (or `chrome://`, `edge://`), turn on **Developer mode**, **Load unpacked**, pick the `chromium` folder.
- **Firefox:** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → `manifest.json` in the `firefox` folder. Firefox only keeps unsigned add-ons until it restarts; a permanent install needs Mozilla signing (free, "unlisted", via addons.mozilla.org).

Scratch 0.9 or newer must have been started once on the PC: that's when it tells the browsers where to find it.

After updating Scratch, reload the clipper from your browser's extensions page or restart the browser to pick up the updated extension files.

## How it connects

Native messaging: the browser starts `scratch.exe` (registered per user under `HKCU\Software\<browser>\NativeMessagingHosts\app.scratchpad.clipper`) and exchanges JSON over stdin/stdout. Only this extension's id (`jkknammnfeofbbendodfpmaphgckhnde`, fixed by the public key in `key.json`; `clipper@scratch.app` in Firefox) is allowed. No server, no network. See ARCHITECTURE.md → Web clipper.

## Building

`node browser-extension/build.mjs` writes `dist/chromium` and `dist/firefox` (also run by every Scratch build, which bundles them). Sources are in `src/`; the version follows Scratch's.
