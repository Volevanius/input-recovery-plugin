import {
  getSettings,
  setSettings,
  exportAll,
  clearAll,
} from './storage.js';

const hostsEl = document.getElementById('hosts');
const newHostEl = document.getElementById('new-host');
const retentionEl = document.getElementById('retentionDays');
const maxBytesEl = document.getElementById('maxBytesPerField');
const statusEl = document.getElementById('status');

let settings = null;

(async function init() {
  settings = await getSettings();
  retentionEl.value = settings.retentionDays;
  maxBytesEl.value = settings.maxBytesPerField;
  renderHosts();
})();

function renderHosts() {
  hostsEl.replaceChildren();
  for (const host of settings.hosts) {
    const li = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = host;
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.addEventListener('click', async () => {
      settings = await setSettings({
        hosts: settings.hosts.filter((h) => h !== host),
      });
      await refreshPermissionsAndScripts();
      renderHosts();
    });
    li.append(code, remove);
    hostsEl.append(li);
  }
}

document.getElementById('add-host').addEventListener('click', async () => {
  const value = newHostEl.value.trim().toLowerCase();
  if (!value) return;
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(value)) {
    setStatus('Invalid hostname.', true);
    return;
  }
  if (settings.hosts.includes(value)) {
    setStatus('Already added.');
    return;
  }
  const origins = [`*://${value}/*`];
  const granted = await chrome.permissions.request({ origins });
  if (!granted) {
    setStatus('Permission was not granted.', true);
    return;
  }
  settings = await setSettings({ hosts: [...settings.hosts, value] });
  await refreshPermissionsAndScripts();
  newHostEl.value = '';
  renderHosts();
  setStatus(`Added ${value}.`);
});

retentionEl.addEventListener('change', async () => {
  const v = Math.max(1, Math.min(90, Number(retentionEl.value) || 7));
  retentionEl.value = v;
  settings = await setSettings({ retentionDays: v });
  await refreshPermissionsAndScripts();
  setStatus('Retention updated.');
});

maxBytesEl.addEventListener('change', async () => {
  const v = Math.max(10_000, Number(maxBytesEl.value) || 5_000_000);
  maxBytesEl.value = v;
  settings = await setSettings({ maxBytesPerField: v });
  setStatus('Max bytes updated.');
});

document.getElementById('run-gc').addEventListener('click', async () => {
  const resp = await chrome.runtime.sendMessage({ type: 'irp/run-gc' });
  setStatus(`Pruned ${resp?.removed ?? 0} snapshots.`);
});

document.getElementById('export').addEventListener('click', async () => {
  const data = await exportAll();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `input-recovery-${Date.now()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

document.getElementById('clear').addEventListener('click', async () => {
  if (!confirm('Delete every saved snapshot? This cannot be undone.')) return;
  await clearAll();
  setStatus('Cleared.');
});

async function refreshPermissionsAndScripts() {
  // Tell the SW to re-register content scripts after settings change.
  try {
    await chrome.runtime.sendMessage({ type: 'irp/settings-changed' });
  } catch {
    // SW may be inactive; it'll re-register on next event.
  }
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.style.color = isError ? '#c33' : '';
  setTimeout(() => {
    if (statusEl.textContent === text) statusEl.textContent = '';
  }, 4000);
}
