// Storage helpers used by the service worker and the popup.
// Layout in chrome.storage.local:
//   settings:      { hosts: string[], retentionDays: number, maxBytesPerField: number }
//   manualFields:  { [host]: { [pageKey]: SelectorDescriptor[] } }
//   snapshots:     { [snapshotId]: SnapshotRecord }
//   index:         { [host]: { [pageKey]: { [fieldKey]: snapshotId[] } } }

export const DEFAULT_SETTINGS = {
  hosts: [],
  retentionDays: 7,
  maxBytesPerField: 5_000_000,
};

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

export async function setSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

export async function getManualFields() {
  const { manualFields } = await chrome.storage.local.get('manualFields');
  return manualFields || {};
}

export async function addManualField(host, pageKey, descriptor) {
  const all = await getManualFields();
  const forHost = all[host] || {};
  const list = forHost[pageKey] || [];
  const exists = list.some((d) => d.fieldKey === descriptor.fieldKey);
  if (!exists) list.push(descriptor);
  forHost[pageKey] = list;
  all[host] = forHost;
  await chrome.storage.local.set({ manualFields: all });
}

// Build a stable per-page key that ignores volatile query/fragments commonly
// used by Jira/Confluence to scope the same logical page.
export function pageKeyFromUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    // Confluence: /pages/viewpage.action?pageId=NN  or /display/SPACE/Title
    // Jira: /browse/PROJ-123  or /issues/?selectedIssue=PROJ-123
    const params = u.searchParams;
    const interesting = ['pageId', 'selectedIssue', 'issueKey'];
    const kept = new URLSearchParams();
    for (const k of interesting) {
      const v = params.get(k);
      if (v) kept.set(k, v);
    }
    const q = kept.toString();
    return `${u.origin}${u.pathname}${q ? `?${q}` : ''}`;
  } catch {
    return rawUrl;
  }
}

export function hostFromUrl(rawUrl) {
  try {
    return new URL(rawUrl).host;
  } catch {
    return '';
  }
}

export async function saveSnapshot(record) {
  const id = `${record.ts}-${Math.random().toString(36).slice(2, 8)}`;
  const { snapshots = {}, index = {} } = await chrome.storage.local.get([
    'snapshots',
    'index',
  ]);

  // Skip duplicates of the most recent snapshot for the same field.
  const lastId = index?.[record.host]?.[record.pageKey]?.[record.fieldKey]?.slice(-1)[0];
  if (lastId && snapshots[lastId] && snapshots[lastId].content === record.content) {
    return null;
  }

  // Cap per-field byte size: drop the snapshot if it exceeds the configured cap.
  const settings = await getSettings();
  if (record.content && record.content.length > settings.maxBytesPerField) {
    return null;
  }

  snapshots[id] = record;
  if (!index[record.host]) index[record.host] = {};
  if (!index[record.host][record.pageKey]) index[record.host][record.pageKey] = {};
  if (!index[record.host][record.pageKey][record.fieldKey])
    index[record.host][record.pageKey][record.fieldKey] = [];
  index[record.host][record.pageKey][record.fieldKey].push(id);

  await chrome.storage.local.set({ snapshots, index });
  return id;
}

export async function listSnapshotsForPage(host, pageKey) {
  const { snapshots = {}, index = {} } = await chrome.storage.local.get([
    'snapshots',
    'index',
  ]);
  const fields = index?.[host]?.[pageKey] || {};
  const out = {};
  for (const [fieldKey, ids] of Object.entries(fields)) {
    out[fieldKey] = ids
      .map((id) => ({ id, ...snapshots[id] }))
      .filter((s) => s && s.content !== undefined)
      .sort((a, b) => b.ts - a.ts);
  }
  return out;
}

export async function listRecentForHost(host, limit = 10) {
  const { snapshots = {}, index = {} } = await chrome.storage.local.get([
    'snapshots',
    'index',
  ]);
  const pages = index?.[host] || {};
  const all = [];
  for (const [pageKey, fields] of Object.entries(pages)) {
    for (const [fieldKey, ids] of Object.entries(fields)) {
      const lastId = ids[ids.length - 1];
      const snap = snapshots[lastId];
      if (snap) all.push({ id: lastId, pageKey, fieldKey, ...snap });
    }
  }
  return all.sort((a, b) => b.ts - a.ts).slice(0, limit);
}

export async function getSnapshotById(id) {
  const { snapshots = {} } = await chrome.storage.local.get('snapshots');
  return snapshots[id] || null;
}

export async function pruneOldSnapshots() {
  const settings = await getSettings();
  const cutoff = Date.now() - settings.retentionDays * 24 * 60 * 60 * 1000;
  const { snapshots = {}, index = {} } = await chrome.storage.local.get([
    'snapshots',
    'index',
  ]);

  let removed = 0;
  for (const [id, snap] of Object.entries(snapshots)) {
    if (!snap || snap.ts < cutoff) {
      delete snapshots[id];
      removed++;
    }
  }

  // Rewrite index to reference only surviving ids.
  for (const host of Object.keys(index)) {
    for (const pageKey of Object.keys(index[host])) {
      for (const fieldKey of Object.keys(index[host][pageKey])) {
        const filtered = index[host][pageKey][fieldKey].filter((id) => snapshots[id]);
        if (filtered.length === 0) {
          delete index[host][pageKey][fieldKey];
        } else {
          index[host][pageKey][fieldKey] = filtered;
        }
      }
      if (Object.keys(index[host][pageKey]).length === 0) delete index[host][pageKey];
    }
    if (Object.keys(index[host]).length === 0) delete index[host];
  }

  await chrome.storage.local.set({ snapshots, index });
  return removed;
}

export async function clearAll() {
  await chrome.storage.local.set({ snapshots: {}, index: {}, manualFields: {} });
}

export async function exportAll() {
  const data = await chrome.storage.local.get([
    'settings',
    'manualFields',
    'snapshots',
    'index',
  ]);
  return data;
}
