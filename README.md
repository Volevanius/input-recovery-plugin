# Input Recovery for Confluence/Jira

Chrome (Manifest V3) extension that locally records what you type into rich-text
and plain-text fields on configured Confluence/Jira hosts, so you can recover
your work if the server loses it.

Targets self-hosted **Jira 8.13.22** and **Confluence 7.4.17** out of the box,
plus any field added manually via right-click. Snapshots stay on your device in
`chrome.storage.local`; nothing is sent over the network.

---

## Install

### Option A — Download the release zip (recommended for non-developers)

1. Go to the repo's **Releases** page and download the latest
   `input-recovery-plugin-vX.Y.Z.zip`.
2. Unzip it somewhere stable (e.g. `~/chrome-extensions/input-recovery-plugin/`).
   Do **not** delete this folder later — Chrome loads the extension from it on
   every browser start.
3. Open `chrome://extensions` in Chrome.
4. Toggle **Developer mode** on (top-right).
5. Click **Load unpacked** and pick the folder you unzipped.
6. Pin the extension to the toolbar via the puzzle-piece icon → pin "Input
   Recovery".
7. Right-click the toolbar icon → **Options**, then add your Confluence/Jira
   hostnames (e.g. `confluence.example.com`, `jira.example.com`). Chrome will
   prompt to grant permission for each host — click **Allow**.
8. Reload your Confluence/Jira tabs once. Done.

### Option B — Clone and load unpacked (for developers)

```bash
git clone https://github.com/volevanius/input-recovery-plugin.git
```

Then follow steps 3-8 above, picking the cloned directory in step 5.

### Updating

- Release zip: download the new zip, unzip over the same folder (or to a new
  one and update the path in `chrome://extensions` → **Details** → **Load
  unpacked**), then click the reload icon for the extension.
- Cloned repo: `git pull`, then click reload on the extension card.

### Uninstall

`chrome://extensions` → **Remove** on the extension card. All locally stored
snapshots are deleted with it.

---

## How it works

- A content script is injected only on the configured hosts (top frame plus
  same-origin iframes — covers Confluence's TinyMCE editor frame).
- Known Jira/Confluence fields are auto-monitored. Any other field can be added
  via right-click → **Monitor this field for recovery**.
- Each field is snapshotted 1.5 s after the last edit (also on blur). Identical
  consecutive snapshots are skipped.
- Click the toolbar icon to see snapshots for the current page, with **Copy
  HTML**, **Copy text**, and **Restore** buttons. The popup also lists the
  most recent snapshots from anywhere on the same host.
- A garbage-collection pass runs hourly and on startup, dropping anything older
  than the configured retention window (default 7 days).

## Privacy

Snapshots are stored only in `chrome.storage.local` on this machine. The
extension makes no network requests of its own. The options page has buttons to
**Export all data (JSON)** and **Clear all snapshots** if you want to inspect or
wipe what's stored.

## File layout

```
manifest.json
src/
  background.js     service worker: context menu, GC, dynamic registration
  content.js        content-script entry
  recorder.js       debounced input/mutation recorder
  selectors.js      Confluence/Jira selectors + stable selector path
  storage.js        snapshot read/write/prune helpers
  popup.html/js/css recovery UI
  options.html/js   hostname + retention configuration
icons/              16/32/48/128 PNG icons
test/
  build-ext.mjs     patches a copy of the extension for end-to-end tests
  fixture/          local HTML page mimicking Confluence/Jira fields
  run-test.mjs      Playwright-driven e2e test
scripts/
  package.mjs       builds dist/input-recovery-plugin-vX.Y.Z.zip
.github/workflows/
  test.yml          runs e2e test on PR / push to main
  release.yml       builds and publishes the zip on tag push
```

## Development

```bash
npm install
npm test                 # runs the Playwright e2e test under xvfb-friendly Chromium
npm run package          # builds dist/input-recovery-plugin-vX.Y.Z.zip
```

The test harness writes a patched copy of the extension into `test/.tmp/ext`
(adds a static `host_permissions` and `content_scripts` block for the test
fixture origin so we don't need to drive the user-gesture permission dialog).
The shipped extension is unchanged.

## Releasing

1. Bump `version` in `manifest.json`.
2. Commit and tag:
   ```bash
   git tag v0.1.1
   git push origin v0.1.1
   ```
3. The `release` workflow builds the zip, attaches it to a new GitHub release,
   and auto-generates the changelog.

You can also trigger a manual build from the **Actions → release** workflow
(`workflow_dispatch`); that uploads the zip as an artifact without creating a
release.

## Caveats

- If the editor host is served from a different origin than the page (rare on
  self-hosted Jira/Confluence), add that origin to the hostname list as well.
- Restore writes `innerHTML` (rich) or `value` (text) and dispatches `input` /
  `change` events. Some heavily wrapped editors may need a click first to
  re-initialise; if Restore fails the popup falls back to copying so you can
  paste manually.
