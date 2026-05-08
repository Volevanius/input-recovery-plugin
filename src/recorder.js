// Recorder: attaches input/mutation listeners and emits debounced snapshots
// to the service worker.
(function () {
  const ns = (window.__irp = window.__irp || {});
  const DEBOUNCE_MS = 1500;

  const tracked = new WeakMap(); // element -> { fieldKey, lastContent, timer, observer }

  ns.attach = function attach(el) {
    if (!el || tracked.has(el)) return;
    if (!ns.isMonitorable(el)) return;

    const fieldKey = ns.computeFieldKey(el);
    const state = { fieldKey, lastContent: null, timer: null, observer: null };
    tracked.set(el, state);

    const onChange = () => {
      if (state.timer) clearTimeout(state.timer);
      state.timer = setTimeout(() => snapshot(el, state), DEBOUNCE_MS);
    };

    el.addEventListener('input', onChange, true);
    el.addEventListener('blur', () => {
      if (state.timer) clearTimeout(state.timer);
      snapshot(el, state);
    }, true);

    if (el.isContentEditable) {
      const observer = new MutationObserver(onChange);
      observer.observe(el, { childList: true, characterData: true, subtree: true });
      state.observer = observer;
    }
  };

  function snapshot(el, state) {
    state.timer = null;
    const read = ns.readContent(el);
    if (!read) return;
    const { kind, content } = read;
    if (!content || content === state.lastContent) return;
    state.lastContent = content;

    try {
      chrome.runtime.sendMessage({
        type: 'irp/snapshot',
        record: {
          fieldKey: state.fieldKey,
          kind,
          content,
          ts: Date.now(),
          pageUrl: location.href,
          pageTitle: document.title,
          host: location.host,
        },
      });
    } catch (e) {
      // SW asleep / context invalidated - try again on next event.
    }
  }

  // Scan the current document for auto-monitorable fields and attach.
  ns.scanAndAttachAuto = function scanAndAttachAuto() {
    const seen = new Set();
    for (const sel of ns.AUTO_SELECTORS) {
      try {
        document.querySelectorAll(sel).forEach((el) => {
          if (!seen.has(el)) {
            seen.add(el);
            ns.attach(el);
          }
        });
      } catch {
        // bad selector - ignore
      }
    }
    // Also attach any contenteditable inside this frame (covers TinyMCE body).
    document.querySelectorAll('[contenteditable="true"]').forEach((el) => {
      if (!seen.has(el)) {
        seen.add(el);
        ns.attach(el);
      }
    });
  };

  // Walk same-origin iframes and run a callback inside each.
  ns.forEachAccessibleFrame = function forEachAccessibleFrame(cb) {
    cb(window);
    const frames = document.querySelectorAll('iframe');
    frames.forEach((f) => {
      try {
        const w = f.contentWindow;
        if (!w || !w.document) return;
        cb(w);
      } catch {
        // cross-origin
      }
    });
  };
})();
