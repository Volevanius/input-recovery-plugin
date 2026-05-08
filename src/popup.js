import {
  listSnapshotsForPage,
  listRecentForHost,
  pageKeyFromUrl,
  hostFromUrl,
} from './storage.js';

const statusEl = document.getElementById('status');
const pageEl = document.getElementById('page-snapshots');
const recentEl = document.getElementById('recent-snapshots');
const rowTpl = document.getElementById('snapshot-row-template');

document.getElementById('open-options').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

(async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url) {
    statusEl.textContent = 'No active tab.';
    return;
  }
  const host = hostFromUrl(tab.url);
  const pageKey = pageKeyFromUrl(tab.url);
  statusEl.textContent = `${host} — ${tab.title || ''}`;

  const pageSnaps = await listSnapshotsForPage(host, pageKey);
  renderPageSnapshots(pageEl, pageSnaps, tab.id);

  const recent = await listRecentForHost(host, 10);
  renderRecent(recentEl, recent);
})();

function renderPageSnapshots(container, byField, tabId) {
  container.replaceChildren();
  const fieldKeys = Object.keys(byField);
  if (fieldKeys.length === 0) {
    container.append(emptyMsg('No snapshots saved for this page yet.'));
    return;
  }
  for (const fieldKey of fieldKeys) {
    const snaps = byField[fieldKey];
    const heading = document.createElement('div');
    heading.style.fontSize = '11px';
    heading.style.opacity = '0.7';
    heading.style.margin = '4px 0';
    heading.textContent = `Field: ${fieldKey}`;
    container.append(heading);
    for (const snap of snaps) {
      container.append(buildRow(snap, fieldKey, tabId));
    }
  }
}

function renderRecent(container, snaps) {
  container.replaceChildren();
  if (snaps.length === 0) {
    container.append(emptyMsg('Nothing recent for this host.'));
    return;
  }
  for (const snap of snaps) {
    container.append(buildRow(snap, snap.fieldKey, null, true));
  }
}

function buildRow(snap, fieldKey, tabId, showPage = false) {
  const node = rowTpl.content.firstElementChild.cloneNode(true);
  const titleText = showPage
    ? `${snap.pageTitle || snap.pageKey || ''}`
    : snap.kind === 'html'
      ? 'Rich text'
      : 'Plain text';
  node.querySelector('.title').textContent = titleText;
  node.querySelector('.time').textContent = formatTime(snap.ts);
  node.querySelector('.preview').textContent = previewOf(snap);

  node.querySelector('.copy-html').addEventListener('click', () => {
    copyToClipboard(snap.content, snap.kind === 'html');
    flash(node, 'Copied');
  });
  node.querySelector('.copy-text').addEventListener('click', () => {
    copyToClipboard(textOf(snap), false);
    flash(node, 'Copied');
  });
  const restoreBtn = node.querySelector('.restore');
  if (tabId == null) {
    restoreBtn.disabled = true;
    restoreBtn.title = 'Open the original page to restore';
  } else {
    restoreBtn.addEventListener('click', async () => {
      try {
        const resp = await chrome.tabs.sendMessage(tabId, {
          type: 'irp/restore',
          fieldKey,
          kind: snap.kind,
          content: snap.content,
        });
        flash(node, resp && resp.ok ? 'Restored' : 'Could not find field');
      } catch {
        flash(node, 'Field not found');
      }
    });
  }
  return node;
}

function previewOf(snap) {
  const text = textOf(snap);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

function textOf(snap) {
  if (snap.kind !== 'html') return snap.content || '';
  const parser = new DOMParser();
  const doc = parser.parseFromString(snap.content, 'text/html');
  return doc.body.textContent || '';
}

async function copyToClipboard(content, asHtml) {
  try {
    if (asHtml && window.ClipboardItem) {
      const blobHtml = new Blob([content], { type: 'text/html' });
      const blobText = new Blob([textFromHtml(content)], { type: 'text/plain' });
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobText }),
      ]);
    } else {
      await navigator.clipboard.writeText(content);
    }
  } catch {
    // fallback
    await navigator.clipboard.writeText(content);
  }
}

function textFromHtml(html) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  return doc.body.textContent || '';
}

function formatTime(ts) {
  const d = new Date(ts);
  const today = new Date();
  const sameDay =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
  return sameDay ? d.toLocaleTimeString() : d.toLocaleString();
}

function emptyMsg(text) {
  const div = document.createElement('div');
  div.className = 'empty';
  div.textContent = text;
  return div;
}

function flash(row, text) {
  const status = document.createElement('div');
  status.style.fontSize = '11px';
  status.style.opacity = '0.8';
  status.style.marginTop = '4px';
  status.textContent = text;
  row.append(status);
  setTimeout(() => status.remove(), 1500);
}
