const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

function setStatus(kind, text) {
  $('status').className = `status ${kind}`;
  $('status-text').textContent = text;
}

function showResult(r) {
  const el = $('result');
  el.hidden = false;
  el.className = `result ${r.ok ? 'ok' : 'bad'}`;
  el.textContent = r.ok ? 'Saved to Scratch ✓' : r.error;
}

async function activeTab() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function run(kind) {
  const tab = await activeTab();
  for (const b of document.querySelectorAll('.actions button')) b.disabled = true;
  const r = await api.runtime.sendMessage({ type: 'clip', kind, tab, append: $('append-to-note').checked });
  showResult(r);
  for (const b of document.querySelectorAll('.actions button')) b.disabled = false;
  if (r.ok) setTimeout(() => window.close(), 900);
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
