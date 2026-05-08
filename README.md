# Input Recovery for Confluence/Jira

Chrome (Manifest V3) extension that locally records what you type into rich-text
and plain-text fields on configured Confluence/Jira hosts, so you can recover
your work if the server loses it.

Targets self-hosted **Jira 8.13.22** and **Confluence 7.4.17** out of the box,
plus any field added manually via right-click. Snapshots stay on your device in
`chrome.storage.local`; nothing is sent over the network.

## Install (Ubuntu, unpacked)

1. Clone this repo.
2. Open `chrome://extensions`, enable **Developer mode**.
3. Click **Load unpacked** and select this directory.
4. Click the extension's **Details → Extension options** (or right-click the
   toolbar icon → Options).
5. Add your company hostnames (e.g. `confluence.example.com`,
   `jira.example.com`). Chrome will prompt to grant permission for each.
6. (Optional) adjust retention days (default 7) and per-snapshot byte cap.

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
  than the configured retention window.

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
icons/              placeholder PNG icons (16/32/48/128)
```

## Verifying end-to-end

1. Reload the extension after editing files.
2. Open a Confluence page → **Edit** → type formatted text → wait 2 s → reload
   without saving → open the popup → restore.
3. Open a Jira issue → type into Description and Comment → reload → restore.
4. Right-click any other text field on the configured host →
   **Monitor this field for recovery** → confirm subsequent edits show up in
   the popup.

## Caveats

- If the editor host is served from a different origin than the page (rare on
  self-hosted Jira/Confluence), add that origin to the hostname list as well.
- Restore writes `innerHTML` (rich) or `value` (text) and dispatches `input` /
  `change` events. Some heavily wrapped editors may need a click first to
  re-initialise; if Restore fails the popup falls back to copying so you can
  paste manually.
