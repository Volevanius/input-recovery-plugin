// End-to-end test: loads the extension into Chromium, types into a fixture
// page that mimics Confluence/Jira fields, and verifies snapshots are saved
// and restorable.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = resolve(here, 'fixture');
const EXT_DIR = resolve(here, '.tmp/ext');

// Build / refresh the patched extension copy before running the test.
execSync(`node ${resolve(here, 'build-ext.mjs')}`, { stdio: 'inherit' });

function startServer() {
  const server = http.createServer((req, res) => {
    const url = req.url === '/' ? '/index.html' : req.url;
    const filePath = path.join(FIXTURE_DIR, url);
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      const ext = path.extname(filePath);
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
      res.writeHead(200, { 'content-type': types[ext] || 'text/plain' });
      res.end(data);
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, port: server.address().port })));
}

let failed = 0;
function fail(msg) { console.error('FAIL:', msg); failed++; }
function ok(msg) { console.log('PASS:', msg); }

async function getServiceWorker(context) {
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 10_000 });
  return sw;
}

(async () => {
  const { server, port } = await startServer();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irp-prof-'));

  const launchArgs = [
    `--disable-extensions-except=${EXT_DIR}`,
    `--load-extension=${EXT_DIR}`,
    '--no-sandbox',
    '--disable-dev-shm-usage',
  ];
  const launchOpts = { headless: false, args: launchArgs };
  if (process.env.IRP_CHROME_PATH) launchOpts.executablePath = process.env.IRP_CHROME_PATH;

  const context = await chromium.launchPersistentContext(profileDir, launchOpts);

  try {
    const sw = await getServiceWorker(context);
    console.log('Service worker URL:', sw.url());

    const page = context.pages()[0] || await context.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') console.log('[page error]', m.text());
    });

    await page.goto(`http://127.0.0.1:${port}/index.html`);
    await page.waitForLoadState('domcontentloaded');

    await page.locator('#content-title').click();
    await page.keyboard.type('Hello title', { delay: 20 });

    await page.locator('#description').click();
    await page.keyboard.type('First line of description.', { delay: 20 });

    const frame = page.frameLocator('#wysiwygTextarea_ifr');
    await frame.locator('#tinymce').click();
    await page.keyboard.type('Bold body text', { delay: 20 });
    await page.evaluate(() => {
      const f = document.getElementById('wysiwygTextarea_ifr');
      const doc = f.contentDocument;
      doc.execCommand('selectAll');
      doc.execCommand('bold');
    });
    await frame.locator('#tinymce').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' more', { delay: 20 });

    await page.waitForTimeout(2500);

    let storage = await sw.evaluate(async () => chrome.storage.local.get(['snapshots', 'index']));
    const snaps = Object.values(storage.snapshots || {});
    console.log(`Captured ${snaps.length} snapshots after typing.`);
    const byField = {};
    for (const s of snaps) (byField[s.fieldKey] ||= []).push(s);
    console.log('Field keys:', Object.keys(byField));

    if (snaps.length >= 3) ok(`captured ${snaps.length} snapshots across ${Object.keys(byField).length} fields`);
    else fail('expected at least 3 snapshots');

    const titleSnap = snaps.find((s) => s.fieldKey.includes('#content-title') && s.kind === 'text');
    titleSnap?.content === 'Hello title' ? ok('title snapshot text matches') : fail(`title snap: ${JSON.stringify(titleSnap)}`);

    const descSnap = snaps.find((s) => s.fieldKey.includes('#description') && s.kind === 'text');
    descSnap?.content?.startsWith('First line of description') ? ok('description textarea snapshot captured') : fail(`desc snap: ${JSON.stringify(descSnap)}`);

    const bodySnap = snaps.filter((s) => s.kind === 'html').sort((a, b) => b.ts - a.ts)[0];
    if (bodySnap && /<(b|strong)>/i.test(bodySnap.content) && bodySnap.content.includes('Bold body text')) {
      ok(`contenteditable snapshot preserves HTML formatting: ${bodySnap.content.slice(0, 120)}`);
    } else {
      fail(`HTML snapshot missing bold: ${bodySnap?.content || '(none)'}`);
    }

    const host = `127.0.0.1:${port}`;
    const pageEntries = storage.index?.[host] || {};
    const indexFieldCount = Object.values(pageEntries).reduce((acc, p) => acc + Object.keys(p).length, 0);
    indexFieldCount >= 3 ? ok(`index has ${indexFieldCount} fields under ${host}`) : fail(`index missing entries: ${JSON.stringify(pageEntries)}`);

    // Restore round-trip
    await page.locator('#description').fill('');
    const tabId = await sw.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((t) => t.url && t.url.startsWith('http://127.0.0.1'))?.id;
    });
    const restoreResp = await sw.evaluate(async ({ tabId, fieldKey, kind, content }) => {
      return await chrome.tabs.sendMessage(tabId, { type: 'irp/restore', fieldKey, kind, content });
    }, { tabId, fieldKey: descSnap.fieldKey, kind: 'text', content: descSnap.content });
    restoreResp?.ok ? ok('restore message succeeded') : fail(`restore failed: ${JSON.stringify(restoreResp)}`);
    const restoredValue = await page.locator('#description').inputValue();
    restoredValue === descSnap.content ? ok('description textarea restored') : fail(`restored value mismatch: ${restoredValue}`);

    // GC via the real options page
    await sw.evaluate(async () => {
      const { snapshots } = await chrome.storage.local.get('snapshots');
      const long = 30 * 24 * 60 * 60 * 1000;
      for (const id of Object.keys(snapshots)) snapshots[id].ts -= long;
      await chrome.storage.local.set({ snapshots });
    });
    const extId = sw.url().split('/')[2];
    const optionsPage = await context.newPage();
    await optionsPage.goto(`chrome-extension://${extId}/src/options.html`);
    await optionsPage.locator('#run-gc').click();
    await optionsPage.waitForTimeout(500);
    const statusText = await optionsPage.locator('#status').textContent();
    storage = await sw.evaluate(async () => chrome.storage.local.get(['snapshots']));
    const remaining = Object.keys(storage.snapshots || {}).length;
    remaining === 0 ? ok(`GC pruned everything older than retention window ("${statusText}")`) : fail(`GC left ${remaining}`);
  } finally {
    await context.close();
    server.close();
  }

  if (failed > 0) {
    console.error(`\n${failed} assertion(s) failed.`);
    process.exit(1);
  }
  console.log('\nAll assertions passed.');
})();
