const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

function setStatus(kind, text) {
  $('status').className = `status ${kind}`;
  $('status-text').textContent = text;
}

function showResult(r, append) {
  const el = $('result');
  el.hidden = false;
  el.className = `result ${r.ok ? 'ok' : 'bad'}`;
  el.textContent = r.ok ? (append ? 'Choose the destination note in Scratch.' : 'Saved to Scratch ✓') : r.error;
}

async function activeTab() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function run(kind) {
  const appendOption = $('append-to-note');
  const append = appendOption.checked;
  const controls = [...document.querySelectorAll('.actions button'), appendOption];
  controls.forEach((control) => { control.disabled = true; });
  try {
    const tab = await activeTab();
    // Older background workers ignored the append flag on a regular clip.
    // A separate message makes a stale worker fail before it sends anything.
    const r = await api.runtime.sendMessage({ type: append ? 'clip-append' : 'clip', kind, tab });
    if (!r) throw new Error('The clipper did not answer.');
    showResult(r, append);
    if (r.ok) setTimeout(() => window.close(), 900);
  } catch (error) {
    showResult({ ok: false, error: append
      ? 'Reload Scratch Web Clipper on your browser’s Extensions page, then try again.'
      : String(error?.message || error) }, append);
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
}

$('send-selection').addEventListener('click', () => run('selection'));
$('send-page').addEventListener('click', () => run('page'));

(async () => {
  const r = await api.runtime.sendMessage({ type: 'ping' });
  if (r?.ok) setStatus('ok', `Connected to Scratch ${r.version}`);
  else setStatus('bad', r?.error || 'Scratch didn’t answer.');

  // Firefox asks for site access separately; without it images are saved as links.
  const all = { origins: ['<all_urls>'] };
  if (api.permissions && !(await api.permissions.contains(all))) {
    $('perm').hidden = false;
    $('grant').addEventListener('click', async () => {
      if (await api.permissions.request(all)) $('perm').hidden = true;
    });
  }
})();
