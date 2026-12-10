(() => {
  const IS_TOP = window === window.top;
  const IS_COPOMPLUS =
    location.hostname.includes('copomplus.vercel.app') ||
    location.hostname.includes('localhost') ||
    location.hostname.includes('127.0.0.1');

  const STORAGE_KEY_BINDINGS = 'sade_bindings_v5';
  const STORAGE_KEY_MANUAL_DEBUG = 'sade_manual_debug_v1';
  const STORAGE_KEY_COPOMPLUS_BINDING = 'copomplus_output_selector_v2';
  const STORAGE_KEY_SEPARATOR = 'c2s_separator';
  const IMPORTANT_SOURCES_KEY = 'capi_important_sources';
  const CAPSLOCK = true;
  const SCORE_AUTO = 65;

  const SADE_IFRAME_SELECTORS = [
    '#iframeContainer',
    'iframe[name="container"]',
    'iframe[id="iframeContainer"]'
  ];

  const PRESET_SEPARATORS = [
    { label: 'Pipe ( | )', value: ' | ' },
    { label: 'Hífen ( - )', value: ' - ' },
    { label: 'Barra ( / )', value: ' / ' },
    { label: 'Ponto e vírgula ( ; )', value: ' ; ' },
    { label: 'Bullet ( • )', value: ' • ' }
  ];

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
      [/\bnome\s+do\s+solicitante\b/, 95],
      [/\bsolicitante\b/, 85],
      [/\brequerente\b/, 80],
      [/\bcomunicante\b/, 80],
      [/\bdenunciante\b/, 80],
      [/\bnome\b/, 65]
    ],
    contato: [
      [/\btelefone\b/, 90],
      [/\bfone\b/, 85],
      [/\bcelular\b/, 80],
      [/\bwhatsapp\b/, 80],
      [/\btel\b/, 75],
      [/\bcontato\b/, 65]
    ],
    municipio: [
      [/\bmunicipios?\b/, 95],
      [/\bcidade\b/, 90],
      [/\bcomarca\b/, 75],
      [/\blocalidade\b/, 65],
      [/\bmun\b/, 65]
    ],
    endereco: [
      [/\blogradouro\b/, 95],
      [/\brua\b/, 85],
      [/\bavenida\b/, 85],
      [/\bendereco\b/, 80],
      [/\bvia\b/, 55]
    ],
    numero: [
      [/\bnumero\b/, 95],
      [/\bnro\b/, 90],
      [/\bnum\b/, 85],
      [/\bnr\b/, 85]
    ],
    bairro: [
      [/\bbairro\b/, 95],
      [/\bsetor\b/, 75],
      [/\bdistrito\b/, 65]
    ],
    complemento: [
      [/\bcomplemento\s*(?:e\s*|\/\s*|\-\s*)?referencia\b/, 98],
      [/\bcomplemento\b/, 95],
      [/\bcomplementacao\b/, 90],
      [/\bponto\s*(?:de\s*)?referencia\b/, 90],
      [/\bcompl\b/, 85],
      [/\breferencias?\b/, 80],
      [/\bapartamento\b/, 75],
      [/\bapto?\b/, 70],
      [/\bproximidade\b/, 70]
    ],
    descricao: [
      [/\brelato\b/, 95],
      [/\bhistorico\s+da\s+ocorrencia\b/, 95],
      [/\bocorr[e]ncia\b/, 90],
      [/\bdescricao\b/, 85],
      [/\bdetalhamento\b/, 80],
      [/\bnarrativa\b/, 75]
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
    /\bcomments?\b/,
    /\bpesquis[ae]s?\b/,
    /\bbuscas?\b/,
    /\bfiltros?\b/,
    /\bsearch(?:es)?\b/,
    /\bnotas?\b/,
    /\bdespacho\b/
  ];

  const Shortcuts = window.CapiShortcuts;
  const Gemini = window.CapiGemini;

  let activePicker = null;
  let hoveredEl = null;
  let shadowRoot = null;
  let hostEl = null;
  let bindPanelEl = null;
  let quickBarEl = null;
  let chatDrawerEl = null;

  let bindings = {};
  let manualDebugInfo = null;
  let copomplusBinding = '#resultado';
  let separator = ' | ';
  let copomplusText = '';
  let shortcutsMap = Shortcuts ? Shortcuts.getDefaultMap() : {};
  let recordingShortcutId = null;

  let renderBindingsFn = null;
  let renderManualDebugFn = null;
  let renderShortcutsUiFn = null;
  let refreshCopomPlusFn = null;
  let syncSeparatorUiFn = null;
  let syncShortcutBadgesFn = null;
  let syncDrawerGeminiStatusFn = null;

  let boundDocsForPicker = [];
  const observedFormDocs = new WeakSet();
  const keyboundDocs = new WeakSet();
  let isTransferring = false;
  let lastShortcutExecAt = 0;

  /* ------------------------------------------------------------------ */
  /* Utilitários de texto e formatação                                   */
  /* ------------------------------------------------------------------ */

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

  function formatSeparator(rawSep) {
    const str = String(rawSep ?? ' | ');
    if (!str.trim()) return ' | ';
    return ` ${str.trim()} `;
  }

  function saveSeparator(nextSep) {
    const formatted = formatSeparator(nextSep);
    separator = formatted;
    chrome.storage.local.set({ [STORAGE_KEY_SEPARATOR]: formatted }, () => {
      if (syncSeparatorUiFn) syncSeparatorUiFn();
    });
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
      .trim()
      .slice(0, 200);
  }

  /* ------------------------------------------------------------------ */
  /* Navegação entre documentos / iframes / shadow DOM                   */
  /* ------------------------------------------------------------------ */

  function getFrameDocSafe(fr) {
    if (!fr) return null;
    try {
      const doc = fr.contentDocument;
      if (!doc || !doc.body) return null;
      if (doc.URL === 'about:blank' && !doc.body.childNodes.length) return null;
      return doc;
    } catch (_) {
      return null;
    }
  }

  function getAccessibleDocuments(rootDoc = document, frameChain = []) {
    const entries = [{ doc: rootDoc, frameChain }];
    const prioritized = [];
    const seen = new Set();

    for (const sel of SADE_IFRAME_SELECTORS) {
      try {
        const el = rootDoc.querySelector(sel);
        if (el && el.tagName === 'IFRAME' && !seen.has(el)) {
          prioritized.push(el);
          seen.add(el);
        }
      } catch (_) {}
    }

    for (const fr of Array.from(rootDoc.querySelectorAll('iframe'))) {
      if (!seen.has(fr)) {
        prioritized.push(fr);
        seen.add(fr);
      }
    }

    for (const fr of prioritized) {
      const doc = getFrameDocSafe(fr);
      if (doc) {
        entries.push(...getAccessibleDocuments(doc, [...frameChain, fr]));
      }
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
      searchRoot = getFrameDocSafe(frameEl);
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

  /* ------------------------------------------------------------------ */
  /* Leitura e escrita em campos de formulário                           */
  /* ------------------------------------------------------------------ */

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

  function clearElementValue(el) {
    if (!el) return false;
    const win = el.ownerDocument?.defaultView || window;
    el.focus();

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto =
        el.tagName === 'TEXTAREA'
          ? win.HTMLTextAreaElement.prototype
          : win.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, '');
      else el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      el.textContent = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    return false;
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
      if (setter) setter.call(el, '');
      else el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));

      if (setter) setter.call(el, finalText);
      else el.value = finalText;

      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      el.textContent = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.textContent = finalText;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    return false;
  }

  function autoBindCopomPlusResultado() {
    if (!IS_COPOMPLUS) return false;
    const resultadoEl = document.querySelector('#resultado');
    if (!resultadoEl) return false;

    const desc = getElementDescriptor(resultadoEl, document, []);
    if (desc && copomplusBinding !== desc) {
      copomplusBinding = desc;
      chrome.storage.local.set({ [STORAGE_KEY_COPOMPLUS_BINDING]: desc });
    }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Detecção automática e diagnóstico de campos do SADE                 */
  /* ------------------------------------------------------------------ */

  function collectFieldSignals(el, doc) {
    const signals = [];
    const pushSig = (type, raw) => {
      const norm = normalizeSignal(raw);
      if (norm && norm.length <= 200) signals.push([type, norm]);
    };

    const labels = [...(el.labels || [])];
    if (el.id) {
      pushSig('id', el.id);
      doc.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach((l) => {
        if (!labels.includes(l)) labels.push(l);
      });
    }
    const wrappingLabel = el.closest('label');
    if (wrappingLabel && !labels.includes(wrappingLabel)) labels.push(wrappingLabel);

    for (const label of labels) {
      const copy = label.cloneNode(true);
      copy.querySelectorAll('input,textarea,select,button').forEach((n) => n.remove());
      pushSig('label', copy.textContent);
    }

    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      labelledBy.split(/\s+/).forEach((refId) => {
        const refEl = doc.getElementById(refId);
        if (refEl) pushSig('aria-labelledby', refEl.textContent);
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
      if (val) pushSig(attr, val);
    });

    if (el.tagName === 'SELECT' && el.options?.length > 0 && !el.options[0].value) {
      pushSig('select-placeholder', el.options[0].text);
    }

    const td = el.closest('td,th');
    if (td?.previousElementSibling) {
      const prevCell = td.previousElementSibling;
      if (
        (prevCell.tagName === 'TD' || prevCell.tagName === 'TH') &&
        !prevCell.querySelector('input,textarea,select')
      ) {
        pushSig('table-cell', prevCell.textContent);
      }
    }

    const prevSib = el.previousElementSibling;
    if (prevSib && ['LABEL', 'SPAN', 'DIV', 'STRONG'].includes(prevSib.tagName)) {
      pushSig('prev-sibling', prevSib.textContent);
    }

    const parent = el.parentElement;
    if (parent) {
      const clone = parent.cloneNode(true);
      clone.querySelectorAll('input,textarea,select,button,script,style,ul,ol').forEach((n) => n.remove());
      pushSig('parent-text', clone.textContent);

      if (parent.previousElementSibling) {
        const prevTag = parent.previousElementSibling.tagName;
        if (
          ['LABEL', 'SPAN', 'DIV', 'TH', 'TD', 'P', 'STRONG'].includes(prevTag) &&
          !parent.previousElementSibling.querySelector('input,textarea,select')
        ) {
          pushSig('parent-prev-sibling', parent.previousElementSibling.textContent);
        }
      }
    }

    const group = el.closest(
      '.form-group, .field, .p-field, .mat-form-field, .input-group, [class*="col-"], [class*="field"], [class*="form"]'
    );
    if (group) {
      const groupControls = group.querySelectorAll(
        'input:not([type="hidden"]):not([type="button"]):not([type="submit"]), textarea, select, [role="combobox"]'
      );
      if (groupControls.length === 1) {
        group.querySelectorAll('label, mat-label, .control-label, .form-label, span, div').forEach((lbl) => {
          if (lbl.children.length === 0) pushSig('group-text', lbl.textContent);
        });
      }
    }

    return signals;
  }

  function scoreElementForField(el, fieldKey, doc) {
    const patterns = FIELD_SIGNALS[fieldKey];
    if (!patterns) return { score: 0, source: '' };

    const signals = collectFieldSignals(el, doc);
    if (!signals.length) return { score: 0, source: '' };

    if (fieldKey === 'descricao') {
      if (signals.some(([, txt]) => DESCRICAO_EXCLUSIONS.some((rx) => rx.test(txt)))) {
        return { score: 0, source: '' };
      }
    }

    if (fieldKey === 'numero') {
      if (signals.some(([, txt]) => NUMERO_EXCLUSIONS.some((rx) => rx.test(txt)))) {
        return { score: 0, source: '' };
      }
    }

    let best = 0;
    let bestSource = '';

    for (const [signalType, signalText] of signals) {
      for (const [pattern, baseScore] of patterns) {
        if (pattern.test(signalText)) {
          let modifier = 0;
          if (['label', 'aria-label', 'aria-labelledby'].includes(signalType)) modifier = 5;
          else if (['parent-text', 'group-text', 'parent-prev-sibling'].includes(signalType)) modifier = -10;
          const score = Math.min(100, Math.max(0, baseScore + modifier));
          if (score > best) {
            best = score;
            bestSource = `${signalType}:${signalText.slice(0, 45)}`;
          }
        }
      }
    }

    return { score: best, source: bestSource };
  }

  function extractElementDiagnostics(el, doc, descriptor, fieldKey, fieldLabel) {
    if (!el) return null;
    const signals = collectFieldSignals(el, doc);
    const parent = el.parentElement;

    const attrs = Array.from(el.attributes || [])
      .filter((a) => !/^value$/i.test(a.name))
      .map((a) => `${a.name}="${String(a.value).slice(0, 80)}"`)
      .join(' ');
    const openTag = `<${el.tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>`;

    let framePath = '';
    try {
      const u = new URL(doc.URL);
      framePath = u.pathname;
    } catch (_) {
      framePath = String(doc.URL || '').slice(0, 120);
    }

    return {
      campo: `${fieldLabel} (${fieldKey})`,
      framePath,
      descriptor,
      openTag,
      tag: el.tagName,
      type: el.type || '',
      id: el.id || '',
      name: el.getAttribute('name') || '',
      placeholder: el.getAttribute('placeholder') || '',
      ariaLabel: el.getAttribute('aria-label') || '',
      title: el.getAttribute('title') || '',
      className: typeof el.className === 'string' ? el.className : '',
      parent: parent
        ? `${parent.tagName.toLowerCase()}${parent.id ? '#' + parent.id : ''}${
            typeof parent.className === 'string' && parent.className.trim()
              ? '.' + parent.className.trim().split(/\s+/).slice(0, 3).join('.')
              : ''
          }`
        : '',
      signals: signals.slice(0, 12).map(([t, v]) => `${t}: "${v}"`),
      capturadoEm: new Date().toLocaleTimeString('pt-BR')
    };
  }

  function formatManualDebugText(info) {
    if (!info) {
      return 'Nenhum vínculo manual capturado. Clique em "Vinc"/"Alt" e selecione o campo na tela.';
    }
    return [
      `CAMPO: ${info.campo} | FRAME: ${info.framePath || '(top)'}`,
      `SELETOR: ${info.descriptor}`,
      `TAG: ${info.openTag}`,
      `ID: ${info.id || '-'} | NAME: ${info.name || '-'} | TYPE: ${info.type || '-'}`,
      `PLACEHOLDER: ${info.placeholder || '-'} | ARIA: ${info.ariaLabel || '-'} | PAI: ${info.parent || '-'}`,
      `SINAIS: ${info.signals?.length ? info.signals.join(' ; ') : '(nenhum)'}`
    ].join('\n');
  }

  function autoDetectSadeFields() {
    let mapped = 0;

    for (const key of Object.keys(bindings)) {
      if (bindings[key] && !queryElementByDescriptor(bindings[key])) {
        delete bindings[key];
      }
    }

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

    const allControls = [];
    for (const { doc, frameChain } of docs) {
      const controls = Array.from(doc.querySelectorAll(controlSelector)).filter((el) => !el.disabled);
      for (const el of controls) {
        allControls.push({ el, doc, frameChain });
      }
    }

    const orderedFields = [
      ...SADE_FIELDS.filter((f) => f.key === 'descricao'),
      ...SADE_FIELDS.filter((f) => f.key !== 'descricao')
    ];

    for (const field of orderedFields) {
      if (bindings[field.key]) continue;

      const candidates = [];
      for (const item of allControls) {
        const { el, doc } = item;
        if (usedEls.has(el)) continue;
        if (field.key === 'descricao' && el.tagName !== 'TEXTAREA' && !el.isContentEditable) {
          continue;
        }
        const { score, source } = scoreElementForField(el, field.key, doc);
        if (score >= SCORE_AUTO) {
          candidates.push({ ...item, score, source });
        }
      }

      candidates.sort((a, b) => b.score - a.score);
      if (candidates.length > 0) {
        const best = candidates[0];
        const desc = getElementDescriptor(best.el, best.doc, best.frameChain);
        if (desc) {
          bindings[field.key] = desc;
          usedEls.add(best.el);
          mapped += 1;
        }
      }
    }

    if (mapped > 0) {
      chrome.storage.local.set({ [STORAGE_KEY_BINDINGS]: bindings }, () => {
        if (renderBindingsFn) renderBindingsFn();
      });
    } else if (renderBindingsFn) {
      renderBindingsFn();
    }
    return mapped;
  }

  /* ------------------------------------------------------------------ */
  /* Seletor visual de elementos (Picker)                                */
  /* ------------------------------------------------------------------ */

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
        cb(lbl, descriptor, target, doc);
      };

      doc.addEventListener('pointerover', onMove, true);
      doc.addEventListener('click', onClick, true);
      boundDocsForPicker.push({ doc, onMove, onClick });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Shadow DOM & Modais Arrastáveis                                     */
  /* ------------------------------------------------------------------ */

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
      el.style.left = `${Math.min(Math.max(0, origLeft + dx), maxLeft)}px`;
      el.style.top = `${Math.min(Math.max(0, origTop + dy), maxTop)}px`;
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
      * { box-sizing: border-box; font-family: 'Inter', system-ui, -apple-system, sans-serif; }
      #quick-bar {
        position: fixed; bottom: 10px; right: 10px;
        width: 215px; max-width: calc(100vw - 20px);
        background: #0b1120; color: #f8fafc; border-radius: 9px;
        box-shadow: 0 10px 24px rgba(2, 6, 23, 0.65); font-size: 10.5px;
        z-index: 2147483647; border: 1px solid rgba(148, 163, 184, 0.24);
        padding: 6px; display: none; flex-direction: column;
        align-items: stretch; gap: 5px; pointer-events: auto;
      }
      #quick-top {
        display: flex; justify-content: space-between; align-items: center; gap: 4px;
        font-weight: 700; color: #f1f5f9; cursor: grab; padding: 0 2px;
        user-select: none; touch-action: none; letter-spacing: 0.02em;
        white-space: nowrap;
      }
      #quick-top:active { cursor: grabbing; }
      #quick-bar .cp-preview {
        max-width: 100%; width: 100%; padding: 3px 6px; font-size: 9.5px;
      }
      #quick-bar .sep-box {
        width: 100%; justify-content: space-between; padding: 3px 6px;
      }
      #quick-bar .sep-box select {
        flex: 1; min-width: 0; max-width: 120px;
      }
      #quick-bar button:not(.close-btn) {
        width: 100%; text-align: left; padding: 5px 7px; font-size: 9.5px;
      }
      #quick-bar .kbd-hint {
        float: right; margin-left: 4px;
      }
      #bind-panel {
        position: fixed; bottom: 10px; right: 10px;
        width: min(760px, calc(100vw - 20px));
        max-height: calc(100vh - 24px);
        background: #0b1120; color: #f8fafc; border-radius: 9px;
        box-shadow: 0 10px 24px rgba(2, 6, 23, 0.65); font-size: 11px;
        z-index: 2147483647; border: 1px solid rgba(148, 163, 184, 0.24);
        overflow: hidden; display: none; pointer-events: auto;
      }
      #bind-header {
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
        padding: 6px 10px; background: #111827; font-weight: 700;
        border-bottom: 1px solid rgba(148, 163, 184, 0.16);
        cursor: grab; user-select: none; touch-action: none;
      }
      #bind-header:active { cursor: grabbing; }
      #bind-body {
        padding: 7px 8px; display: flex; flex-direction: column; gap: 6px;
        overflow-y: auto; max-height: calc(100vh - 60px);
      }

      /* Drawer Flutuante do Chat Capivara (Alt + Shift + Q) */
      #capi-chat-drawer {
        position: fixed; top: 12px; right: 12px;
        width: min(390px, calc(100vw - 24px));
        height: min(600px, calc(100vh - 24px));
        background: #0f172a; color: #e2e8f0; border-radius: 12px;
        box-shadow: 0 18px 40px rgba(2, 6, 23, 0.78);
        border: 1px solid rgba(148, 163, 184, 0.28);
        display: none; flex-direction: column; overflow: hidden;
        z-index: 2147483647; pointer-events: auto; font-size: 12.5px;
      }
      #capi-chat-header {
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
        padding: 9px 12px; background: #111827;
        border-bottom: 1px solid rgba(148, 163, 184, 0.18);
        cursor: grab; user-select: none; touch-action: none;
      }
      #capi-chat-header:active { cursor: grabbing; }
      .capi-title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .capi-status-pill {
        font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px;
        background: #1e293b; color: #93c5fd; border: 1px solid #334155;
      }
      .capi-status-pill.ok { background: #064e3b; color: #a7f3d0; border-color: #059669; }
      #capi-gemini-cfg {
        display: none; flex-direction: column; gap: 6px;
        padding: 9px 12px; background: #0b1220;
        border-bottom: 1px solid rgba(148, 163, 184, 0.2);
      }
      #capi-gemini-cfg input, #capi-gemini-cfg select {
        width: 100%; background: #1e293b; color: #f8fafc;
        border: 1px solid #334155; border-radius: 6px; padding: 6px 8px; font-size: 11.5px;
      }
      #capi-chat-log {
        flex: 1; overflow-y: auto; padding: 10px 12px;
        display: flex; flex-direction: column; gap: 8px;
      }
      .capi-msg {
        max-width: 88%; padding: 8px 10px; border-radius: 10px;
        white-space: pre-wrap; word-break: break-word; line-height: 1.4; font-size: 12.5px;
      }
      .capi-msg.me { align-self: flex-end; background: #2563eb; color: #fff; }
      .capi-msg.bot { align-self: flex-start; background: #1e293b; border: 1px solid #334155; color: #e2e8f0; }
      .capi-act {
        align-self: flex-start; display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
        background: #0b1220; border: 1px dashed #334155; padding: 7px 9px; border-radius: 9px;
      }
      .capi-act code { color: #93c5fd; font-size: 11px; }
      #capi-chat-quick {
        display: flex; flex-wrap: wrap; gap: 5px; padding: 6px 10px;
        border-top: 1px solid rgba(148, 163, 184, 0.12);
      }
      #capi-chat-quick button {
        background: #1e293b; border: 1px solid #334155; color: #e2e8f0; font-size: 10.5px; padding: 4px 7px;
      }
      #capi-chat-form {
        display: flex; gap: 6px; padding: 9px 10px; background: #111827;
        border-top: 1px solid rgba(148, 163, 184, 0.18);
      }
      #capi-chat-input {
        flex: 1; background: #1e293b; color: #f8fafc; border: 1px solid #334155;
        border-radius: 8px; padding: 7px 10px; font-size: 12.5px; outline: none;
      }
      #capi-chat-input:focus { border-color: #38bdf8; }

      .top-toolbar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      }
      .fields-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(165px, 1fr));
        gap: 4px 8px;
        border-top: 1px solid rgba(148, 163, 184, 0.16);
        padding-top: 6px;
      }
      button {
        border: none; border-radius: 6px; padding: 5px 8px; color: #fff;
        cursor: pointer; font-size: 10px; font-weight: 700; line-height: 1.15;
        white-space: nowrap; transition: filter 0.15s ease, transform 0.08s ease;
      }
      button:hover { filter: brightness(1.08); }
      button:active { transform: scale(0.99); }
      select, input.sep-input {
        background: #0f172a; color: #f8fafc; border: 1px solid #334155;
        border-radius: 5px; padding: 3px 6px; font-size: 10px; outline: none;
      }
      select:focus, input.sep-input:focus { border-color: #38bdf8; }
      .sep-box {
        display: flex; flex-direction: row; align-items: center; gap: 5px;
        background: #111827; padding: 4px 7px; border-radius: 6px;
        border: 1px solid rgba(148, 163, 184, 0.14);
      }
      .row {
        display: flex; justify-content: space-between; align-items: center; gap: 4px;
        background: #111827; padding: 3px 6px; border-radius: 5px;
        border: 1px solid rgba(148, 163, 184, 0.1);
      }
      .field-label {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px;
      }
      .btn-sm { padding: 2px 6px; font-size: 9.5px; flex-shrink: 0; border-radius: 4px; }
      .close-btn {
        background: transparent; color: #94a3b8; padding: 0 4px; font-size: 15px; line-height: 1;
      }
      .close-btn:hover { color: #f8fafc; }
      .cp-preview {
        background: #111827; padding: 4px 8px; border-radius: 6px;
        border: 1px solid rgba(148, 163, 184, 0.14);
        font-size: 10px; color: #cbd5e1; white-space: nowrap;
        overflow: hidden; text-overflow: ellipsis; max-width: 240px;
      }
      .kbd-hint {
        display: inline-block; margin-left: 4px; padding: 1px 4px;
        border-radius: 3px; background: rgba(2, 6, 23, 0.45);
        border: 1px solid rgba(255, 255, 255, 0.22);
        font-family: ui-monospace, monospace; font-size: 9px; font-weight: 600;
      }
      .shortcuts-box {
        display: flex; flex-direction: column; gap: 5px;
        background: #0f172a; padding: 6px 8px; border-radius: 6px;
        border: 1px solid rgba(148, 163, 184, 0.2);
      }
      .shortcuts-header {
        display: flex; justify-content: space-between; align-items: center; gap: 6px;
        font-size: 10px; font-weight: 700; color: #e2e8f0;
      }
      .shortcuts-list {
        display: flex; flex-direction: column; gap: 4px;
      }
      .sc-row {
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
        background: #111827; padding: 4px 7px; border-radius: 5px;
        border: 1px solid rgba(148, 163, 184, 0.12);
      }
      .sc-info {
        display: flex; flex-direction: column; gap: 1px; min-width: 0;
      }
      .sc-title { font-size: 10px; font-weight: 700; color: #f1f5f9; }
      .sc-desc { font-size: 9.5px; color: #94a3b8; line-height: 1.25; }
      .sc-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .sc-key-btn {
        background: #1e293b; border: 1px solid #38bdf8; color: #e0f2fe;
        font-family: ui-monospace, monospace; font-size: 9.5px; padding: 3px 7px;
      }
      .sc-key-btn.recording {
        background: #7c2d12; border-color: #fb923c; color: #ffedd5;
      }
      .debug-box {
        display: flex; flex-direction: column; gap: 4px;
        background: #0f172a; padding: 5px 7px; border-radius: 6px;
        border: 1px solid rgba(56, 189, 248, 0.3);
      }
      .debug-header {
        display: flex; justify-content: space-between; align-items: center; gap: 6px;
        font-size: 10px; font-weight: 700; color: #38bdf8;
      }
      .debug-output {
        width: 100%; height: 56px; min-height: 46px; max-height: 100px; resize: vertical;
        background: #020617; color: #e2e8f0; border: 1px solid #1e293b;
        border-radius: 5px; padding: 4px 6px; font-size: 9.5px; line-height: 1.3;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        outline: none; user-select: text;
      }
      #toast {
        position: fixed; bottom: 14px; left: 50%; transform: translateX(-50%);
        background: #0b1120; color: #f8fafc; padding: 7px 14px; border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.25); font-size: 11px; font-weight: 600;
        z-index: 2147483647; box-shadow: 0 8px 20px rgba(0,0,0,0.45);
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

  function buildSeparatorControl() {
    const box = document.createElement('div');
    box.className = 'sep-box';

    const lbl = document.createElement('span');
    lbl.style.color = '#94a3b8';
    lbl.style.fontSize = '9.5px';
    lbl.style.fontWeight = '600';
    lbl.style.whiteSpace = 'nowrap';
    lbl.textContent = 'Sep:';

    const select = document.createElement('select');
    PRESET_SEPARATORS.forEach((opt) => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      select.appendChild(o);
    });
    const customOpt = document.createElement('option');
    customOpt.value = '__custom__';
    customOpt.textContent = 'Custom...';
    select.appendChild(customOpt);

    const customInput = document.createElement('input');
    customInput.type = 'text';
    customInput.className = 'sep-input';
    customInput.placeholder = '- / ;';
    customInput.style.width = '54px';
    customInput.maxLength = 12;

    const refreshUi = () => {
      const matched = PRESET_SEPARATORS.find((p) => p.value === separator);
      if (matched) {
        select.value = matched.value;
        customInput.style.display = 'none';
      } else {
        select.value = '__custom__';
        customInput.style.display = 'inline-block';
        customInput.value = separator.trim();
      }
    };

    select.addEventListener('change', () => {
      if (select.value === '__custom__') {
        customInput.style.display = 'inline-block';
        customInput.focus();
      } else {
        customInput.style.display = 'none';
        saveSeparator(select.value);
        showToast(`Separador: "${select.value.trim()}"`);
      }
    });

    customInput.addEventListener('change', () => {
      saveSeparator(customInput.value);
      showToast(`Separador: "${formatSeparator(customInput.value).trim()}"`);
    });

    customInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveSeparator(customInput.value);
        showToast(`Separador: "${formatSeparator(customInput.value).trim()}"`);
      }
    });

    const prevSync = syncSeparatorUiFn;
    syncSeparatorUiFn = () => {
      if (prevSync) prevSync();
      refreshUi();
    };

    refreshUi();
    box.append(lbl, select, customInput);
    return box;
  }

  /* ------------------------------------------------------------------ */
  /* Sincronização CopomPlus e Colagem no SADE                           */
  /* ------------------------------------------------------------------ */

  function readCopomPlusOutputElement() {
    const boundDesc = copomplusBinding || '#resultado';
    const el =
      queryElementByDescriptor(boundDesc) ||
      document.querySelector('#resultado, [id*="resultado"], textarea, [contenteditable="true"]');
    return el ? readElementValue(el) : '';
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
    autoBindCopomPlusResultado();
    const text = readCopomPlusOutputElement();
    if (text) saveCopomPlusTextIfChanged(text);
  }

  function getLatestCopomPlusText() {
    return new Promise((resolve) => {
      chrome.storage.local.get('copomplusPayload', (res) => {
        const stored = stripLineBreaks(res.copomplusPayload?.text || '');
        if (stored) {
          copomplusText = stored;
          resolve(stored);
          return;
        }
        resolve(stripLineBreaks(copomplusText || ''));
      });
    });
  }

  function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function normalizeForMatch(str) {
    return stripLineBreaks(str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  /**
   * Remove ocorrências duplicadas de numero, bairro e municipio de dentro do `endereco`
   * para que cada informação apareça apenas uma vez no resultado final.
   */
  function sanitizeEndereco(rawEndereco, { numero = '', bairro = '', municipio = '' } = {}) {
    let addr = cleanRedundantRegion(rawEndereco, true);
    if (!addr) return '';

    addr = addr.replace(/\s*[\/-]\s*(?:PR|PARANA)\b.*$/i, '').trim();

    const extraParts = [municipio, bairro, numero]
      .map((v) => cleanRedundantRegion(v, true))
      .filter(Boolean);

    for (const part of extraParts) {
      const escaped = escapeRegExp(part);
      const tokenRegex = new RegExp(
        `(?:^|[\\s,;/\\-]+)${escaped}(?=$|[\\s,;/\\-]+)`,
        'gi'
      );
      addr = addr.replace(tokenRegex, ' ');
    }

    return addr
      .replace(/\s*([,;/\-])\s*(?:[,;/\-]\s*)+/g, '$1 ')
      .replace(/\s*,\s*/g, ', ')
      .replace(/^[\s,;/\-]+|[\s,;/\-]+$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function buildFormattedParts(includeCopomPlus = true, latestCpText = '') {
    const readBound = (k, isLocation = false) => {
      if (!bindings[k]) return '';
      const el = queryElementByDescriptor(bindings[k]);
      if (!el) return '';
      return cleanRedundantRegion(readElementValue(el), isLocation);
    };

    const nomeRaw = readBound('nome', false);
    const contatoRaw = readBound('contato', false);
    const municipioRaw = readBound('municipio', true);
    const numeroRaw = readBound('numero', false);
    const bairroRaw = readBound('bairro', true);
    const enderecoSanitized = sanitizeEndereco(readBound('endereco', true), {
      numero: numeroRaw,
      bairro: bairroRaw,
      municipio: municipioRaw
    });
    const complementoRaw = readBound('complemento', true);

    const candidateParts = [
      nomeRaw,
      contatoRaw,
      municipioRaw,
      enderecoSanitized,
      numeroRaw,
      bairroRaw,
      complementoRaw
    ];

    const seenNormalized = new Set();
    const parts = [];

    for (const raw of candidateParts) {
      const formatted = applyCase(raw);
      if (!formatted) continue;
      const normKey = normalizeForMatch(formatted);
      if (seenNormalized.has(normKey)) continue;
      seenNormalized.add(normKey);
      parts.push(formatted);
    }

    if (includeCopomPlus) {
      const cp = applyCase(cleanRedundantRegion(latestCpText, false));
      if (cp) parts.push(cp);
    }

    return parts;
  }

  /**
   * Garante que "COLAR SÓ SADE" nunca duplique o cabeçalho do SADE caso o usuário clique
   * mais de uma vez ou o campo DESCRIÇÃO já comece com os dados do SADE (mesmo com
   * pequenas diferenças de formatação ou separador).
   */
  function prependWithoutDuplicateBlock(existingRaw, sadeParts, sep) {
    const sadeBlock = sadeParts.join(sep).trim();
    const cleanedExisting = applyCase(existingRaw || '');
    if (!sadeBlock) return cleanedExisting;
    if (!cleanedExisting) return sadeBlock;

    // 1. Checa se já começa exatamente com o bloco atual
    const sepTrim = escapeRegExp(sep.trim());
    const alreadyAtStartRx = new RegExp(`^${escapeRegExp(sadeBlock)}(?:\\s*${sepTrim}\\s*|$)`, 'i');
    if (alreadyAtStartRx.test(cleanedExisting)) {
      return cleanedExisting;
    }

    // 2. Se o texto existente começa com um bloco SADE anterior (ex: antes da limpeza de ",CURITIBA"
    // ou com outro separador), remove o cabeçalho antigo e mantém apenas o relato/texto posterior.
    const allSeparatorsRx = /\s*(?:\||;|•|\/|\s-\s)\s*/;
    const segments = cleanedExisting.split(allSeparatorsRx).map((s) => s.trim()).filter(Boolean);

    if (segments.length >= 2) {
      const knownKeys = new Set(sadeParts.map((p) => normalizeForMatch(p)));
      const anchorKeys = new Set(
        [sadeParts[0], sadeParts[1], sadeParts[2]].filter(Boolean).map((p) => normalizeForMatch(p))
      );

      let matchedPrefixCount = 0;
      let hitAnchor = false;

      for (let i = 0; i < segments.length; i++) {
        const segNorm = normalizeForMatch(segments[i]);
        const isKnownExact = knownKeys.has(segNorm);
        // Também reconhece endereço antigo antes da remoção de ",MUNICIPIO"
        const isOldCompositeAddr =
          sadeParts[3] &&
          segNorm.startsWith(normalizeForMatch(sadeParts[3])) &&
          segNorm.length <= normalizeForMatch(sadeParts[3]).length + 45;

        if (isKnownExact || isOldCompositeAddr) {
          matchedPrefixCount++;
          if (anchorKeys.has(segNorm)) hitAnchor = true;
        } else {
          break;
        }
      }

      if (matchedPrefixCount >= 2 && hitAnchor) {
        const remainingTail = segments.slice(matchedPrefixCount).join(sep).trim();
        return remainingTail ? applyCase(`${sadeBlock}${sep}${remainingTail}`) : sadeBlock;
      }
    }

    return applyCase(`${sadeBlock}${sep}${cleanedExisting}`);
  }

  async function transferToDescricao(includeCopomPlus = true) {
    if (isTransferring) return;
    isTransferring = true;

    try {
      autoDetectSadeFields();

      const descEl = bindings.descricao ? queryElementByDescriptor(bindings.descricao) : null;
      if (!descEl) {
        showToast('Vincule "DESCRIÇÃO" (2 cliques no ícone ou Alt+Shift+V).');
        return;
      }

      const latestCp = includeCopomPlus ? await getLatestCopomPlusText() : '';
      const newParts = buildFormattedParts(includeCopomPlus, latestCp);
      if (!newParts.length) {
        showToast('Nenhum dado para colar.');
        return;
      }

      const sep = formatSeparator(separator);
      const savedExistingText = readElementValue(descEl);

      const finalOutput = includeCopomPlus
        ? applyCase(newParts.join(sep).trim())
        : prependWithoutDuplicateBlock(savedExistingText, newParts, sep);

      clearElementValue(descEl);
      writeElementValue(descEl, finalOutput);

      showToast(includeCopomPlus ? 'Colado SADE + CopomPlus!' : 'Colado SÓ SADE antes do texto!');
    } finally {
      setTimeout(() => {
        isTransferring = false;
      }, 250);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Drawer do Chat Capivara (Alt + Shift + Q na página)                 */
  /* ------------------------------------------------------------------ */

  function buildChatDrawer() {
    mountShadowHost();
    if (chatDrawerEl) return chatDrawerEl;

    chatDrawerEl = document.createElement('div');
    chatDrawerEl.id = 'capi-chat-drawer';

    const header = document.createElement('div');
    header.id = 'capi-chat-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'capi-title-wrap';
    const title = document.createElement('strong');
    title.textContent = '🦫 Capi';
    const statusPill = document.createElement('span');
    statusPill.className = 'capi-status-pill';
    statusPill.textContent = 'IA';
    titleWrap.append(title, statusPill);

    const headerBtns = document.createElement('div');
    headerBtns.style.cssText = 'display:flex;align-items:center;gap:5px;';

    const btnCfg = makeBtn('Config. IA', '#334155', 'btn-sm');
    const closeBtn = document.createElement('button');
    closeBtn.className = 'close-btn';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      chatDrawerEl.style.display = 'none';
    });

    headerBtns.append(btnCfg, closeBtn);
    header.append(titleWrap, headerBtns);

    const cfgBox = document.createElement('div');
    cfgBox.id = 'capi-gemini-cfg';

    const cfgHint = document.createElement('div');
    cfgHint.style.cssText = 'font-size:11px;color:#94a3b8;line-height:1.3;';
    cfgHint.textContent = 'Cole sua chave gratuita do Google AI Studio (aistudio.google.com) para conectar direto à IA (Gemini):';

    const keyInput = document.createElement('input');
    keyInput.type = 'password';
    keyInput.placeholder = 'Chave API da IA (AIza...)';

    const modelSelect = document.createElement('select');
    ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'].forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = `Modelo: ${m}`;
      modelSelect.appendChild(opt);
    });

    const btnSaveCfg = makeBtn('Salvar & Conectar IA', '#16a34a');
    cfgBox.append(cfgHint, keyInput, modelSelect, btnSaveCfg);

    syncDrawerGeminiStatusFn = async () => {
      if (!Gemini) return;
      const s = await Gemini.loadSettings();
      keyInput.value = s.apiKey || '';
      modelSelect.value = s.model || 'gemini-3.5-flash-lite';
      if (s.apiKey) {
        statusPill.textContent = `IA • ${s.model}`;
        statusPill.className = 'capi-status-pill ok';
      } else {
        statusPill.textContent = 'Servidor Vercel';
        statusPill.className = 'capi-status-pill';
      }
    };

    btnCfg.addEventListener('click', async () => {
      await syncDrawerGeminiStatusFn();
      cfgBox.style.display = cfgBox.style.display === 'flex' ? 'none' : 'flex';
    });

    btnSaveCfg.addEventListener('click', async () => {
      if (!Gemini) return;
      await Gemini.saveSettings({ apiKey: keyInput.value, model: modelSelect.value });
      await syncDrawerGeminiStatusFn();
      cfgBox.style.display = 'none';
      showToast('Configuração da IA salva!');
    });

    const logEl = document.createElement('div');
    logEl.id = 'capi-chat-log';

    const appendMsg = (text, cls) => {
      const d = document.createElement('div');
      d.className = `capi-msg ${cls}`;
      d.textContent = text;
      logEl.appendChild(d);
      logEl.scrollTop = logEl.scrollHeight;
      return d;
    };

    const appendAction = (a) => {
      const NEEDS_CONFIRM = new Set(['open_site', 'paste_to_sade']);
      const exec = () => {
        if (a.name === 'paste_to_sade') {
          toggleQuickBarModal();
          appendMsg('✓ Painel de colagem aberto', 'bot');
          return;
        }
        if (a.name === 'open_bind_panel') {
          toggleBindPanelModal();
          appendMsg('✓ Painel de vínculos aberto', 'bot');
          return;
        }
        chrome.runtime.sendMessage({ type: 'CAPI_RUN_ACTION', name: a.name, args: a.args }, (r) => {
          appendMsg(r?.ok === false ? `⚠️ ${r.error || 'falhou'}` : r?.note || '✓ feito', 'bot');
        });
      };

      if (!NEEDS_CONFIRM.has(a.name)) {
        exec();
        return;
      }

      const box = document.createElement('div');
      box.className = 'capi-act';
      const lbl = document.createElement('span');
      lbl.innerHTML = 'Executar <code></code>?';
      lbl.querySelector('code').textContent = a.name;
      const ok = makeBtn('Sim', '#2563eb', 'btn-sm');
      const no = makeBtn('Não', '#334155', 'btn-sm');
      ok.onclick = () => {
        box.remove();
        exec();
      };
      no.onclick = () => box.remove();
      box.append(lbl, ok, no);
      logEl.appendChild(box);
      logEl.scrollTop = logEl.scrollHeight;
    };

    const sendChat = async (text) => {
      if (!Gemini) return;
      appendMsg(text, 'me');
      const hist = await Gemini.loadHistory();
      hist.push({ role: 'user', text });
      await Gemini.saveHistory(hist);

      const faqHit = window.CapiFAQ ? window.CapiFAQ.match(text) : null;
      if (faqHit) {
        appendMsg(faqHit.answer, 'bot');
        hist.push({ role: 'model', text: faqHit.answer });
        await Gemini.saveHistory(hist);
        if (faqHit.siteKey) appendAction({ name: 'open_site', args: { site: faqHit.siteKey } });
        if (faqHit.action) appendAction(faqHit.action);
        return;
      }

      const thinking = appendMsg('🦫 …', 'bot');
      try {
        const data = await Gemini.askGemini(hist);
        thinking.textContent = data.reply || '…';
        hist.push({ role: 'model', text: data.reply || '' });
        await Gemini.saveHistory(hist);
        (data.actions || []).forEach(appendAction);
      } catch (err) {
        thinking.textContent = `Não consegui conectar à IA (${err.message}). Clique em "Config. IA" acima para inserir sua chave API.`;
      }
    };

    const quickRow = document.createElement('div');
    quickRow.id = 'capi-chat-quick';
    [
      ['Abrir SADE', 'Abrir o SADE'],
      ['CopomPlus', 'Abrir o CopomPlus'],
      ['Teams Importante', 'Abrir o canal importante do Teams'],
      ['Colar no SADE', 'Colar o texto do CopomPlus no SADE'],
      ['Suporte', 'Preciso de suporte']
    ].forEach(([label, prompt]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => sendChat(prompt));
      quickRow.appendChild(b);
    });

    const formEl = document.createElement('form');
    formEl.id = 'capi-chat-form';
    const inputEl = document.createElement('input');
    inputEl.id = 'capi-chat-input';
    inputEl.placeholder = 'Fale com o Capi (IA)…';
    inputEl.autocomplete = 'off';
    const sendBtn = makeBtn('Enviar', '#2563eb');
    sendBtn.type = 'submit';
    formEl.append(inputEl, sendBtn);

    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = inputEl.value.trim();
      if (!val) return;
      inputEl.value = '';
      sendChat(val);
    });

    chatDrawerEl.append(header, cfgBox, logEl, quickRow, formEl);
    shadowRoot.appendChild(chatDrawerEl);
    makeDraggable(chatDrawerEl, header);

    (async () => {
      await syncDrawerGeminiStatusFn();
      const hist = Gemini ? await Gemini.loadHistory() : [];
      if (!hist.length) {
        appendMsg(
          'Oi! Sou o Capi 🦫 Conectado à IA para ajudar no SADE, CopomPlus e avisos importantes do Teams.',
          'bot'
        );
      } else {
        hist.slice(-10).forEach((m) => appendMsg(m.text, m.role === 'user' ? 'me' : 'bot'));
      }

      const data = await chrome.storage.local.get(['capi_inbox', IMPORTANT_SOURCES_KEY]);
      const activeIds = new Set(
        (data[IMPORTANT_SOURCES_KEY] || [CAPI_CONFIG.TEAMS_NEWS.DEFAULT_SOURCE])
          .filter((s) => s && s.important !== false)
          .map((s) => s.id)
      );
      const unread = (data.capi_inbox || []).filter((n) => !n.read && activeIds.has(n.sourceId));
      if (unread.length) {
        appendMsg(`📣 ${unread.length} mensagem(ns) importante(s) no Teams:`, 'bot');
        unread.slice(0, 3).forEach((n) => {
          appendMsg(`[${n.sourceLabel || 'Importante'}] ${n.author ? n.author + ': ' : ''}${n.text}`, 'bot');
        });
      }
    })();

    return chatDrawerEl;
  }

  /* ------------------------------------------------------------------ */
  /* Abertura / Alternância dos Modais e Ações de Atalho                 */
  /* ------------------------------------------------------------------ */

  function toggleQuickBarModal() {
    const q = buildQuickBar();
    if (bindPanelEl) bindPanelEl.style.display = 'none';
    if (!IS_COPOMPLUS) autoDetectSadeFields();
    if (IS_COPOMPLUS) syncCopomPlusIfPresent();
    const isHidden = !q.style.display || q.style.display === 'none';
    if (isHidden) resetToBottomRight(q);
    q.style.display = isHidden ? 'flex' : 'none';
  }

  function toggleBindPanelModal() {
    const p = buildBindPanel();
    if (quickBarEl) quickBarEl.style.display = 'none';
    if (!IS_COPOMPLUS) autoDetectSadeFields();
    if (IS_COPOMPLUS) syncCopomPlusIfPresent();
    const isHidden = !p.style.display || p.style.display === 'none';
    if (isHidden) resetToBottomRight(p);
    p.style.display = isHidden ? 'block' : 'none';
  }

  async function toggleAssistantPanel() {
    const drawer = buildChatDrawer();
    const drawerVisible = drawer.style.display === 'flex';

    if (drawerVisible) {
      drawer.style.display = 'none';
      return;
    }

    chrome.runtime.sendMessage({ type: 'TOGGLE_SIDEPANEL' }, (res) => {
      void chrome.runtime.lastError;
      if (res?.ok) return;
      drawer.style.display = 'flex';
      if (syncDrawerGeminiStatusFn) syncDrawerGeminiStatusFn();
      setTimeout(() => {
        shadowRoot?.getElementById('capi-chat-input')?.focus();
      }, 30);
    });
  }

  function executeShortcutAction(actionId) {
    if (!IS_TOP) {
      window.top.postMessage({ __capiShortcutAction: actionId }, '*');
      return;
    }

    const now = Date.now();
    if (now - lastShortcutExecAt < 250) return;
    lastShortcutExecAt = now;

    switch (actionId) {
      case 'toggleQuickBar':
        toggleQuickBarModal();
        break;
      case 'toggleBindPanel':
        toggleBindPanelModal();
        break;
      case 'pasteSadeOnly':
        transferToDescricao(false);
        break;
      case 'pasteSadeCp':
        transferToDescricao(true);
        break;
      case 'toggleAssistant':
        toggleAssistantPanel();
        break;
    }
  }

  if (IS_TOP) {
    window.addEventListener('message', (e) => {
      if (e.data && typeof e.data.__capiShortcutAction === 'string') {
        executeShortcutAction(e.data.__capiShortcutAction);
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Construção da Quick Bar e Painel Vincular + Atalhos                 */
  /* ------------------------------------------------------------------ */

  function buildQuickBar() {
    mountShadowHost();
    if (quickBarEl) return quickBarEl;

    quickBarEl = document.createElement('div');
    quickBarEl.id = 'quick-bar';

    const top = document.createElement('div');
    top.id = 'quick-top';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = 'COPOMPLUS → SADE';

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
        cpPreview.innerHTML = `<strong style="color:#4ade80;">#RESULTADO:</strong> ${clean.slice(0, 22)}${clean.length > 22 ? '…' : ''}`;
      } else {
        cpPreview.innerHTML = `<span style="color:#94a3b8;">#RESULTADO: aguardando...</span>`;
      }
    };

    const sepControl = buildSeparatorControl();

    const btnPasteWithCp = makeBtn('', '#16a34a');
    btnPasteWithCp.addEventListener('click', () => transferToDescricao(true));

    const btnPasteOnlySade = makeBtn('', '#2563eb');
    btnPasteOnlySade.addEventListener('click', () => transferToDescricao(false));

    const btnOpenBind = makeBtn('', '#334155');
    btnOpenBind.title = 'Abrir Vincular Campos e Atalhos';
    btnOpenBind.addEventListener('click', () => toggleBindPanelModal());

    syncShortcutBadgesFn = () => {
      if (!Shortcuts) return;
      const scCp = Shortcuts.formatShortcut(shortcutsMap.pasteSadeCp);
      const scSade = Shortcuts.formatShortcut(shortcutsMap.pasteSadeOnly);
      const scBind = Shortcuts.formatShortcut(shortcutsMap.toggleBindPanel);
      btnPasteWithCp.innerHTML = `COLAR SADE + CP <span class="kbd-hint">${scCp}</span>`;
      btnPasteOnlySade.innerHTML = `COLAR SÓ SADE <span class="kbd-hint">${scSade}</span>`;
      btnOpenBind.innerHTML = `VINCULAR / ATALHOS <span class="kbd-hint">${scBind}</span>`;
    };
    syncShortcutBadgesFn();

    quickBarEl.append(top, cpPreview, sepControl, btnPasteWithCp, btnPasteOnlySade, btnOpenBind);
    shadowRoot.appendChild(quickBarEl);
    makeDraggable(quickBarEl, top);
    refreshCopomPlusFn();
    return quickBarEl;
  }

  function buildShortcutsBox() {
    const box = document.createElement('div');
    box.className = 'shortcuts-box';

    const header = document.createElement('div');
    header.className = 'shortcuts-header';

    const title = document.createElement('span');
    title.textContent = 'Atalhos de Teclado (clique na tecla para alterar)';

    const btnResetAll = makeBtn('Restaurar Padrões', '#475569', 'btn-sm');
    btnResetAll.addEventListener('click', async () => {
      if (!Shortcuts) return;
      recordingShortcutId = null;
      shortcutsMap = await Shortcuts.resetAllShortcuts();
      if (renderShortcutsUiFn) renderShortcutsUiFn();
      if (syncShortcutBadgesFn) syncShortcutBadgesFn();
      showToast('Todos os atalhos foram restaurados para o padrão!');
    });

    header.append(title, btnResetAll);

    const list = document.createElement('div');
    list.className = 'shortcuts-list';

    renderShortcutsUiFn = () => {
      if (!Shortcuts) return;
      list.innerHTML = '';

      for (const def of Shortcuts.DEFINITIONS) {
        const currentBinding = shortcutsMap[def.id] || def.defaultBinding;
        const defaultLabel = Shortcuts.formatShortcut(def.defaultBinding);
        const currentLabel = Shortcuts.formatShortcut(currentBinding);
        const isModified = !Shortcuts.isSameBinding(currentBinding, def.defaultBinding);
        const isRec = recordingShortcutId === def.id;

        const row = document.createElement('div');
        row.className = 'sc-row';

        const info = document.createElement('div');
        info.className = 'sc-info';

        const t = document.createElement('div');
        t.className = 'sc-title';
        t.textContent = def.label;

        const d = document.createElement('div');
        d.className = 'sc-desc';
        d.textContent = `${def.description} (Padrão: ${defaultLabel})`;

        info.append(t, d);

        const actions = document.createElement('div');
        actions.className = 'sc-actions';

        const keyBtn = document.createElement('button');
        keyBtn.className = `sc-key-btn${isRec ? ' recording' : ''}`;
        keyBtn.textContent = isRec ? 'Pressione teclas… (ESC)' : currentLabel;
        keyBtn.title = 'Clique para gravar novo atalho';
        keyBtn.addEventListener('click', () => {
          recordingShortcutId = isRec ? null : def.id;
          renderShortcutsUiFn();
        });

        actions.appendChild(keyBtn);

        if (isModified) {
          const resetOne = makeBtn('↺', '#334155', 'btn-sm');
          resetOne.title = `Restaurar padrão (${defaultLabel})`;
          resetOne.addEventListener('click', async () => {
            recordingShortcutId = null;
            shortcutsMap = await Shortcuts.resetSingleShortcut(def.id);
            renderShortcutsUiFn();
            if (syncShortcutBadgesFn) syncShortcutBadgesFn();
            showToast(`Atalho "${def.label}" restaurado para ${defaultLabel}`);
          });
          actions.appendChild(resetOne);
        }

        row.append(info, actions);
        list.appendChild(row);
      }
    };

    renderShortcutsUiFn();
    box.append(header, list);
    return box;
  }

  function buildManualInspectorBox() {
    const box = document.createElement('div');
    box.className = 'debug-box';

    const header = document.createElement('div');
    header.className = 'debug-header';

    const title = document.createElement('span');
    title.textContent = 'Inspetor (Vínculo Manual)';

    const btnCopy = makeBtn('Copiar', '#0284c7', 'btn-sm');
    btnCopy.addEventListener('click', async () => {
      const text = formatManualDebugText(manualDebugInfo);
      try {
        await navigator.clipboard.writeText(text);
        showToast('Diagnóstico copiado!');
      } catch (_) {
        output.select();
        document.execCommand('copy');
        showToast('Diagnóstico copiado!');
      }
    });

    header.append(title, btnCopy);

    const output = document.createElement('textarea');
    output.className = 'debug-output';
    output.readOnly = true;
    output.spellcheck = false;

    renderManualDebugFn = () => {
      output.value = formatManualDebugText(manualDebugInfo);
    };
    renderManualDebugFn();

    box.append(header, output);
    return box;
  }

  function buildBindPanel() {
    mountShadowHost();
    if (bindPanelEl) return bindPanelEl;

    bindPanelEl = document.createElement('div');
    bindPanelEl.id = 'bind-panel';

    const header = document.createElement('div');
    header.id = 'bind-header';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = 'Vincular Campos & Atalhos';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'close-btn';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stopPicker();
      recordingShortcutId = null;
      bindPanelEl.style.display = 'none';
    });
    header.append(titleSpan, closeBtn);

    const body = document.createElement('div');
    body.id = 'bind-body';

    if (IS_COPOMPLUS) {
      autoBindCopomPlusResultado();
      syncCopomPlusIfPresent();
      const toolbar = document.createElement('div');
      toolbar.className = 'top-toolbar';

      const status = document.createElement('span');
      status.style.color = '#94a3b8';
      status.textContent = `Saída: ${copomplusBinding || '#resultado'}`;

      const btnBind = makeBtn('Vincular Saída', '#2563eb');
      btnBind.addEventListener('click', () => {
        startPicker('Saída CopomPlus', (_k, descriptor) => {
          copomplusBinding = descriptor;
          chrome.storage.local.set({ [STORAGE_KEY_COPOMPLUS_BINDING]: descriptor }, () => {
            status.textContent = `Saída: ${descriptor}`;
            showToast('Saída vinculada!');
          });
        });
      });

      const btnSync = makeBtn('Atualizar #resultado', '#16a34a');
      btnSync.addEventListener('click', () => {
        syncCopomPlusIfPresent();
        showToast('Despacho atualizado!');
      });

      toolbar.append(status, btnBind, btnSync);
      body.append(toolbar, buildShortcutsBox());
    } else {
      const toolbar = document.createElement('div');
      toolbar.className = 'top-toolbar';

      const btnDetect = makeBtn('Auto-Detectar', '#0284c7');
      btnDetect.addEventListener('click', () => {
        const count = autoDetectSadeFields();
        showToast(count > 0 ? `${count} campo(s) vinculado(s).` : 'Campos já vinculados.');
      });

      const sepControl = buildSeparatorControl();
      const btnPasteWithCp = makeBtn('COLAR SADE + CP', '#16a34a');
      btnPasteWithCp.addEventListener('click', () => transferToDescricao(true));

      const btnPasteOnlySade = makeBtn('COLAR SÓ SADE', '#2563eb');
      btnPasteOnlySade.addEventListener('click', () => transferToDescricao(false));

      toolbar.append(btnDetect, sepControl, btnPasteWithCp, btnPasteOnlySade);

      const listEl = document.createElement('div');
      listEl.className = 'fields-grid';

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
            startPicker(label, (_k, descriptor, targetEl, targetDoc) => {
              bindings[key] = descriptor;
              manualDebugInfo = extractElementDiagnostics(targetEl, targetDoc, descriptor, key, label);
              chrome.storage.local.set(
                {
                  [STORAGE_KEY_BINDINGS]: bindings,
                  [STORAGE_KEY_MANUAL_DEBUG]: manualDebugInfo
                },
                () => {
                  renderBindingsFn();
                  if (renderManualDebugFn) renderManualDebugFn();
                  showToast(`"${label}" vinculado! Dados no inspetor.`);
                }
              );
            });
          });

          row.append(nameSpan, btn);
          listEl.appendChild(row);
        });
      };

      body.append(toolbar, listEl, buildShortcutsBox(), buildManualInspectorBox());
      renderBindingsFn();
    }

    bindPanelEl.append(header, body);
    shadowRoot.appendChild(bindPanelEl);
    makeDraggable(bindPanelEl, header);
    return bindPanelEl;
  }

  /* ------------------------------------------------------------------ */
  /* Escuta global de atalhos (Documento principal + Iframes do SADE)    */
  /* ------------------------------------------------------------------ */

  async function handleGlobalKeydown(e) {
    if (e.repeat) return;

    if (e.key === 'Escape') {
      if (recordingShortcutId) {
        e.preventDefault();
        e.stopPropagation();
        recordingShortcutId = null;
        if (renderShortcutsUiFn) renderShortcutsUiFn();
        showToast('Gravação de atalho cancelada.');
        return;
      }
      if (activePicker) {
        stopPicker();
        showToast('Seleção cancelada.');
        return;
      }
    }

    if (!Shortcuts) return;

    if (IS_TOP && recordingShortcutId) {
      e.preventDefault();
      e.stopPropagation();
      const captured = Shortcuts.captureEventBinding(e);
      if (!captured) return;
      if (captured.error) {
        showToast(captured.error);
        return;
      }

      const duplicate = Shortcuts.DEFINITIONS.find(
        (d) => d.id !== recordingShortcutId && Shortcuts.isSameBinding(shortcutsMap[d.id], captured.binding)
      );
      if (duplicate) {
        showToast(`Atalho já usado em "${duplicate.label}".`);
        return;
      }

      const targetId = recordingShortcutId;
      recordingShortcutId = null;
      shortcutsMap[targetId] = captured.binding;
      shortcutsMap = await Shortcuts.saveShortcuts(shortcutsMap);
      if (renderShortcutsUiFn) renderShortcutsUiFn();
      if (syncShortcutBadgesFn) syncShortcutBadgesFn();
      showToast(`Novo atalho salvo: ${Shortcuts.formatShortcut(captured.binding)}`);
      return;
    }

    for (const def of Shortcuts.DEFINITIONS) {
      const binding = shortcutsMap[def.id];
      if (Shortcuts.matchesEvent(e, binding)) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        executeShortcutAction(def.id);
        return;
      }
    }
  }

  function attachKeydownToDoc(doc) {
    if (!doc || keyboundDocs.has(doc)) return;
    keyboundDocs.add(doc);
    doc.addEventListener('keydown', handleGlobalKeydown, true);
  }

  attachKeydownToDoc(document);

  /* ------------------------------------------------------------------ */
  /* Observadores de DOM / Iframes                                       */
  /* ------------------------------------------------------------------ */

  function watchFormDoc(doc) {
    if (!doc || observedFormDocs.has(doc)) return;
    observedFormDocs.add(doc);
    attachKeydownToDoc(doc);
    try {
      const formObs = new MutationObserver(() => {
        clearTimeout(formObs._t);
        formObs._t = setTimeout(() => {
          if (!IS_COPOMPLUS) autoDetectSadeFields();
        }, 350);
      });
      formObs.observe(doc.documentElement || doc.body, {
        childList: true,
        subtree: true,
        attributes: false
      });
    } catch (_) {}
  }

  function watchDomAndIframesForAutoBind() {
    if (!IS_TOP) return;

    const attachFrameWatch = (fr) => {
      const doc = getFrameDocSafe(fr);
      if (doc) watchFormDoc(doc);

      if (fr.__c2sLoadBound) return;
      fr.__c2sLoadBound = true;

      const onFrameReady = () => {
        setTimeout(() => {
          const innerDoc = getFrameDocSafe(fr);
          if (innerDoc) watchFormDoc(innerDoc);
          if (IS_COPOMPLUS) {
            autoBindCopomPlusResultado();
            syncCopomPlusIfPresent();
          } else {
            autoDetectSadeFields();
          }
        }, 250);
      };

      fr.addEventListener('load', onFrameReady);
      try {
        fr.contentWindow?.addEventListener('hashchange', onFrameReady);
        fr.contentWindow?.addEventListener('popstate', onFrameReady);
      } catch (_) {}
    };

    document.querySelectorAll('iframe').forEach(attachFrameWatch);

    const obs = new MutationObserver(() => {
      document.querySelectorAll('iframe').forEach(attachFrameWatch);
      clearTimeout(obs._t);
      obs._t = setTimeout(() => {
        if (IS_COPOMPLUS) {
          autoBindCopomPlusResultado();
          syncCopomPlusIfPresent();
        } else {
          autoDetectSadeFields();
        }
      }, 220);
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }

  /* ------------------------------------------------------------------ */
  /* Inicialização e listeners de Storage / Runtime                      */
  /* ------------------------------------------------------------------ */

  chrome.storage.local.get(
    [
      STORAGE_KEY_BINDINGS,
      STORAGE_KEY_MANUAL_DEBUG,
      STORAGE_KEY_COPOMPLUS_BINDING,
      STORAGE_KEY_SEPARATOR,
      'copomplusPayload',
      Shortcuts ? Shortcuts.STORAGE_KEY : 'capi_shortcuts_v1'
    ],
    (res) => {
      bindings = res[STORAGE_KEY_BINDINGS] || {};
      manualDebugInfo = res[STORAGE_KEY_MANUAL_DEBUG] || null;
      copomplusBinding = res[STORAGE_KEY_COPOMPLUS_BINDING] || '#resultado';
      separator = formatSeparator(res[STORAGE_KEY_SEPARATOR] || ' | ');
      copomplusText = res.copomplusPayload?.text || '';
      if (Shortcuts) {
        shortcutsMap = Shortcuts.resolveShortcuts(res[Shortcuts.STORAGE_KEY]);
      }

      if (IS_COPOMPLUS) {
        autoBindCopomPlusResultado();
        syncCopomPlusIfPresent();
      } else {
        autoDetectSadeFields();
      }

      watchDomAndIframesForAutoBind();
      if (renderBindingsFn) renderBindingsFn();
      if (renderManualDebugFn) renderManualDebugFn();
      if (renderShortcutsUiFn) renderShortcutsUiFn();
      if (refreshCopomPlusFn) refreshCopomPlusFn();
      if (syncSeparatorUiFn) syncSeparatorUiFn();
      if (syncShortcutBadgesFn) syncShortcutBadgesFn();
    }
  );

  if (IS_COPOMPLUS) {
    ['input', 'change', 'click'].forEach((evt) => {
      document.addEventListener(evt, () => {
        clearTimeout(window.__c2sCpSyncTimer);
        window.__c2sCpSyncTimer = setTimeout(syncCopomPlusIfPresent, 80);
      });
    });

    const obs = new MutationObserver(() => {
      clearTimeout(obs._t);
      obs._t = setTimeout(syncCopomPlusIfPresent, 80);
    });
    obs.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true
    });
    setInterval(syncCopomPlusIfPresent, 600);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.copomplusPayload) {
      copomplusText = changes.copomplusPayload.newValue?.text || '';
      if (refreshCopomPlusFn) refreshCopomPlusFn();
    }
    if (changes[STORAGE_KEY_BINDINGS]) {
      bindings = changes[STORAGE_KEY_BINDINGS].newValue || {};
      if (renderBindingsFn) renderBindingsFn();
    }
    if (changes[STORAGE_KEY_MANUAL_DEBUG]) {
      manualDebugInfo = changes[STORAGE_KEY_MANUAL_DEBUG].newValue || null;
      if (renderManualDebugFn) renderManualDebugFn();
    }
    if (changes[STORAGE_KEY_COPOMPLUS_BINDING]) {
      copomplusBinding = changes[STORAGE_KEY_COPOMPLUS_BINDING].newValue || '#resultado';
    }
    if (changes[STORAGE_KEY_SEPARATOR]) {
      separator = formatSeparator(changes[STORAGE_KEY_SEPARATOR].newValue || ' | ');
      if (syncSeparatorUiFn) syncSeparatorUiFn();
    }
    if (Shortcuts && changes[Shortcuts.STORAGE_KEY]) {
      shortcutsMap = Shortcuts.resolveShortcuts(changes[Shortcuts.STORAGE_KEY].newValue);
      if (renderShortcutsUiFn) renderShortcutsUiFn();
      if (syncShortcutBadgesFn) syncShortcutBadgesFn();
    }
    if (Gemini && changes[Gemini.GEMINI_SETTINGS_KEY] && syncDrawerGeminiStatusFn) {
      syncDrawerGeminiStatusFn();
    }
  });

  if (IS_TOP) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'PING_READY') {
        sendResponse({ ready: true });
        return;
      }

      if (msg?.type === 'AUTO_BIND_NOW') {
        if (IS_COPOMPLUS) {
          autoBindCopomPlusResultado();
          syncCopomPlusIfPresent();
        } else {
          autoDetectSadeFields();
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg?.type === 'OPEN_QUICK_ACTION') {
        toggleQuickBarModal();
        sendResponse({ ok: true });
      }

      if (msg?.type === 'OPEN_BIND_PANEL') {
        toggleBindPanelModal();
        sendResponse({ ok: true });
      }
    });
  }
})();