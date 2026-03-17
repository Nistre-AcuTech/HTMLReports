export function getEditingScript(): string {
  return `<script data-injected>
(function() {
  // Primary selectors: elements we always want editable
  var EDITABLE_SELECTORS = 'h1,h2,h3,h4,h5,h6,p,span,td,th,li,caption,blockquote,figcaption,a,label,dt,dd,summary';
  // Elements that should never be made editable
  var NON_EDITABLE = 'script,style,link,meta,img,hr,br,svg,iframe,video,audio,canvas,input,select,textarea,button,noscript,object,embed';
  // Block-level tags that indicate "this element has structure, recurse into children instead"
  var BLOCK_TAGS = ['DIV','SECTION','ARTICLE','MAIN','NAV','ASIDE','HEADER','FOOTER','FORM','FIELDSET','DETAILS','FIGURE','TABLE','THEAD','TBODY','TFOOT','TR','UL','OL','DL','BLOCKQUOTE'];

  // Row highlight cycle: none -> highlight (green) -> caution (amber) -> danger (red) -> none
  var HIGHLIGHT_CLASSES = ['', 'highlight', 'caution', 'danger'];
  var HIGHLIGHT_COLORS = { '': 'none', 'highlight': '#dcfce7', 'caution': '#fef9c3', 'danger': '#fee2e2' };
  var HIGHLIGHT_LABELS = { '': '\\u25cb', 'highlight': '\\u1f7e2', 'caution': '\\u1f7e1', 'danger': '\\u1f534' };

  var activeElement = null;
  var toolbar = null;
  var hoveredEl = null;
  var debounceTimer = null;
  var svgEditOverlay = null;

  // Notify parent that the script is ready
  window.parent.postMessage({ type: 'ready' }, '*');

  // --- Create floating toolbar ---
  function createToolbar() {
    toolbar = document.createElement('div');
    toolbar.id = '__edit-toolbar';
    toolbar.style.cssText = 'position:fixed;top:-200px;left:0;z-index:99999;background:#1e293b;border-radius:8px;padding:4px 6px;display:flex;gap:2px;align-items:center;box-shadow:0 4px 16px rgba(0,0,0,0.25);opacity:0;pointer-events:none;transition:opacity 0.15s;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;';

    var buttons = [
      { cmd: 'bold',          label: 'B',   extra: 'font-weight:700;', tip: 'Bold (Ctrl+B)' },
      { cmd: 'italic',        label: 'I',   extra: 'font-style:italic;', tip: 'Italic (Ctrl+I)' },
      { cmd: 'underline',     label: 'U',   extra: 'text-decoration:underline;', tip: 'Underline (Ctrl+U)' },
      { cmd: 'strikeThrough', label: 'S',   extra: 'text-decoration:line-through;', tip: 'Strikethrough' },
      { sep: true },
      { cmd: 'justifyLeft',   label: '\\u2190', extra: '', tip: 'Align left' },
      { cmd: 'justifyCenter', label: '\\u2194', extra: '', tip: 'Align center' },
      { cmd: 'justifyRight',  label: '\\u2192', extra: '', tip: 'Align right' },
      { sep: true },
      { cmd: 'removeFormat',  label: '\\u2718', extra: '', tip: 'Remove formatting' },
    ];

    buttons.forEach(function(b) {
      if (b.sep) {
        var sep = document.createElement('div');
        sep.style.cssText = 'width:1px;height:20px;background:#475569;margin:0 4px;';
        toolbar.appendChild(sep);
        return;
      }
      var btn = document.createElement('button');
      btn.textContent = b.label;
      btn.setAttribute('data-cmd', b.cmd);
      btn.title = b.tip || '';
      btn.style.cssText = 'background:none;border:none;color:#e2e8f0;padding:4px 8px;border-radius:4px;cursor:pointer;font-size:13px;min-width:28px;line-height:1;' + (b.extra || '');
      btn.addEventListener('mouseenter', function() { if (this.style.background !== 'rgb(59, 130, 246)') this.style.background = '#334155'; });
      btn.addEventListener('mouseleave', function() { if (this.style.background !== 'rgb(59, 130, 246)') this.style.background = 'none'; });
      btn.addEventListener('mousedown', function(e) {
        e.preventDefault();
        document.execCommand(b.cmd, false, null);
        scheduleNotify();
        updateToolbarState();
      });
      toolbar.appendChild(btn);
    });

    // --- Row Highlight button (only visible when editing a table cell) ---
    var sepHL = document.createElement('div');
    sepHL.id = '__hl-sep';
    sepHL.style.cssText = 'width:1px;height:20px;background:#475569;margin:0 4px;display:none;';
    toolbar.appendChild(sepHL);

    var hlBtn = document.createElement('button');
    hlBtn.id = '__hl-btn';
    hlBtn.title = 'Cycle row highlight: none / green / amber / red';
    hlBtn.style.cssText = 'background:none;border:1px solid #475569;color:#e2e8f0;padding:2px 6px;border-radius:4px;cursor:pointer;font-size:11px;line-height:1;display:none;white-space:nowrap;';
    hlBtn.innerHTML = '<span style="display:inline-block;width:10px;height:10px;border-radius:50%;border:1px solid #94a3b8;vertical-align:middle;margin-right:3px;"></span>Row';
    hlBtn.addEventListener('mousedown', function(e) {
      e.preventDefault();
      if (!activeElement) return;
      var row = activeElement.closest('tr');
      if (!row) return;
      cycleRowHighlight(row);
      updateHighlightButton(row);
      scheduleNotify();
    });
    toolbar.appendChild(hlBtn);

    document.body.appendChild(toolbar);
  }

  // --- Row highlight cycling ---
  function cycleRowHighlight(row) {
    var currentIdx = 0;
    for (var i = 0; i < HIGHLIGHT_CLASSES.length; i++) {
      if (HIGHLIGHT_CLASSES[i] && row.classList.contains(HIGHLIGHT_CLASSES[i])) {
        currentIdx = i;
        break;
      }
    }
    // Remove current
    if (HIGHLIGHT_CLASSES[currentIdx]) row.classList.remove(HIGHLIGHT_CLASSES[currentIdx]);
    // If the class didn't map to a known CSS rule, also set inline background
    row.style.background = '';
    row.style.fontWeight = '';

    // Next
    var nextIdx = (currentIdx + 1) % HIGHLIGHT_CLASSES.length;
    var nextClass = HIGHLIGHT_CLASSES[nextIdx];
    if (nextClass) {
      row.classList.add(nextClass);
      // Also set inline background as fallback for HTMLs without our CSS classes
      row.style.background = HIGHLIGHT_COLORS[nextClass] || '';
      if (nextClass === 'highlight') row.style.fontWeight = '600';
    }
  }

  function updateHighlightButton(row) {
    var hlBtn = document.getElementById('__hl-btn');
    if (!hlBtn) return;
    var dot = hlBtn.querySelector('span');
    if (!dot) return;
    var cls = '';
    for (var i = 1; i < HIGHLIGHT_CLASSES.length; i++) {
      if (row.classList.contains(HIGHLIGHT_CLASSES[i])) { cls = HIGHLIGHT_CLASSES[i]; break; }
    }
    var colors = { '': 'transparent', 'highlight': '#22c55e', 'caution': '#eab308', 'danger': '#ef4444' };
    dot.style.background = colors[cls] || 'transparent';
  }

  // --- Position toolbar above active element ---
  function positionToolbar(el) {
    if (!toolbar || !el) return;
    var rect = el.getBoundingClientRect();
    toolbar.style.opacity = '1';
    toolbar.style.pointerEvents = 'auto';

    var tbRect = toolbar.getBoundingClientRect();
    var top = rect.top - tbRect.height - 10;
    var left = rect.left + (rect.width / 2) - (tbRect.width / 2);

    if (top < 4) top = rect.bottom + 10;
    if (left < 4) left = 4;
    if (left + tbRect.width > window.innerWidth - 4) left = window.innerWidth - tbRect.width - 4;

    toolbar.style.top = top + 'px';
    toolbar.style.left = left + 'px';
  }

  function hideToolbar() {
    if (!toolbar) return;
    toolbar.style.opacity = '0';
    toolbar.style.pointerEvents = 'none';
    toolbar.style.top = '-200px';
  }

  // --- Update toolbar button active states ---
  function updateToolbarState() {
    if (!toolbar) return;
    var cmds = ['bold', 'italic', 'underline', 'strikeThrough'];
    var btns = toolbar.querySelectorAll('button');
    btns.forEach(function(btn) {
      var cmd = btn.getAttribute('data-cmd');
      if (cmds.indexOf(cmd) !== -1) {
        var active = document.queryCommandState(cmd);
        btn.style.background = active ? '#3b82f6' : 'none';
      }
    });
  }

  // --- SVG text editing ---
  function findSvgText(el) {
    if (!el) return null;
    if (el.tagName === 'text' && el.closest('svg')) return el;
    if (el.tagName === 'tspan' && el.closest('text')) return el.closest('text');
    return null;
  }

  function createSvgEditOverlay(svgTextEl) {
    closeSvgEditOverlay();
    var rect = svgTextEl.getBoundingClientRect();
    svgEditOverlay = document.createElement('div');
    svgEditOverlay.id = '__svg-edit-overlay';
    svgEditOverlay.style.cssText = 'position:fixed;z-index:100000;background:#1e293b;border-radius:8px;padding:8px;box-shadow:0 8px 24px rgba(0,0,0,0.35);font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;';

    var input = document.createElement('input');
    input.type = 'text';
    input.value = svgTextEl.textContent || '';
    input.style.cssText = 'background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:6px 10px;border-radius:4px;font-size:13px;width:260px;outline:none;';
    input.addEventListener('focus', function() { this.style.borderColor = '#3b82f6'; });
    input.addEventListener('blur', function() { this.style.borderColor = '#475569'; });

    var btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:4px;margin-top:6px;justify-content:flex-end;';

    var cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    cancelBtn.title = 'Cancel editing (Escape)';
    cancelBtn.style.cssText = 'background:none;border:1px solid #475569;color:#94a3b8;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:12px;';
    cancelBtn.addEventListener('click', function() { closeSvgEditOverlay(); });

    var saveBtn = document.createElement('button');
    saveBtn.textContent = 'Save';
    saveBtn.title = 'Save changes (Enter)';
    saveBtn.style.cssText = 'background:#3b82f6;border:none;color:white;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:12px;';
    saveBtn.addEventListener('click', function() {
      svgTextEl.textContent = input.value;
      closeSvgEditOverlay();
      scheduleNotify();
    });

    input.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') { saveBtn.click(); e.preventDefault(); }
      if (e.key === 'Escape') { closeSvgEditOverlay(); e.preventDefault(); }
    });

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(saveBtn);
    svgEditOverlay.appendChild(input);
    svgEditOverlay.appendChild(btnRow);
    document.body.appendChild(svgEditOverlay);

    // Position near the SVG text
    var overlayRect = svgEditOverlay.getBoundingClientRect();
    var top = rect.bottom + 6;
    var left = rect.left + (rect.width / 2) - (overlayRect.width / 2);
    if (top + overlayRect.height > window.innerHeight - 4) top = rect.top - overlayRect.height - 6;
    if (left < 4) left = 4;
    if (left + overlayRect.width > window.innerWidth - 4) left = window.innerWidth - overlayRect.width - 4;
    svgEditOverlay.style.top = top + 'px';
    svgEditOverlay.style.left = left + 'px';

    input.focus();
    input.select();
  }

  function closeSvgEditOverlay() {
    if (svgEditOverlay) {
      svgEditOverlay.remove();
      svgEditOverlay = null;
    }
  }

  // --- Hover highlighting ---
  document.addEventListener('mouseover', function(e) {
    // SVG text hover
    var svgText = findSvgText(e.target);
    if (svgText) {
      svgText.style.opacity = '0.7';
      svgText.style.cursor = 'pointer';
      return;
    }

    var target = findEditable(e.target);
    if (!target || target === activeElement || target.closest(NON_EDITABLE) || target.id === '__edit-toolbar' || target.closest('#__edit-toolbar')) return;
    if (hoveredEl && hoveredEl !== activeElement) clearHighlight(hoveredEl);
    hoveredEl = target;
    target.style.outline = '1px dashed #93c5fd';
    target.style.outlineOffset = '2px';
    target.style.cursor = 'text';
  });

  document.addEventListener('mouseout', function(e) {
    // SVG text unhover
    var svgText = findSvgText(e.target);
    if (svgText) {
      svgText.style.opacity = '';
      svgText.style.cursor = '';
      return;
    }

    var target = findEditable(e.target);
    if (target && target !== activeElement) clearHighlight(target);
  });

  function clearHighlight(el) {
    el.style.outline = '';
    el.style.outlineOffset = '';
    el.style.cursor = '';
  }

  // --- Checkbox toggle ---
  document.addEventListener('click', function(e) {
    var checkbox = e.target;
    if (checkbox.tagName === 'INPUT' && (checkbox.type === 'checkbox' || checkbox.type === 'radio')) {
      // Allow native toggle behavior
      scheduleNotify();
      return;
    }
  }, true);

  // --- Click to edit ---
  document.addEventListener('click', function(e) {
    if (e.target.closest('#__edit-toolbar')) return;
    if (e.target.closest('#__svg-edit-overlay')) return;

    // Don't intercept checkbox/radio clicks
    if (e.target.tagName === 'INPUT') return;

    // SVG text click → popup editor
    var svgText = findSvgText(e.target);
    if (svgText) {
      if (activeElement) deactivateElement(activeElement);
      createSvgEditOverlay(svgText);
      return;
    }

    var target = findEditable(e.target);

    if (!target || target.closest(NON_EDITABLE)) {
      if (activeElement) deactivateElement(activeElement);
      closeSvgEditOverlay();
      return;
    }

    closeSvgEditOverlay();
    if (target !== activeElement) {
      if (activeElement) deactivateElement(activeElement);
      activateElement(target);
    }
  });

  function findEditable(el) {
    if (!el || el === document.body || el === document.documentElement) return null;
    if (el.id === '__edit-toolbar' || (el.closest && el.closest('#__edit-toolbar'))) return null;
    if (el.closest && el.closest(NON_EDITABLE)) return null;

    // 1. Direct match on known editable selectors
    if (el.matches && el.matches(EDITABLE_SELECTORS)) return el;

    // 2. Walk up to find closest known editable
    var closest = el.closest ? el.closest(EDITABLE_SELECTORS) : null;
    if (closest) return closest;

    // 3. Smart fallback: if element is a leaf-level text container (div/section/etc with
    //    text but no block-level children), make it editable. This handles custom-class
    //    divs in external HTML like .legend-item, .diagram-label, .diagram-callout, etc.
    var candidate = el;
    while (candidate && candidate !== document.body) {
      if (isLeafTextContainer(candidate)) return candidate;
      candidate = candidate.parentElement;
    }
    return null;
  }

  // Returns true if element has text content but no block-level child elements
  function isLeafTextContainer(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    // Must be a container type element
    if (BLOCK_TAGS.indexOf(tag) === -1) return false;
    // Skip structural containers like table, ul, nav, etc
    if (['TABLE','THEAD','TBODY','TFOOT','TR','UL','OL','DL','NAV','ASIDE','FORM','FIELDSET'].indexOf(tag) !== -1) return false;
    // Must have some text
    var text = el.textContent || '';
    if (text.trim().length === 0) return false;
    // Must NOT have block-level children WITH text (otherwise it's a wrapper, not a leaf)
    // Empty/decorative child divs (like colored swatches, icons) are ignored
    var children = el.children;
    for (var i = 0; i < children.length; i++) {
      var childTag = children[i].tagName;
      if (BLOCK_TAGS.indexOf(childTag) !== -1) {
        var childText = (children[i].textContent || '').trim();
        if (childText.length > 0) return false;
        // Empty block child (decorative) — allow
      }
    }
    return true;
  }

  function activateElement(el) {
    activeElement = el;
    el.contentEditable = 'true';
    el.style.outline = '2px solid #3b82f6';
    el.style.outlineOffset = '2px';
    el.style.borderRadius = '2px';
    el.focus();

    // Show/hide row highlight button based on whether we're in a table
    var hlBtn = document.getElementById('__hl-btn');
    var hlSep = document.getElementById('__hl-sep');
    var row = el.closest('tr');
    if (row && hlBtn && hlSep) {
      hlBtn.style.display = '';
      hlSep.style.display = '';
      updateHighlightButton(row);
    } else if (hlBtn && hlSep) {
      hlBtn.style.display = 'none';
      hlSep.style.display = 'none';
    }

    positionToolbar(el);
    window.parent.postMessage({ type: 'element-selected', tag: el.tagName.toLowerCase() }, '*');
  }

  function deactivateElement(el) {
    el.contentEditable = 'false';
    el.style.outline = '';
    el.style.outlineOffset = '';
    el.style.borderRadius = '';

    // Hide highlight button
    var hlBtn = document.getElementById('__hl-btn');
    var hlSep = document.getElementById('__hl-sep');
    if (hlBtn) hlBtn.style.display = 'none';
    if (hlSep) hlSep.style.display = 'none';

    hideToolbar();
    activeElement = null;
    scheduleNotify();
    window.parent.postMessage({ type: 'element-blur' }, '*');
  }

  // --- Notify parent of changes ---
  function scheduleNotify() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(notifyContentChanged, 300);
  }

  function notifyContentChanged() {
    var clone = document.documentElement.cloneNode(true);

    // Remove editor artifacts
    var tb = clone.querySelector('#__edit-toolbar');
    if (tb) tb.remove();
    var svgOverlay = clone.querySelector('#__svg-edit-overlay');
    if (svgOverlay) svgOverlay.remove();
    var injected = clone.querySelector('script[data-injected]');
    if (injected) injected.remove();

    // Clean contentEditable attributes
    var editables = clone.querySelectorAll('[contenteditable]');
    for (var i = 0; i < editables.length; i++) {
      editables[i].removeAttribute('contenteditable');
    }

    // Clean editor-added inline styles (outline, cursor) but keep user changes (background on highlighted rows)
    var styled = clone.querySelectorAll('[style]');
    for (var j = 0; j < styled.length; j++) {
      var s = styled[j].style;
      if (s.outline) s.outline = '';
      if (s.outlineOffset) s.outlineOffset = '';
      if (s.borderRadius === '2px') s.borderRadius = '';
      if (s.cursor === 'text') s.cursor = '';
      // Don't strip background/fontWeight on rows with highlight classes — those are user changes
      if (styled[j].getAttribute('style') === '') styled[j].removeAttribute('style');
    }

    var html = '<!DOCTYPE html>\\n' + clone.outerHTML;
    window.parent.postMessage({ type: 'html-snapshot', html: html }, '*');
  }

  // --- Input tracking ---
  document.addEventListener('input', function() {
    if (activeElement) {
      updateToolbarState();
      positionToolbar(activeElement);
      scheduleNotify();
    }
  });

  document.addEventListener('selectionchange', function() {
    if (activeElement) updateToolbarState();
  });

  // --- Keyboard shortcuts ---
  document.addEventListener('keydown', function(e) {
    if (!activeElement) return;
    if (e.ctrlKey || e.metaKey) {
      switch (e.key.toLowerCase()) {
        case 'b': e.preventDefault(); document.execCommand('bold'); break;
        case 'i': e.preventDefault(); document.execCommand('italic'); break;
        case 'u': e.preventDefault(); document.execCommand('underline'); break;
        case 'z':
          e.preventDefault();
          if (e.shiftKey) document.execCommand('redo');
          else document.execCommand('undo');
          break;
      }
      scheduleNotify();
      updateToolbarState();
    }
    if (e.key === 'Escape') {
      deactivateElement(activeElement);
    }
  });

  // --- Listen for messages from parent ---
  window.addEventListener('message', function(e) {
    var msg = e.data;
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case 'exec-command':
        document.execCommand(msg.command, false, msg.value || null);
        scheduleNotify();
        updateToolbarState();
        break;
      case 'get-html':
        notifyContentChanged();
        break;
      case 'set-editing-enabled':
        if (!msg.enabled && activeElement) deactivateElement(activeElement);
        break;
    }
  });

  // --- Reposition toolbar on scroll/resize ---
  window.addEventListener('resize', function() { if (activeElement) positionToolbar(activeElement); });
  window.addEventListener('scroll', function() { if (activeElement) positionToolbar(activeElement); }, true);

  // --- Initialize ---
  createToolbar();
})();
</script>`;
}

export function injectEditingScript(html: string): string {
  const script = getEditingScript();
  const bodyCloseIndex = html.lastIndexOf("</body>");
  if (bodyCloseIndex !== -1) {
    return html.slice(0, bodyCloseIndex) + script + html.slice(bodyCloseIndex);
  }
  return html + script;
}
