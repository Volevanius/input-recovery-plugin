// Content script entry point. Runs on configured hosts (top frame + all frames).
(function () {
  const ns = window.__irp;
  if (!ns) return;
  if (window.__irpInitialised) return;
  window.__irpInitialised = true;

  // Stash the last right-clicked element so the service worker can ask which
  // element was targeted by the context menu.
  document.addEventListener(
    'contextmenu',
    (ev) => {
      window.__irpLastTarget = ev.target;
    },
    true
  );

  // Run an initial scan, then re-scan periodically to catch editors that load
  // late (Confluence's TinyMCE iframe in particular initialises asynchronously).
  function scanAll() {
    ns.scanAndAttachAuto();
    // Also scan accessible iframes from this frame's perspective.
    document.querySelectorAll('iframe').forEach((f) => {
      try {
        const w = f.contentWindow;
        if (!w || !w.document) return;
        // Bootstrap our namespace inside the iframe by re-running the scan there.
        // Note: the same content script is also injected with all_frames:true,
        // so this is mostly belt-and-suspenders for TinyMCE.
        w.document.querySelectorAll('[contenteditable="true"]').forEach((el) => ns.attach(el));
      } catch {
        // cross-origin: nothing to do
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scanAll, { once: true });
  } else {
    scanAll();
  }

  // Catch dynamically inserted fields.
  const docObserver = new MutationObserver(() => {
    ns.scanAndAttachAuto();
  });
  docObserver.observe(document.documentElement, { childList: true, subtree: true });

  // Periodic safety net for editors that mutate inside cross-frame contexts.
  setInterval(scanAll, 5000);

  // Listen for service-worker messages (manual monitor request, restore probe).
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'irp/monitor-target') {
      const el = window.__irpLastTarget;
      if (!el || !ns.isMonitorable(el)) {
        sendResponse({ ok: false, reason: 'no-target' });
        return;
      }
      const fieldKey = ns.computeFieldKey(el);
      ns.attach(el);
      sendResponse({
        ok: true,
        fieldKey,
        host: location.host,
        pageUrl: location.href,
      });
      return true;
    }
    if (msg && msg.type === 'irp/restore') {
      const el = ns.resolveFieldKey(msg.fieldKey);
      if (!el) {
        sendResponse({ ok: false, reason: 'not-found' });
        return;
      }
      const ok = ns.writeContent(el, msg.kind, msg.content);
      sendResponse({ ok });
      return true;
    }
  });
})();
