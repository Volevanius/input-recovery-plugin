// Selector helpers shared by the content script.
// Loaded as a classic content script; everything hangs off window.__irp.
(function () {
  const ns = (window.__irp = window.__irp || {});

  // Selectors that match Confluence 7.4 and Jira 8.13 rich-text/text fields.
  // The content script also walks same-origin iframes so we can reach the
  // TinyMCE body without listing it explicitly.
  ns.AUTO_SELECTORS = [
    // Confluence
    '#content-title',                  // page title
    'textarea#wysiwygTextarea',        // source-mode textarea
    // Jira wiki-renderer textareas
    'textarea#description',
    'textarea#comment',
    'textarea#environment',
    'textarea[name="description"]',
    'textarea[name="comment"]',
    'textarea[name="environment"]',
    // Generic fallbacks within the configured hosts
    'div.aui-textarea[contenteditable="true"]',
    'div.wiki-edit-content[contenteditable="true"]',
  ];

  // Compute a stable selector for an element. Prefer id, then name, then a
  // CSS path with nth-of-type segments. Also captures the iframe path from
  // the top window so the popup can locate the field again.
  ns.computeFieldKey = function computeFieldKey(el) {
    const path = [];
    let node = el;
    while (node && node !== document.body && node !== document.documentElement) {
      path.unshift(segmentFor(node));
      node = node.parentElement;
    }
    const local = path.join(' > ');
    const framePath = computeFramePath();
    return framePath ? `${framePath}::${local}` : local;
  };

  function segmentFor(node) {
    if (node.id) return `#${cssEscape(node.id)}`;
    const tag = node.tagName.toLowerCase();
    if (node.getAttribute('name')) return `${tag}[name="${cssEscape(node.getAttribute('name'))}"]`;
    const parent = node.parentElement;
    if (!parent) return tag;
    const sibs = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
    if (sibs.length === 1) return tag;
    const idx = sibs.indexOf(node) + 1;
    return `${tag}:nth-of-type(${idx})`;
  }

  function cssEscape(s) {
    if (window.CSS && CSS.escape) return CSS.escape(s);
    return String(s).replace(/["\\]/g, '\\$&');
  }

  // Walk up through frame parents to record how to find this frame again.
  function computeFramePath() {
    const segments = [];
    let win = window;
    while (win !== window.top) {
      try {
        const frames = win.parent.document.querySelectorAll('iframe');
        let idx = -1;
        for (let i = 0; i < frames.length; i++) {
          if (frames[i].contentWindow === win) {
            idx = i;
            break;
          }
        }
        const frame = idx >= 0 ? frames[idx] : null;
        if (frame && frame.id) segments.unshift(`iframe#${cssEscape(frame.id)}`);
        else segments.unshift(`iframe:nth-of-type(${idx + 1})`);
        win = win.parent;
      } catch {
        // cross-origin parent: stop and prefix opaque marker
        segments.unshift('iframe:opaque');
        break;
      }
    }
    return segments.join(' >> ');
  }

  // Resolve a field by its stable key starting from a given window.
  ns.resolveFieldKey = function resolveFieldKey(key, root = window) {
    let win = root;
    let local = key;
    if (key.includes('::')) {
      const [framePath, rest] = key.split('::');
      local = rest;
      const segs = framePath.split(' >> ');
      for (const seg of segs) {
        if (!win || !win.document) return null;
        const frames = win.document.querySelectorAll('iframe');
        let target = null;
        const idMatch = seg.match(/^iframe#(.+)$/);
        const idxMatch = seg.match(/^iframe:nth-of-type\((\d+)\)$/);
        if (idMatch) {
          target = win.document.getElementById(idMatch[1]);
        } else if (idxMatch) {
          target = frames[parseInt(idxMatch[1], 10) - 1];
        }
        if (!target || !target.contentWindow) return null;
        try {
          win = target.contentWindow;
          // Touch the document to ensure same-origin access.
          // eslint-disable-next-line no-unused-expressions
          win.document;
        } catch {
          return null;
        }
      }
    }
    try {
      return win.document.querySelector(local);
    } catch {
      return null;
    }
  };

  ns.isMonitorable = function isMonitorable(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea') return true;
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      return type === 'text' || type === 'search' || type === 'url' || type === 'email';
    }
    if (el.isContentEditable) return true;
    return false;
  };

  ns.readContent = function readContent(el) {
    if (!el) return null;
    if (el.isContentEditable) return { kind: 'html', content: el.innerHTML };
    if ('value' in el) return { kind: 'text', content: el.value };
    return null;
  };

  ns.writeContent = function writeContent(el, kind, content) {
    if (!el) return false;
    if (kind === 'html' && el.isContentEditable) {
      el.innerHTML = content;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    if (kind === 'text' && 'value' in el) {
      el.value = content;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    return false;
  };
})();
