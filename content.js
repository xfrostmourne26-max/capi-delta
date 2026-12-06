(() => {
  const IS_TOP = window === window.top;
  const IS_COPOMPLUS = location.hostname.includes('copomplus.vercel.app');
  const STORAGE_KEY_BINDINGS = 'sade_bindings_v5';
  const STORAGE_KEY_COPOMPLUS_BINDING = 'copomplus_output_selector_v2';
  const CAPSLOCK = true;

  const SADE_FIELDS = [
    { key: 'nome', label: 'NOME' },
    { key: 'contato', label: 'CONTATO' },
    { key: 'municipio', label: 'MUNICIPIO' },
    { key: 'endereco', label: 'ENDEREÇO' },
    { key: 'numero', label: 'NUMERO' },
    { key: 'bairro', label: 'BAIRRO' },
    { key: 'complemento', label: 'COMPLEMENTO/REFERENCIA' },
    { key: 'descricao', label: 'DESCRIÇÃO' }
  ];

  const FIELD_SIGNALS = {
    nome: [
      /\bnome\s+do\s+solicitante\b/,
      /\bsolicitante\b/,
      /\brequerente\b/,
      /\bcomunicante\b/,
      /\bdenunciante\b/,
      /\bnome\b/
    ],
    contato: [
      /\btelefone\b/,
      /\bfone\b/,
      /\bcelular\b/,
      /\bcontato\b/,
      /\btel\b/,
      /\bwhatsapp\b/
    ],
    municipio: [
      /\bmunicipios?\b/,
      /\bcidade\b/,
      /\blocalidade\b/,
      /\bcomarca\b/,
      /\bmun\b/
    ],
    endereco: [
      /\blogradouro\b/,
      /\bendereco\b/,
      /\brua\b/,
      /\bavenida\b/,
      /\bvia\b/
    ],
    numero: [
      /\bnumero\b/,
      /\bnum\b/,
      /\bnro\b/,
      /\bnr\b/
    ],
    bairro: [
      /\bbairro\b/,
      /\bsetor\b/,
      /\bdistrito\b/
    ],
    complemento: [
      /\bcomplemento\s*(?:e\s*|\/\s*|\-\s*)?referencia\b/,
      /\bcomplemento\b/,
      /\bponto\s+de\s+referencia\b/,
      /\breferencia\b/,
      /\bcompl\b/,
      /\bapto?\b/,
      /\bapartamento\b/,
      /\bbloco\b/,
      /\bfundos\b/,
      /\bsobrado\b/,
      /\bquadra\b/,
      /\blote\b/,
      /\bconjunto\b/,
      /\bsala\b/,
      /\bandar\b/,
      /\bproximidade\b/,
      /\bref\b/
    ],
    descricao: [
      /\brelato\b/,
      /\bdescricao\b/,
      /\bdetalhamento\b/,
      /\bnarrativa\b/,
      /\bhistorico\s+da\s+ocorrencia\b/,
      /\bocorr[e]ncia\b/
    ]
  };

  const NUMERO_EXCLUSIONS = [
    /\b(telefone|fone|celular|protocolo|ocorrencia|boletim|documento|cpf|rg|placa|processo|cep)\b/
  ];

  const DESCRICAO_EXCLUSIONS = [
    /\bobservacoes?\b/,
    /\bobservacao\b/,
    /\bhistoricos?\b/,
    /\bcomentarios?\b/,
    /\bpesquis[ae]s?\b/,
    /\bbuscas?\b/,
    /\bfiltros?\b/,
    /\bdespacho\b/
  ];

  let activePicker = null;
  let hoveredEl = null;
  let shadowRoot = null;
  let hostEl = null;
  let bindPanelEl = null;
  let quickBarEl = null;
  let bindings = {};
  let copomplusText = '';
  let renderBindingsFn = null;
  let refreshCopomPlusFn = null;
  let boundDocsForPicker = [];

  function stripLineBreaks(value) {
    return String(value || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function applyCase(value) {
    const clean = stripLineBreaks(value);
    return CAPSLOCK ? clean.toLocaleUpperCase('pt-BR') : clean;
  }

  function cleanRedundantRegion(value, isLocationField = false) {
    let text = stripLineBreaks(value);
    if (!text) return '';

    text = text.replace(/(?:^|[\s,\/-]+)(?:PR|PARAN[AÁ])\s*[,\/-]\s*BRASIL\b/gi, '');

    if (isLocationField) {
      text = text.replace(/(?:\s*[,\/-]\s*)(?:PR|PARAN[AÁ])\s*$/gi, '');
      text = text.replace(/(?:\s*[,\/-]\s*)BRASIL\s*$/gi, '');
      text = text.replace(/(?:\s*[,\/-]\s*)(?:PR|PARAN[AÁ])\s*$/gi, '');
    }

    return text
      .replace(/[\s,\/-]+$/g, '')
      .replace(/^[\s,\/-]+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function normalizeSignal(v) {
    return String(v ?? '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_\-\.\/]+/g, ' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getAccessibleDocuments(rootDoc = document, frameChain = []) {
    const entries = [{ doc: rootDoc, frameChain }];
    const frames = Array.from(rootDoc.querySelectorAll('iframe'));
    for (const fr of frames) {
      try {
        if (fr.contentDocument && fr.contentDocument.body) {
          entries.push(...getAccessibleDocuments(fr.contentDocument, [...frameChain, fr]));
        }
      } catch (_) {}
    }
    return entries;
  }

  function buildLocalSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return `#${CSS.escape(el.id)}`;

    const attrs = ['formcontrolname', 'name', 'data-testid', 'aria-label', 'placeholder'];
    for (const attr of attrs) {
      const val = el.getAttribute(attr);
      if (val) {
        const sel = `${el.tagName.toLowerCase()}[${attr}="${CSS.escape(val)}"]`;
        const root = el.getRootNode();
        if (root && typeof root.querySelectorAll === 'function' && root.querySelectorAll(sel).length === 1) {
          return sel;
        }
      }
    }

    const path = [];
    let current = el;
    while (current && current.nodeType === 1 && current.tagName !== 'HTML' && current.tagName !== 'BODY') {
      let selector = current.tagName.toLowerCase();
      const parent = current.parentNode;
      if (parent && parent.children) {
        const siblings = Array.from(parent.children).filter((c) => c.tagName === current.tagName);
        if (siblings.length > 1) {
          selector += `:nth-of-type(${siblings.indexOf(current) + 1})`;
        }
      }
      path.unshift(selector);
      current = parent && parent.nodeType === 1 ? parent : null;
    }
    return path.join(' > ');
  }

  function getElementDescriptor(el, ownerDoc = document, frameChain = null) {
    if (!el || el.nodeType !== 1) return '';
    const root = el.getRootNode();
    const localSel = buildLocalSelector(el);
    if (!localSel) return '';

    let fullSel = localSel;
    if (root && root instanceof ShadowRoot && root.host) {
      const hostDesc = getElementDescriptor(root.host, ownerDoc, []);
      fullSel = hostDesc ? `${hostDesc} ::: ${localSel}` : localSel;
    }

    let chain = frameChain;
    if (chain === null && ownerDoc !== document) {
      const match = getAccessibleDocuments().find((entry) => entry.doc === ownerDoc);
      chain = match ? match.frameChain : [];
    }

    if (chain && chain.length > 0) {
      const frameParts = chain.map((fr) => buildLocalSelector(fr) || 'iframe');
      return `${frameParts.join(' :: ')} :: ${fullSel}`;
    }

    return fullSel;
  }

  function queryElementByDescriptor(descriptor) {
    if (!descriptor) return null;
    const segments = String(descriptor)
      .split(' :: ')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!segments.length) return null;

    let searchRoot = document;
    for (let i = 0; i < segments.length - 1; i++) {
      const frameEl = searchRoot.querySelector(segments[i]);
      try {
        searchRoot = frameEl?.contentDocument || null;
      } catch (_) {
        searchRoot = null;
      }
      if (!searchRoot) return null;
    }

    const parts = segments[segments.length - 1]
      .split(' ::: ')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return null;

    let currentRoot = searchRoot;
    let found = null;
    for (let i = 0; i < parts.length; i++) {
      if (!currentRoot || typeof currentRoot.querySelector !== 'function') return null;
      found = currentRoot.querySelector(parts[i]);
      if (!found) return null;
      if (i < parts.length - 1) {
        currentRoot = found.shadowRoot;
      }
    }
    return found;
  }

  function isPlaceholderOptionText(text) {
    return /^[-–—\s]*(selecione|escolha|nenhum|todos|informe)/i.test(stripLineBreaks(text));
  }

  function readElementValue(el) {
    if (!el) return '';
    if (el.tagName === 'SELECT') {
      const opt = el.options[el.selectedIndex];
      if (!opt) return '';
      const optVal = String(opt.value || '').trim();
      const optText = stripLineBreaks(opt.text || '');
      if (!optVal && isPlaceholderOptionText(optText)) return '';
      return optText;
    }
    if ('value' in el && el.value !== undefined) {
      return stripLineBreaks(el.value);
    }
    const customLabel = el.querySelector?.(
      '.p-dropdown-label, .mat-select-value-text, .ng-value-label, .select2-selection__rendered'
    );
    if (customLabel) {
      const txt = stripLineBreaks(customLabel.innerText || customLabel.textContent || '');
      return isPlaceholderOptionText(txt) ? '' : txt;
    }
    return stripLineBreaks(el.innerText || el.textContent || '');
  }

  function writeElementValue(el, text) {
    if (!el) return false;
    const finalText = applyCase(text);
    const win = el.ownerDocument?.defaultView || window;
    el.focus();

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto =
        el.tagName === 'TEXTAREA'
          ? win.HTMLTextAreaElement.prototype
          : win.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, finalText);
      else el.value = finalText;

      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      el.textContent = finalText;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    return false;
  }

  function collectFieldSignals(el, doc) {
    const texts = [];
    const pushSig = (raw) => {
      const norm = normalizeSignal(raw);
      if (norm && norm.length <= 160) texts.push(norm);
    };

    if (el.id) {
      pushSig(el.id);
      doc.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach((l) => {
        pushSig(l.textContent);
      });
    }

    const wrappingLabel = el.closest('label');
    if (wrappingLabel) pushSig(wrappingLabel.textContent);

    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      labelledBy.split(/\s+/).forEach((refId) => {
        const refEl = doc.getElementById(refId);
        if (refEl) pushSig(refEl.textContent);
      });
    }

    [
      'aria-label',
      'placeholder',
      'name',
      'title',
      'formcontrolname',
      'ng-reflect-name',
      'data-testid',
      'data-field',
      'data-label'
    ].forEach((attr) => {
      const val = el.getAttribute(attr);
      if (val) pushSig(val);
    });

    if (el.tagName === 'SELECT' && el.options?.length > 0 && !el.options[0].value) {
      pushSig(el.options[0].text);
    }

    const parent = el.parentElement;
    if (parent) {
      const clone = parent.cloneNode(true);
      clone.querySelectorAll('input,textarea,select,button,script,style,ul,ol').forEach((n) => n.remove());
      pushSig(clone.textContent);

      if (parent.previousElementSibling) {
        const prevTag = parent.previousElementSibling.tagName;
        if (['LABEL', 'SPAN', 'DIV', 'TH', 'TD', 'P', 'STRONG'].includes(prevTag)) {
          pushSig(parent.previousElementSibling.textContent);
        }
      }
    }

    const prevSib = el.previousElementSibling;
    if (prevSib && ['LABEL', 'SPAN', 'DIV', 'STRONG'].includes(prevSib.tagName)) {
      pushSig(prevSib.textContent);
    }

    const td = el.closest('td,th');
    if (td?.previousElementSibling) {
      pushSig(td.previousElementSibling.textContent);
    }

    const group = el.closest(
      '.form-group, .field, .p-field, .mat-form-field, .input-group, [class*="col-"], [class*="field"]'
    );
    if (group) {
      const groupControls = group.querySelectorAll(
        'input:not([type="hidden"]):not([type="button"]):not([type="submit"]), textarea, select, [role="combobox"]'
      );
      if (groupControls.length === 1) {
        group.querySelectorAll('label, mat-label, .control-label, .form-label, span, div').forEach((lbl) => {
          if (lbl.children.length === 0) pushSig(lbl.textContent);
        });
      }
    }

    return texts;
  }

  function autoDetectSadeFields() {
    let mapped = 0;
    const usedEls = new Set(
      Object.values(bindings)
        .map((d) => queryElementByDescriptor(d))
        .filter(Boolean)
    );

    const docs = getAccessibleDocuments();
    const controlSelector = [
      'select',
      'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"])',
      'textarea',
      '[contenteditable="true"]',
      'mat-select',
      'p-dropdown',
      'ng-select',
      '[role="combobox"]'
    ].join(', ');

    for (const { doc, frameChain } of docs) {
      const controls = Array.from(doc.querySelectorAll(controlSelector)).filter((el) => !el.disabled);

      for (const field of SADE_FIELDS) {
        if (bindings[field.key]) continue;
        const patterns = FIELD_SIGNALS[field.key] || [];

        for (const el of controls) {
          if (usedEls.has(el)) continue;
          if (field.key === 'descricao' && el.tagName !== 'TEXTAREA' && !el.isContentEditable) {
            continue;
          }

          const signals = collectFieldSignals(el, doc);
          if (!signals.length) continue;

          if (field.key === 'descricao') {
            const excluded = signals.some((t) => DESCRICAO_EXCLUSIONS.some((rx) => rx.test(t)));
            if (excluded) continue;
          }

          if (field.key === 'numero') {
            const excluded = signals.some((t) => NUMERO_EXCLUSIONS.some((rx) => rx.test(t)));
            if (excluded) continue;
          }

          const matched = signals.some((t) => patterns.some((rx) => rx.test(t)));
          if (matched) {
            const desc = getElementDescriptor(el, doc, frameChain);
            if (desc) {
              bindings[field.key] = desc;
              usedEls.add(el);
              mapped += 1;
              break;
            }
          }
        }
      }
    }

    if (mapped > 0) {
      chrome.storage.local.set({ [STORAGE_KEY_BINDINGS]: bindings }, () => {
        if (renderBindingsFn) renderBindingsFn();
      });
    }
    return mapped;
  }

  function resolvePickedTarget(rawEl, doc) {
    if (!rawEl) return null;
    if (rawEl.tagName === 'LABEL' && rawEl.htmlFor) {
      const target = doc.getElementById(rawEl.htmlFor);
      if (target) return target;
    }
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(rawEl.tagName) || rawEl.isContentEditable) {
      return rawEl;
    }
    const inner = rawEl.querySelector?.(
      'select, input:not([type="hidden"]), textarea, [contenteditable="true"], [role="combobox"]'
    );
    return inner || rawEl;
  }

  function detachPickerListeners() {
    for (const { doc, onMove, onClick } of boundDocsForPicker) {
      doc.removeEventListener('pointerover', onMove, true);
      doc.removeEventListener('click', onClick, true);
    }
    boundDocsForPicker = [];
    if (hoveredEl) {
      hoveredEl.style.outline = '';
      hoveredEl = null;
    }
    document.documentElement.style.cursor = '';
  }

  function stopPicker() {
    detachPickerListeners();
    activePicker = null;
  }

  function startPicker(fieldLabel, onPicked) {
    stopPicker();
    activePicker = { fieldLabel, onPicked };
    document.documentElement.style.cursor = 'crosshair';
    showToast(`Clique em "${fieldLabel}" (ESC cancela)`);

    for (const { doc, frameChain } of getAccessibleDocuments()) {
      const onMove = (e) => {
        if (!activePicker) return;
        if (doc === document && (e.target === hostEl || e.composedPath?.().includes(hostEl))) {
          return;
        }
        const target = resolvePickedTarget(e.target, doc);
        if (!target || target === hoveredEl) return;
        if (hoveredEl) hoveredEl.style.outline = '';
        hoveredEl = target;
        hoveredEl.style.outline = '2px solid #22c55e';
      };

      const onClick = (e) => {
        if (!activePicker) return;
        if (doc === document && (e.target === hostEl || e.composedPath?.().includes(hostEl))) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();

        const target = resolvePickedTarget(e.target, doc);
        const descriptor = getElementDescriptor(target, doc, frameChain);
        const { fieldLabel: lbl, onPicked: cb } = activePicker;
        stopPicker();

        if (!descriptor) {
          showToast('Não foi possível identificar o campo.');
          return;
        }
        cb(lbl, descriptor, target);
      };

      doc.addEventListener('pointerover', onMove, true);
      doc.addEventListener('click', onClick, true);
      boundDocsForPicker.push({ doc, onMove, onClick });
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activePicker) {
      stopPicker();
      showToast('Seleção cancelada.');
    }
  });

  function makeDraggable(el, handleEl) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button, .close-btn')) return;
      const rect = el.getBoundingClientRect();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      el.style.left = `${origLeft}px`;
      el.style.top = `${origTop}px`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      handleEl.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });

    handleEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const maxLeft = Math.max(0, window.innerWidth - el.offsetWidth);
      const maxTop = Math.max(0, window.innerHeight - el.offsetHeight);
      const nextLeft = Math.min(Math.max(0, origLeft + dx), maxLeft);
      const nextTop = Math.min(Math.max(0, origTop + dy), maxTop);
      el.style.left = `${nextLeft}px`;
      el.style.top = `${nextTop}px`;
    });

    const endDrag = () => {
      dragging = false;
    };
    handleEl.addEventListener('pointerup', endDrag);
    handleEl.addEventListener('pointercancel', endDrag);
  }

  function resetToBottomRight(el) {
    if (!el) return;
    el.style.left = 'auto';
    el.style.top = 'auto';
    el.style.right = '12px';
    el.style.bottom = '12px';
  }

  function mountShadowHost() {
    const existing = document.getElementById('c2s-shadow-host');
    if (existing && existing.shadowRoot) {
      hostEl = existing;
      shadowRoot = existing.shadowRoot;
      return shadowRoot;
    }

    hostEl = document.createElement('div');
    hostEl.id = 'c2s-shadow-host';
    hostEl.style.cssText =
      'position:fixed;inset:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
    (document.body || document.documentElement).appendChild(hostEl);

    shadowRoot = hostEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
      #quick-bar {
        position: fixed; bottom: 12px; right: 12px; width: 232px;
        background: #0f172a; color: #f8fafc; border-radius: 6px;
        box-shadow: 0 6px 18px rgba(0,0,0,0.45); font-size: 11px;
        z-index: 2147483647; border: 1px solid #334155; padding: 6px;
        display: none; flex-direction: column; gap: 4px; pointer-events: auto;
      }
      #quick-top {
        display: flex; justify-content: space-between; align-items: center;
        font-weight: 600; color: #e2e8f0; cursor: grab; padding: 0 2px;
        user-select: none; touch-action: none;
      }
      #quick-top:active { cursor: grabbing; }
      #bind-panel {
        position: fixed; bottom: 12px; right: 12px; width: 245px;
        background: #0f172a; color: #f8fafc; border-radius: 6px;
        box-shadow: 0 6px 18px rgba(0,0,0,0.45); font-size: 11px;
        z-index: 2147483647; border: 1px solid #334155; overflow: hidden;
        display: none; pointer-events: auto;
      }
      #bind-header {
        display: flex; justify-content: space-between; align-items: center;
        padding: 5px 8px; background: #1e293b; font-weight: 600;
        cursor: grab; user-select: none; touch-action: none;
      }
      #bind-header:active { cursor: grabbing; }
      #bind-body {
        padding: 6px; display: flex; flex-direction: column; gap: 4px;
        max-height: 65vh; overflow-y: auto;
      }
      button {
        border: none; border-radius: 4px; padding: 4px 6px; color: #fff;
        cursor: pointer; font-size: 10px; font-weight: 600; line-height: 1.2;
      }
      button:hover { opacity: 0.92; }
      .row {
        display: flex; justify-content: space-between; align-items: center; gap: 4px;
      }
      .field-label {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px;
      }
      .btn-sm { padding: 2px 5px; font-size: 10px; flex-shrink: 0; }
      .close-btn {
        background: transparent; color: #cbd5e1; padding: 0 3px; font-size: 13px; line-height: 1;
      }
      .cp-preview {
        background: #1e293b; padding: 4px 6px; border-radius: 4px;
        font-size: 10px; color: #cbd5e1; white-space: nowrap;
        overflow: hidden; text-overflow: ellipsis;
      }
      #toast {
        position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%);
        background: #111827; color: #fff; padding: 6px 12px; border-radius: 5px;
        font-size: 11px; z-index: 2147483647; box-shadow: 0 4px 12px rgba(0,0,0,0.35);
        display: none; pointer-events: auto;
      }
    `;
    shadowRoot.appendChild(style);

    const toast = document.createElement('div');
    toast.id = 'toast';
    shadowRoot.appendChild(toast);

    return shadowRoot;
  }

  function showToast(msg) {
    mountShadowHost();
    const toast = shadowRoot?.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.style.display = 'block';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      toast.style.display = 'none';
    }, 2400);
  }

  function makeBtn(label, bg = '#2563eb', extraClass = '') {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.style.background = bg;
    if (extraClass) btn.className = extraClass;
    return btn;
  }

  function readCopomPlusOutputElement() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEY_COPOMPLUS_BINDING, (res) => {
        const boundDesc = res[STORAGE_KEY_COPOMPLUS_BINDING];
        const el =
          (boundDesc && queryElementByDescriptor(boundDesc)) ||
          document.querySelector('#resultado, [id*="resultado"], textarea, [contenteditable="true"]');
        resolve(el ? readElementValue(el) : '');
      });
    });
  }

  function saveCopomPlusTextIfChanged(rawText) {
    const clean = stripLineBreaks(rawText);
    if (!clean || clean === copomplusText) return;
    copomplusText = clean;
    chrome.runtime.sendMessage({ type: 'SAVE_COPOMPLUS_TEXT', text: clean }, () => {
      if (refreshCopomPlusFn) refreshCopomPlusFn();
    });
  }

  function syncCopomPlusIfPresent() {
    if (!IS_COPOMPLUS) return;
    readCopomPlusOutputElement().then((text) => {
      if (text) saveCopomPlusTextIfChanged(text);
    });
  }

  function formatDescricaoFinal(includeCopomPlus = true) {
    const getVal = (k, isLocation = false) => {
      if (!bindings[k]) return '';
      const el = queryElementByDescriptor(bindings[k]);
      if (!el) return '';
      return cleanRedundantRegion(readElementValue(el), isLocation);
    };

    const parts = [
      getVal('nome'),
      getVal('contato'),
      getVal('municipio', true),
      getVal('endereco', true),
      getVal('numero'),
      getVal('bairro', true),
      getVal('complemento', true)
    ].filter(Boolean);

    if (includeCopomPlus) {
      const cp = cleanRedundantRegion(copomplusText, false);
      if (cp) parts.push(cp);
    }

    return applyCase(parts.join(' | '));
  }

  function transferToDescricao(includeCopomPlus = true) {
    autoDetectSadeFields();

    const descEl = bindings.descricao ? queryElementByDescriptor(bindings.descricao) : null;
    if (!descEl) {
      showToast('Vincule "DESCRIÇÃO" (2 cliques no ícone).');
      return;
    }

    const sadeAndPayload = formatDescricaoFinal(includeCopomPlus);
    if (!sadeAndPayload) {
      showToast('Nenhum dado para colar.');
      return;
    }

    let finalOutput = sadeAndPayload;

    if (!includeCopomPlus) {
      const existingText = applyCase(readElementValue(descEl));
      if (existingText && !existingText.startsWith(sadeAndPayload)) {
        finalOutput = applyCase(`${sadeAndPayload} | ${existingText}`);
      } else if (existingText) {
        finalOutput = existingText;
      }
    }

    writeElementValue(descEl, finalOutput);
    showToast(includeCopomPlus ? 'Colado SADE + CopomPlus!' : 'Adicionado ao início da DESCRIÇÃO!');
  }

  function clearCopomPlusText() {
    chrome.runtime.sendMessage({ type: 'CLEAR_COPOMPLUS_TEXT' }, () => {
      copomplusText = '';
      if (refreshCopomPlusFn) refreshCopomPlusFn();
      showToast('CopomPlus limpo.');
    });
  }

  function buildQuickBar() {
    mountShadowHost();
    if (quickBarEl) return quickBarEl;

    quickBarEl = document.createElement('div');
    quickBarEl.id = 'quick-bar';

    const top = document.createElement('div');
    top.id = 'quick-top';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = 'copomplus-to-sade';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'close-btn';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      quickBarEl.style.display = 'none';
    });
    top.append(titleSpan, closeBtn);

    const cpPreview = document.createElement('div');
    cpPreview.className = 'cp-preview';

    refreshCopomPlusFn = () => {
      const clean = applyCase(cleanRedundantRegion(copomplusText, false));
      if (clean) {
        cpPreview.innerHTML = `<strong style="color:#4ade80;">CP:</strong> ${clean.slice(0, 42)}${clean.length > 42 ? '…' : ''}`;
      } else {
        cpPreview.innerHTML = `<span style="color:#94a3b8;">CP: vazio</span>`;
      }
    };

    const btnPasteWithCp = makeBtn('COLAR SADE + COPOMPLUS', '#16a34a');
    btnPasteWithCp.addEventListener('click', () => transferToDescricao(true));

    const btnPasteOnlySade = makeBtn('COLAR SÓ SADE', '#2563eb');
    btnPasteOnlySade.addEventListener('click', () => transferToDescricao(false));

    const btnClear = makeBtn('LIMPAR', '#64748b');
    btnClear.addEventListener('click', clearCopomPlusText);

    quickBarEl.append(top, cpPreview, btnPasteWithCp, btnPasteOnlySade, btnClear);
    shadowRoot.appendChild(quickBarEl);
    makeDraggable(quickBarEl, top);
    refreshCopomPlusFn();
    return quickBarEl;
  }

  function buildBindPanel() {
    mountShadowHost();
    if (bindPanelEl) return bindPanelEl;

    bindPanelEl = document.createElement('div');
    bindPanelEl.id = 'bind-panel';

    const header = document.createElement('div');
    header.id = 'bind-header';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = 'Vincular';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'close-btn';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stopPicker();
      bindPanelEl.style.display = 'none';
    });
    header.append(titleSpan, closeBtn);

    const body = document.createElement('div');
    body.id = 'bind-body';

    if (IS_COPOMPLUS) {
      const status = document.createElement('div');
      status.style.color = '#94a3b8';
      status.textContent = 'Captura automática ativa (#resultado).';

      const btnBind = makeBtn('Vincular Saída', '#2563eb');
      btnBind.addEventListener('click', () => {
        startPicker('Saída CopomPlus', (_k, descriptor) => {
          chrome.storage.local.set({ [STORAGE_KEY_COPOMPLUS_BINDING]: descriptor }, () => {
            status.textContent = `OK: ${descriptor}`;
            showToast('Saída vinculada!');
          });
        });
      });

      const btnSend = makeBtn('Enviar p/ SADE', '#16a34a');
      btnSend.addEventListener('click', async () => {
        const text = await readCopomPlusOutputElement();
        if (!text) {
          showToast('Sem texto em #resultado.');
          return;
        }
        saveCopomPlusTextIfChanged(text);
        status.textContent = `Enviado (${text.length})`;
        showToast('Enviado ao SADE!');
      });

      body.append(status, btnBind, btnSend);
    } else {
      const btnDetect = makeBtn('Auto-Detectar', '#0284c7');
      btnDetect.addEventListener('click', () => {
        const count = autoDetectSadeFields();
        showToast(count > 0 ? `${count} detectado(s).` : 'Nada novo.');
      });

      const listEl = document.createElement('div');
      Object.assign(listEl.style, {
        display: 'flex',
        flexDirection: 'column',
        gap: '3px',
        borderTop: '1px solid #334155',
        paddingTop: '4px'
      });

      renderBindingsFn = () => {
        listEl.innerHTML = '';
        SADE_FIELDS.forEach(({ key, label }) => {
          const row = document.createElement('div');
          row.className = 'row';

          const isBound = Boolean(bindings[key]);
          const nameSpan = document.createElement('span');
          nameSpan.className = 'field-label';
          nameSpan.title = isBound ? `${label} (${bindings[key]})` : label;
          nameSpan.textContent = `${isBound ? '●' : '○'} ${label}`;
          nameSpan.style.color = isBound ? '#e2e8f0' : '#94a3b8';

          const btn = makeBtn(
            isBound ? 'Alt' : 'Vinc',
            isBound ? '#334155' : '#2563eb',
            'btn-sm'
          );

          btn.addEventListener('click', () => {
            startPicker(label, (_k, descriptor) => {
              bindings[key] = descriptor;
              chrome.storage.local.set({ [STORAGE_KEY_BINDINGS]: bindings }, () => {
                renderBindingsFn();
                showToast(`"${label}" vinculado!`);
              });
            });
          });

          row.append(nameSpan, btn);
          listEl.appendChild(row);
        });
      };

      const btnPasteWithCp = makeBtn('COLAR SADE + COPOMPLUS', '#16a34a');
      btnPasteWithCp.addEventListener('click', () => transferToDescricao(true));

      const btnPasteOnlySade = makeBtn('COLAR SÓ SADE', '#2563eb');
      btnPasteOnlySade.addEventListener('click', () => transferToDescricao(false));

      const btnClear = makeBtn('LIMPAR', '#64748b');
      btnClear.addEventListener('click', clearCopomPlusText);

      body.append(btnDetect, listEl, btnPasteWithCp, btnPasteOnlySade, btnClear);
      renderBindingsFn();
    }

    bindPanelEl.append(header, body);
    shadowRoot.appendChild(bindPanelEl);
    makeDraggable(bindPanelEl, header);
    return bindPanelEl;
  }

  function watchIframesForAutoDetect() {
    if (IS_COPOMPLUS || !IS_TOP) return;

    const attachFrameLoad = (fr) => {
      if (fr.__c2sLoadBound) return;
      fr.__c2sLoadBound = true;
      fr.addEventListener('load', () => {
        setTimeout(() => {
          autoDetectSadeFields();
        }, 250);
      });
    };

    document.querySelectorAll('iframe').forEach(attachFrameLoad);

    const obs = new MutationObserver(() => {
      document.querySelectorAll('iframe').forEach(attachFrameLoad);
      clearTimeout(obs._t);
      obs._t = setTimeout(() => {
        autoDetectSadeFields();
      }, 300);
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }

  chrome.storage.local.get([STORAGE_KEY_BINDINGS, 'copomplusPayload'], (res) => {
    bindings = res[STORAGE_KEY_BINDINGS] || {};
    copomplusText = res.copomplusPayload?.text || '';
    if (!IS_COPOMPLUS) {
      autoDetectSadeFields();
      watchIframesForAutoDetect();
    } else {
      syncCopomPlusIfPresent();
    }
    if (renderBindingsFn) renderBindingsFn();
    if (refreshCopomPlusFn) refreshCopomPlusFn();
  });

  if (IS_COPOMPLUS) {
    document.addEventListener('copy', () => {
      setTimeout(async () => {
        let text = window.getSelection()?.toString().trim() || '';
        if (!text) {
          try {
            text = (await navigator.clipboard.readText()).trim();
          } catch (_) {}
        }
        if (!text) text = await readCopomPlusOutputElement();
        if (text) saveCopomPlusTextIfChanged(text);
      }, 80);
    });

    document.addEventListener('input', () => {
      clearTimeout(window.__c2sCpInputTimer);
      window.__c2sCpInputTimer = setTimeout(syncCopomPlusIfPresent, 150);
    });

    document.addEventListener('click', () => {
      clearTimeout(window.__c2sCpClickTimer);
      window.__c2sCpClickTimer = setTimeout(syncCopomPlusIfPresent, 150);
    });

    const obs = new MutationObserver(() => {
      clearTimeout(obs._t);
      obs._t = setTimeout(syncCopomPlusIfPresent, 150);
    });
    obs.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true
    });
    setInterval(syncCopomPlusIfPresent, 1200);
  } else {
    autoDetectSadeFields();
    watchIframesForAutoDetect();
  }

  document.addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyC') {
      e.preventDefault();
      transferToDescricao(true);
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.copomplusPayload) {
      copomplusText = changes.copomplusPayload.newValue?.text || '';
      if (refreshCopomPlusFn) refreshCopomPlusFn();
    }
    if (area === 'local' && changes[STORAGE_KEY_BINDINGS]) {
      bindings = changes[STORAGE_KEY_BINDINGS].newValue || {};
      if (renderBindingsFn) renderBindingsFn();
    }
  });

  if (IS_TOP) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'PING_READY') {
        sendResponse({ ready: true });
        return;
      }

      if (msg?.type === 'OPEN_QUICK_ACTION') {
        const q = buildQuickBar();
        if (bindPanelEl) bindPanelEl.style.display = 'none';
        if (!IS_COPOMPLUS) autoDetectSadeFields();
        if (IS_COPOMPLUS) syncCopomPlusIfPresent();
        const isHidden = !q.style.display || q.style.display === 'none';
        if (isHidden) resetToBottomRight(q);
        q.style.display = isHidden ? 'flex' : 'none';
        sendResponse({ ok: true });
      }

      if (msg?.type === 'OPEN_BIND_PANEL') {
        const p = buildBindPanel();
        if (quickBarEl) quickBarEl.style.display = 'none';
        if (!IS_COPOMPLUS) autoDetectSadeFields();
        if (IS_COPOMPLUS) syncCopomPlusIfPresent();
        const isHidden = !p.style.display || p.style.display === 'none';
        if (isHidden) resetToBottomRight(p);
        p.style.display = isHidden ? 'block' : 'none';
        sendResponse({ ok: true });
      }
    });
  }
})();