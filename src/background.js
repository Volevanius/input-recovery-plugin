// Service worker: context menu, dynamic content-script registration, GC.
import {
  saveSnapshot,
  pruneOldSnapshots,
  getSettings,
  setSettings,
  addManualField,
  pageKeyFromUrl,
  hostFromUrl,
} from './storage.js';

const CONTENT_SCRIPT_ID = 'irp-content';
const CONTEXT_MENU_ID = 'irp-monitor-field';

async function registerContentScripts() {
  const { hosts } = await getSettings();
  const matches = hosts.map((h) => `*://${h}/*`);

  // Remove existing registration before re-registering.
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [CONTENT_SCRIPT_ID],
    });
    if (existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
    }
  } catch {
    // first run - nothing registered
  }

  if (matches.length === 0) return;

  // Verify we actually have permission for these hosts before registering;
  // chrome.scripting.registerContentScripts will throw otherwise.
  const granted = await chrome.permissions.contains({
    origins: matches.map((m) => m),
  });
  if (!granted) {
    return;
  }

  await chrome.scripting.registerContentScripts([
    {
      id: CONTENT_SCRIPT_ID,
      matches,
      js: ['src/selectors.js', 'src/recorder.js', 'src/content.js'],
      runAt: 'document_idle',
      allFrames: true,
      persistAcrossSessions: true,
      world: 'ISOLATED',
    },
  ]);
}

function setupContextMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Monitor this field for recovery',
      contexts: ['editable', 'frame', 'page'],
    });
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  setupContextMenu();
  await registerContentScripts();
  await pruneOldSnapshots();
});

chrome.runtime.onStartup.addListener(async () => {
  setupContextMenu();
  await registerContentScripts();
  await pruneOldSnapshots();
});

// Hourly GC; create the alarm idempotently.
chrome.alarms.create?.('irp-gc', { periodInMinutes: 60 });
chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === 'irp-gc') pruneOldSnapshots();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !tab || !tab.id) return;
  try {
    const resp = await chrome.tabs.sendMessage(tab.id, { type: 'irp/monitor-target' });
    if (resp && resp.ok) {
      const pageKey = pageKeyFromUrl(resp.pageUrl);
      await addManualField(resp.host, pageKey, { fieldKey: resp.fieldKey });
    }
  } catch (e) {
    // tab may have navigated; ignore
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'irp/snapshot') {
    const url = sender?.tab?.url || msg.record?.pageUrl || '';
    const host = hostFromUrl(url) || msg.record.host;
    const pageKey = pageKeyFromUrl(url);
    saveSnapshot({ ...msg.record, host, pageKey })
      .then((id) => sendResponse({ ok: true, id }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'irp/settings-changed') {
    (async () => {
      if (msg.settings) await setSettings(msg.settings);
      await registerContentScripts();
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (msg.type === 'irp/run-gc') {
    pruneOldSnapshots().then((n) => sendResponse({ ok: true, removed: n }));
    return true;
  }
});
