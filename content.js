(() => {
  const IS_TOP = window === window.top;

  // Define isto JÁ, antes de qualquer outra coisa: toggleAssistantPanel() é "hoisted" (é uma
  // function declaration), então já existe mesmo que o resto do arquivo ainda não tenha rodado.
  // Assim, a bolinha flutuante (floating.js) SEMPRE consegue abrir o chat, em QUALQUER site,
  // mesmo que a detecção de campos do SADE dê erro logo abaixo nesta mesma página.
  if (IS_TOP) globalThis.capiToggle = () => { try { toggleAssistantPanel(); } catch (e) { console.error('[Capi] Erro ao abrir o chat:', e); } };

  try {
  // Páginas do hub CopHub (hosts em CAPI_CONFIG.HUB_HOSTS): /copycom = gerador de textos, /sana = naturezas/QA/alinhamentos.
  const HUB_HOSTS = (window.CAPI_CONFIG && window.CAPI_CONFIG.HUB_HOSTS) || ['cophub.vercel.app', 'localhost', '127.0.0.1'];
  const IS_HUB = HUB_HOSTS.includes(location.hostname);
  const IS_COPYCOM = IS_HUB && /^\/copycom(\/|$)/.test(location.pathname);
  const IS_SANA = IS_HUB && /^\/sana(\/|$)/.test(location.pathname);

  // Sistemas de registro de ocorrência onde o Capi cola: SADE e SISCOP (funcionam quase igual).
  const SISTEMAS = { sade: 'SADE', siscop: 'SISCOP' };
  // Reconhece pelo endereço/título; o que o usuário escolher (ou o Capi aprender) em capi_sistemas manda mais.
  function sistemaPorUrl(url = location.href, titulo = document.title) {
    let alvo = String(titulo || '');
    try { const u = new URL(url); alvo += ` ${u.hostname} ${u.pathname}`; } catch (_) { alvo += ` ${url}`; }
    alvo = alvo.toLowerCase();
    if (/siscop/.test(alvo)) return 'siscop';
    if (/\bsade\b|harpya|syspm/.test(alvo)) return 'sade';
    return null;
  }

  // Ponte com as páginas do hub: window.postMessage({source:'capi', id, type, ...}) -> {source:<'copycom'|'SANA'>, id, ok, data|error}.
  // (A página só aceita mensagens da própria janela, ou seja, deste content script.) O background pede as operações
  // por aqui (mensagem HUB_CALL) e monta as respostas.
  function pageCall(source, type, payload = {}, timeout = 6000) {
    return new Promise((resolve) => {
      const id = `capi-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const cleanup = () => { clearTimeout(timer); window.removeEventListener('message', onMsg); };
      const onMsg = (e) => {
        const m = e.data;
        if (e.source !== window || !m || m.source !== source || m.id !== id) return;
        cleanup();
        resolve(m.ok ? { ok: true, data: m.data } : { ok: false, error: m.error || 'Falhou.' });
      };
      const timer = setTimeout(() => { cleanup(); resolve({ ok: false, semResposta: true, error: 'A página não respondeu (ela terminou de carregar?).' }); }, timeout);
      window.addEventListener('message', onMsg);
      window.postMessage({ source: 'capi', id, type, ...payload }, location.origin);
    });
  }

  const STORAGE_KEY_BINDINGS = 'capi_bindings_v6';       // { sade: {...campos}, siscop: {...campos} }
  const LEGACY_KEY_BINDINGS = 'sade_bindings_v5';        // formato antigo (um conjunto só) — migrado para o 'sade'
  const SISTEMAS_KEY = 'capi_sistemas';                  // { [hostname]: 'sade' | 'siscop' }
  const SISTEMA_ATIVO_KEY = 'capi_sistema_ativo';
  const QUICKBAR_UI_KEY = 'capi_quickbar_ui';           // { x, y, scale } dos botões de colar
  const STORAGE_KEY_MANUAL_DEBUG = 'sade_manual_debug_v1';
  const STORAGE_KEY_COPYCOM_BINDING = 'copycom_output_selector_v1';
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

  let currentTheme = 'light';   // 'light' | 'dark' — igual ao tema do hub (chave capi_theme, sincronizada pelas páginas do hub)
  let bindingsAll = {};     // bindings de todos os sistemas
  let bindings = {};        // bindings do sistema desta página
  let meuSistema = null;    // 'sade' | 'siscop' | null (esta página não é um sistema conhecido)
  let sistemasAprendidos = {};
  let sistemaAtivoGlobal = null;
  let quickUi = { x: null, y: null, scale: 1 };
  let resolverStorage;
  const storagePronto = new Promise((r) => { resolverStorage = r; });
  let manualDebugInfo = null;
  let copycomBinding = '#saida';
  let separator = ' | ';
  let copycomText = '';
  let shortcutsMap = Shortcuts ? Shortcuts.getDefaultMap() : {};
  let recordingShortcutId = null;

  let renderBindingsFn = null;
  let renderManualDebugFn = null;
  let renderShortcutsUiFn = null;
  let refreshCopycomFn = null;
  let syncSeparatorUiFn = null;
  let syncShortcutBadgesFn = null;
  let syncDrawerGeminiStatusFn = null;

  let boundDocsForPicker = [];
  const observedFormDocs = new WeakSet();
  const keyboundDocs = new WeakSet();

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

  function autoBindCopycomSaida() {
    if (!IS_COPYCOM) return false;
    const resultadoEl = document.querySelector('#saida, [data-capi="texto-gerado"]');
    if (!resultadoEl) return false;

    const desc = getElementDescriptor(resultadoEl, document, []);
    if (desc && copycomBinding !== desc) {
      copycomBinding = desc;
      chrome.storage.local.set({ [STORAGE_KEY_COPYCOM_BINDING]: desc });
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

  // Grava SÓ o conjunto do sistema desta página, sem apagar o do outro (lê antes de escrever).
  function persistBindings(cb) {
    const slot = meuSistema || 'sade';
    const snapshot = { ...bindings };   // foto do que se quer gravar AGORA (um onChanged no meio não pode apagá-la)
    chrome.storage.local.get(STORAGE_KEY_BINDINGS, (r) => {
      bindingsAll = { ...(r[STORAGE_KEY_BINDINGS] || {}), [slot]: snapshot };
      chrome.storage.local.set({ [STORAGE_KEY_BINDINGS]: bindingsAll }, cb);
    });
  }

  // force=true: pedido explícito do usuário (painel). Sem isso, só roda em páginas já reconhecidas como SADE/SISCOP —
  // antes rodava em TODO site e podia vincular (e gravar) campos de qualquer formulário "nome/telefone" por aí.
  function autoDetectSadeFields(force = false) {
    if (!meuSistema && !force) return 0;
    let mapped = 0;

    for (const key of Object.keys(bindings)) {
      if (bindings[key] && !queryElementByDescriptor(bindings[key])) {
        delete bindings[key];
      }
    }

    if (SADE_FIELDS.every((f) => bindings[f.key])) return 0;   // tudo vinculado: nada a escanear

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
      persistBindings(() => { if (renderBindingsFn) renderBindingsFn(); });
      // só "aprende" o site quando parece mesmo um formulário de ocorrência (descrição + vários campos)
      if (bindings.descricao && Object.keys(bindings).length >= 3) aprenderComoSiteSade();
    } else if (renderBindingsFn) {
      renderBindingsFn();
    }
    return mapped;
  }

  // Vigiar o DOM inteiro (iframes + MutationObserver) é caro: só liga em páginas reconhecidas como SADE/SISCOP
  // (pelo endereço, pelo que o Capi aprendeu ou pelo que o usuário escolheu no painel de vínculos).
  let capiVigiaLigada = false;
  function ligarVigiaSeSistema() {
    if (!meuSistema || !IS_TOP || IS_COPYCOM || capiVigiaLigada) return;
    capiVigiaLigada = true;
    watchDomAndIframesForAutoBind();
  }

  function gravarSistemaDoHost(sistema) {
    chrome.storage.local.get(SISTEMAS_KEY, (r) => {
      const mapa = { ...(r[SISTEMAS_KEY] || {}) };
      if (sistema) mapa[location.hostname] = sistema; else delete mapa[location.hostname];
      sistemasAprendidos = mapa;
      chrome.storage.local.set({ [SISTEMAS_KEY]: mapa });
    });
  }

  function aprenderComoSiteSade() {
    if (!meuSistema) meuSistema = sistemaPorUrl() || 'sade';
    if (sistemasAprendidos[location.hostname] !== meuSistema) gravarSistemaDoHost(meuSistema);
    ligarVigiaSeSistema();
    anunciarSistema();
  }

  // Avisa o background "esta aba é o SADE/SISCOP" (ele escolhe a aba certa quando os botões são usados em outra aba).
  function anunciarSistema() {
    if (!IS_TOP || !meuSistema) return;
    try { chrome.runtime.sendMessage({ type: 'SISTEMA_HERE', sistema: meuSistema }).catch?.(() => {}); } catch (_) {}
  }

  // Troca o sistema desta página (painel de vínculos): '' = automático (pelo endereço).
  function definirSistemaManual(valor) {
    gravarSistemaDoHost(valor || null);
    meuSistema = valor || sistemaPorUrl() || null;
    bindings = { ...(bindingsAll[meuSistema || 'sade'] || {}) };
    if (meuSistema) { anunciarSistema(); ligarVigiaSeSistema(); autoDetectSadeFields(true); }
    if (renderBindingsFn) renderBindingsFn();
    if (syncShortcutBadgesFn) syncShortcutBadgesFn();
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

  // onEnd(rect): chamado ao soltar depois de ter movido (usado para lembrar a posição dos botões de colar).
  function makeDraggable(el, handleEl, onEnd) {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;
    let w = 0;
    let h = 0;

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button, .close-btn')) return;
      const rect = el.getBoundingClientRect();   // já considera a escala (transform) do elemento
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      w = rect.width;
      h = rect.height;
      el.style.left = `${origLeft}px`;
      el.style.top = `${origTop}px`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      handleEl.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });

    handleEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      moved = true;
      const maxLeft = Math.max(0, window.innerWidth - w);
      const maxTop = Math.max(0, window.innerHeight - h);
      el.style.left = `${Math.min(Math.max(0, origLeft + e.clientX - startX), maxLeft)}px`;
      el.style.top = `${Math.min(Math.max(0, origTop + e.clientY - startY), maxTop)}px`;
    });

    const endDrag = () => {
      if (dragging && moved && onEnd) onEnd(el.getBoundingClientRect());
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
    hostEl.setAttribute('data-theme', currentTheme);
    const style = document.createElement('style');
    style.textContent = `
      /* Tema do CopHub (mesmos tokens do hub: claro por padrão, escuro quando o hub está no modo noturno) */
      :host {
        --bg-card:#ffffff; --bg-sub:#f1f5f9; --bg-field:#ffffff; --bg-deep:#f8fafc;
        --txt:#0f172a; --txt2:#334155; --mut:#64748b; --line:#cbd5e1; --line-soft:rgba(15,23,42,0.14);
        --pri:#3d5a80; --btn:#3d5a80; --btn-sec:#64748b; --pri-text:#3d5a80; --ok-text:#15803d;
        --shadow:0 10px 24px rgba(15,23,42,0.22);
      }
      :host([data-theme="dark"]) {
        --bg-card:#121a2f; --bg-sub:#0f1626; --bg-field:#1e293b; --bg-deep:#090e17;
        --txt:#f8fafc; --txt2:#cbd5e1; --mut:#94a3b8; --line:#334155; --line-soft:rgba(148,163,184,0.2);
        --pri:#7c9cc4; --btn:#4a6d99; --btn-sec:#334155; --pri-text:#93b4dc; --ok-text:#4ade80;
        --shadow:0 10px 24px rgba(2,6,23,0.65);
      }
      * { box-sizing: border-box; font-family: 'Inter', system-ui, -apple-system, sans-serif; }
      /* Sem fundo, sem título, sem bordas — só os botões flutuam sobre a página; cada botão já
         tem sua própria cor sólida (abaixo), então continuam bem visíveis e clicáveis. */
      #quick-bar {
        position: fixed; bottom: 10px; right: 10px;
        width: 215px; max-width: calc(100vw - 20px);
        /* tamanho ajustável pelo usuário: --qs vem do capi_quickbar_ui; a origem no canto superior esquerdo
           mantém left/top iguais à posição que o usuário vê na tela */
        transform: scale(var(--qs, 1)); transform-origin: top left;
        background: transparent; color: var(--txt); font-size: 10.5px;
        z-index: 2147483647; padding: 4px; display: none; flex-direction: column;
        align-items: stretch; gap: 5px; pointer-events: auto; cursor: grab; touch-action: none;
      }
      #quick-bar:active { cursor: grabbing; }
      #quick-bar.horizontal { width: auto; cursor: grab; }
      #quick-bar .qb-grip {
        display: flex; align-items: center; justify-content: space-between; gap: 4px;
        align-self: flex-start; padding: 1px 4px; border-radius: 999px;
        background: var(--bg-card); border: 1px solid var(--line-soft); color: var(--mut);
        font-size: 10px; line-height: 1.2; opacity: .5; transition: opacity .15s; user-select: none;
      }
      #quick-bar:hover .qb-grip, #quick-bar:focus-within .qb-grip { opacity: 1; }
      #quick-bar .qb-mini {
        background: transparent; color: var(--txt2); padding: 0 5px; font-size: 12px; line-height: 1.2;
        border-radius: 4px; box-shadow: none;
      }
      #quick-bar .qb-mini:hover { background: var(--bg-sub); }
      #quick-bar .quick-botoes { display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
      #quick-bar .quick-botoes button { pointer-events: auto; box-shadow: 0 2px 10px #0004; }
      #quick-bar.horizontal .quick-botoes { flex-direction: row; flex-wrap: wrap; }
      #quick-bar.horizontal .quick-botoes button { width: auto; flex: 1 1 auto; }
      #quick-bar .quick-botoes button {
        width: 100%; text-align: left; padding: 6px 8px; font-size: 9.5px; border-radius: 6px;
      }
      #quick-bar .kbd-hint {
        float: right; margin-left: 4px;
      }
      #bind-body .src-preview-box { display: flex; flex-direction: column; gap: 4px; }
      #bind-body .cp-preview {
        padding: 4px 7px; font-size: 10.5px; background: var(--bg-sub); border-radius: 6px;
      }
      #bind-panel {
        position: fixed; bottom: 10px; right: 10px;
        width: min(760px, calc(100vw - 20px));
        max-height: calc(100vh - 24px);
        background: var(--bg-card); color: var(--txt); border-radius: 9px;
        box-shadow: var(--shadow); font-size: 11px;
        z-index: 2147483647; border: 1px solid var(--line-soft);
        overflow: hidden; display: none; pointer-events: auto;
      }
      #bind-header {
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
        padding: 6px 10px; background: var(--bg-sub); font-weight: 700;
        border-bottom: 1px solid var(--line-soft);
        cursor: grab; user-select: none; touch-action: none;
      }
      #bind-header:active { cursor: grabbing; }
      #bind-body {
        padding: 7px 8px; display: flex; flex-direction: column; gap: 6px;
        overflow-y: auto; max-height: calc(100vh - 60px);
      }

      /* Drawer Flutuante do Chat Capivara (Alt + Shift + Q) */
      #capi-api-drawer {
        position: fixed; top: 12px; right: 12px;
        width: min(390px, calc(100vw - 24px));
        height: min(600px, calc(100vh - 24px));
        background: var(--bg-card); color: var(--txt); border-radius: 12px;
        box-shadow: var(--shadow);
        border: 1px solid var(--line-soft);
        display: none; flex-direction: column; overflow: hidden;
        z-index: 2147483647; pointer-events: auto; font-size: 12.5px;
      }
      #capi-api-header {
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
        padding: 9px 12px; background: var(--bg-sub);
        border-bottom: 1px solid var(--line-soft);
        cursor: grab; user-select: none; touch-action: none;
      }
      #capi-api-header:active { cursor: grabbing; }
      .capi-title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .capi-status-pill {
        font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px;
        background: var(--bg-field); color: var(--pri-text); border: 1px solid var(--line);
      }
      .capi-status-pill.ok { background: #064e3b; color: #a7f3d0; border-color: #059669; }
      #capi-gemini-cfg {
        display: none; flex-direction: column; gap: 6px;
        padding: 9px 12px; background: var(--bg-sub);
        border-bottom: 1px solid var(--line-soft);
      }
      #capi-gemini-cfg input, #capi-gemini-cfg select {
        width: 100%; background: var(--bg-field); color: var(--txt);
        border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; font-size: 11.5px;
      }
      #capi-api-log {
        flex: 1; overflow-y: auto; padding: 10px 12px;
        display: flex; flex-direction: column; gap: 8px;
      }
      .capi-msg {
        max-width: 88%; padding: 8px 10px; border-radius: 10px;
        white-space: pre-wrap; word-break: break-word; line-height: 1.4; font-size: 12.5px;
      }
      .capi-msg.me { align-self: flex-end; background: var(--btn); color: #fff; }
      .capi-msg.bot { align-self: flex-start; background: var(--bg-field); border: 1px solid var(--line); color: var(--txt); }
      .capi-act {
        align-self: flex-start; display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
        background: var(--bg-sub); border: 1px dashed var(--line); padding: 7px 9px; border-radius: 9px;
      }
      .capi-act code { color: var(--pri-text); font-size: 11px; }
      #capi-api-quick {
        display: none; flex-wrap: wrap; gap: 5px; padding: 6px 10px;
        border-top: 1px solid var(--line-soft);
      }
      #capi-api-quick.open { display: flex; }
      #capi-api-quick button {
        background: var(--bg-field); border: 1px solid var(--line); color: var(--txt); font-size: 10.5px; padding: 4px 7px;
      }
      #capi-api-form {
        display: flex; gap: 6px; padding: 9px 10px; background: var(--bg-sub);
        border-top: 1px solid var(--line-soft);
      }
      #capi-api-input {
        flex: 1; background: var(--bg-field); color: var(--txt); border: 1px solid var(--line);
        border-radius: 8px; padding: 7px 10px; font-size: 12.5px; outline: none;
      }
      #capi-api-input:focus { border-color: var(--pri); }

      .top-toolbar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      }
      .fields-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(165px, 1fr));
        gap: 4px 8px;
        border-top: 1px solid var(--line-soft);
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
        background: var(--bg-sub); color: var(--txt); border: 1px solid var(--line);
        border-radius: 5px; padding: 3px 6px; font-size: 10px; outline: none;
      }
      select:focus, input.sep-input:focus { border-color: var(--pri); }
      .sep-box {
        display: flex; flex-direction: row; align-items: center; gap: 5px;
        background: var(--bg-sub); padding: 4px 7px; border-radius: 6px;
        border: 1px solid var(--line-soft);
      }
      .row {
        display: flex; justify-content: space-between; align-items: center; gap: 4px;
        background: var(--bg-sub); padding: 3px 6px; border-radius: 5px;
        border: 1px solid var(--line-soft);
      }
      .field-label {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px;
      }
      .btn-sm { padding: 2px 6px; font-size: 9.5px; flex-shrink: 0; border-radius: 4px; }
      .close-btn {
        background: transparent; color: var(--mut); padding: 0 4px; font-size: 15px; line-height: 1;
      }
      .close-btn:hover { color: var(--txt); }
      .cp-preview {
        background: var(--bg-sub); padding: 4px 8px; border-radius: 6px;
        border: 1px solid var(--line-soft);
        font-size: 10px; color: var(--txt2); white-space: nowrap;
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
        background: var(--bg-sub); padding: 6px 8px; border-radius: 6px;
        border: 1px solid var(--line-soft);
      }
      .shortcuts-header {
        display: flex; justify-content: space-between; align-items: center; gap: 6px;
        font-size: 10px; font-weight: 700; color: var(--txt);
      }
      .shortcuts-list {
        display: flex; flex-direction: column; gap: 4px;
      }
      .sc-row {
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
        background: var(--bg-sub); padding: 4px 7px; border-radius: 5px;
        border: 1px solid var(--line-soft);
      }
      .sc-info {
        display: flex; flex-direction: column; gap: 1px; min-width: 0;
      }
      .sc-title { font-size: 10px; font-weight: 700; color: var(--txt); }
      .sc-desc { font-size: 9.5px; color: var(--mut); line-height: 1.25; }
      .sc-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .sc-key-btn {
        background: var(--bg-field); border: 1px solid var(--pri); color: var(--pri-text);
        font-family: ui-monospace, monospace; font-size: 9.5px; padding: 3px 7px;
      }
      .sc-key-btn.recording {
        background: #7c2d12; border-color: #fb923c; color: #ffedd5;
      }
      .debug-box {
        display: flex; flex-direction: column; gap: 4px;
        background: var(--bg-sub); padding: 5px 7px; border-radius: 6px;
        border: 1px solid rgba(56, 189, 248, 0.3);
      }
      .debug-header {
        display: flex; justify-content: space-between; align-items: center; gap: 6px;
        font-size: 10px; font-weight: 700; color: var(--pri);
      }
      .debug-output {
        width: 100%; height: 56px; min-height: 46px; max-height: 100px; resize: vertical;
        background: var(--bg-deep); color: var(--txt); border: 1px solid var(--bg-field);
        border-radius: 5px; padding: 4px 6px; font-size: 9.5px; line-height: 1.3;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        outline: none; user-select: text;
      }
      #toast {
        position: fixed; bottom: 14px; left: 50%; transform: translateX(-50%);
        background: var(--bg-card); color: var(--txt); padding: 7px 14px; border-radius: 8px;
        border: 1px solid var(--line-soft); font-size: 11px; font-weight: 600;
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

  function showToast(msg, ms = 2400) {
    mountShadowHost();
    const toast = shadowRoot?.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.style.display = 'block';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      toast.style.display = 'none';
    }, ms);
  }

  function makeBtn(label, bg = 'var(--btn)', extraClass = '') {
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
    lbl.style.color = 'var(--mut)';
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
  /* Sincronização Copycom e Colagem no SADE                            */
  /* ------------------------------------------------------------------ */

  function readCopycomOutputElement() {
    const boundDesc = copycomBinding || '#saida';
    const el =
      queryElementByDescriptor(boundDesc) ||
      document.querySelector('#saida, [data-capi="texto-gerado"], #resultado, textarea, [contenteditable="true"]');
    return el ? readElementValue(el) : '';
  }

  function saveCopycomTextIfChanged(rawText) {
    const clean = stripLineBreaks(rawText);
    if (!clean || clean === copycomText) return;
    copycomText = clean;
    chrome.runtime.sendMessage({ type: 'SAVE_COPYCOM_TEXT', text: clean }, () => {
      if (refreshCopycomFn) refreshCopycomFn();
    });
  }

  function syncCopycomIfPresent() {
    if (!IS_COPYCOM) return;
    autoBindCopycomSaida();
    const text = readCopycomOutputElement();
    if (text) saveCopycomTextIfChanged(text);
  }

  function getLatestCopycomText() {
    return new Promise((resolve) => {
      chrome.storage.local.get('copycomPayload', (res) => {
        const stored = stripLineBreaks(res.copycomPayload?.text || '');
        if (stored) {
          copycomText = stored;
          resolve(stored);
          return;
        }
        resolve(stripLineBreaks(copycomText || ''));
      });
    });
  }

  // Remove do texto a cidade que já vem do campo MUNICÍPIO/CIDADE (ex.: "RUA X, 123, CURITIBA - PR" -> "RUA X, 123").
  // Só tira a cidade quando ela é um trecho separado (vírgula, ; / -), ou o último termo logo depois de um número.
  // "AVENIDA CURITIBA" (nome de rua) não é mexido.
  function cityPattern(city) {
    const base = String(city || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const cls = { a: 'aáàâãä', e: 'eéèêë', i: 'iíìîï', o: 'oóòôõö', u: 'uúùûü', c: 'cç' };
    return base.split(/\s+/).filter(Boolean).map((w) =>
      [...w].map((ch) => { const k = ch.toLowerCase(); return cls[k] ? `[${cls[k]}]` : escapeRegExp(ch); }).join('')
    ).join('\\s+');
  }

  function removeCityFromText(text, city) {
    let t = stripLineBreaks(text);
    const name = stripLineBreaks(city).replace(/\s*[,\/-]\s*(?:PR|PARAN[AÁ])\s*$/i, '').trim();
    if (!t || !name) return t;
    const c = cityPattern(name);
    const uf = '(?:\\s*[,\\/-]\\s*(?:PR|PARAN[AÁ]))?';
    const L = '(?<![\\p{L}\\d])', R = '(?![\\p{L}\\d])';
    const rxs = [
      // "..., CURITIBA", "... - CURITIBA - PR", "...; CURITIBA" (com separador antes e separador/fim depois)
      new RegExp(`\\s*[,;\\/-]\\s*${L}${c}${R}${uf}(?=\\s*(?:[,;\\/-]|$))`, 'giu'),
      // "CURITIBA, RUA X" (cidade no começo)
      new RegExp(`^\\s*${L}${c}${R}${uf}\\s*[,;\\/-]\\s*`, 'iu'),
      // "RUA X 123 CURITIBA" (cidade colada ao número, no fim)
      new RegExp(`(?<=\\d)\\s+${L}${c}${R}${uf}\\s*$`, 'iu')
    ];
    for (const rx of rxs) t = t.replace(rx, '');
    // se o campo era SÓ a cidade, não sobra nada (ela já foi colada pelo campo MUNICÍPIO)
    if (new RegExp(`^${c}${uf}$`, 'iu').test(t.trim())) t = '';
    return cleanRedundantRegion(t, true);
  }

  // Remove um valor que já vai aparecer como campo separado (nome, número, bairro etc.) de
  // DENTRO de outro texto livre (o endereço) quando ele estiver repetido lá também — é o mesmo
  // problema que já existia com a cidade, só que também acontecia com número e bairro: o campo
  // "Endereço" do SADE às vezes já vem com tudo junto ("RUA X, 414, BAIRRO Y"), e colar os campos
  // separados por cima disso duplicava cada pedaço.
  function removerValorRepetido(texto, valor) {
    let t = stripLineBreaks(texto);
    const v = stripLineBreaks(valor).trim();
    if (!t || !v) return t;
    const esc = escapeRegExp(v);
    const L = '(?<![\\p{L}\\d])', R = '(?![\\p{L}\\d])';
    const rxs = [
      new RegExp(`\\s*[,;\\/-]\\s*${L}${esc}${R}(?=\\s*(?:[,;\\/-]|$))`, 'giu'),
      new RegExp(`^\\s*${L}${esc}${R}\\s*[,;\\/-]\\s*`, 'iu'),
      new RegExp(`(?<=[\\d,])\\s+${L}${esc}${R}\\s*$`, 'iu')
    ];
    for (const rx of rxs) t = t.replace(rx, '');
    if (new RegExp(`^${esc}$`, 'iu').test(t.trim())) t = '';
    return cleanRedundantRegion(t, true);
  }

  function buildFormattedParts(fonte = 'copycom', latestExtraText = '') {
    const getVal = (k, isLocation = false) => {
      if (!bindings[k]) return '';
      const el = queryElementByDescriptor(bindings[k]);
      if (!el) return '';
      return applyCase(cleanRedundantRegion(readElementValue(el), isLocation));
    };

    const cidade = getVal('municipio', true);
    const numero = getVal('numero');
    const bairro = getVal('bairro', true);

    let enderecoLimpo = removeCityFromText(getVal('endereco', true), cidade);
    if (numero) enderecoLimpo = removerValorRepetido(enderecoLimpo, numero);
    if (bairro) enderecoLimpo = removerValorRepetido(enderecoLimpo, bairro);

    const parts = [
      getVal('nome'),
      getVal('contato'),
      cidade,
      enderecoLimpo,
      numero,
      bairro,
      removerValorRepetido(removeCityFromText(getVal('complemento', true), cidade), numero)
    ].filter(Boolean);

    if (fonte !== 'sade') {
      const extra = applyCase(cleanRedundantRegion(latestExtraText, false));
      if (extra) parts.push(extra);
    }

    return parts;
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function prependWithoutDuplicateBlock(existingRaw, sadeParts, sep) {
    const sadeBlock = sadeParts.join(sep).trim();
    const cleanedExisting = applyCase(existingRaw || '');
    if (!sadeBlock) return cleanedExisting;
    if (!cleanedExisting) return sadeBlock;

    const sepTrim = escapeRegExp(sep.trim());
    const alreadyAtStartRx = new RegExp(`^${escapeRegExp(sadeBlock)}(?:\\s*${sepTrim}\\s*|$)`, 'i');
    if (alreadyAtStartRx.test(cleanedExisting)) {
      return cleanedExisting;
    }

    return applyCase(`${sadeBlock}${sep}${cleanedExisting}`);
  }

  const nomeSistema = (k) => SISTEMAS[k || meuSistema || sistemaAtivoGlobal] || 'SADE';

  // fonte: 'sade' (só os dados do sistema, antes do texto que já está na descrição) | 'copycom' (dados + texto do
  // Copycom — o passado em textoExtra ou, se vazio, o último gerado) | 'capi' (dados + texto) | 'capi-so' (só a descrição).
  // Em uma aba que NÃO é o SADE/SISCOP, o Capi leva o usuário até a aba do sistema que ele está usando e cola lá.
  async function transferToDescricao(fonte = 'copycom', remoto = false, textoExtra = '') {
    await storagePronto;   // quando chamado de fora logo após injetar, espera ler os vínculos salvos
    let descEl = null;
    if (meuSistema) {
      autoDetectSadeFields();
      descEl = bindings.descricao ? queryElementByDescriptor(bindings.descricao) : null;
    }
    if (!descEl) {
      if (remoto) {
        const msg = `Não achei o campo de descrição do ${nomeSistema()}. Abra o painel de vínculos e vincule os campos.`;
        showToast(msg);
        return { ok: false, error: msg };
      }
      const ir = await chrome.runtime.sendMessage({ type: 'FOCUS_SISTEMA', fonte, texto: textoExtra }).catch(() => null);
      if (!ir?.ok) showToast(ir?.error || 'Não achei o SADE nem o SISCOP. Abra a aba do sistema e tente de novo.');
      return ir || { ok: false };
    }
    anunciarSistema();
    const nome = nomeSistema();

    // "Só a descrição": substitui o campo pelo texto da Capi, sem juntar nome/endereço/etc.
    if (fonte === 'capi-so') {
      clearElementValue(descEl);
      writeElementValue(descEl, applyCase(stripLineBreaks(String(textoExtra || ''))));
      showToast('Colada só a descrição da Capi!');
      return { ok: true, sistema: meuSistema };
    }

    const latestExtra = fonte === 'copycom'
      ? (textoExtra ? stripLineBreaks(String(textoExtra)) : await getLatestCopycomText())
      : fonte === 'capi' ? stripLineBreaks(String(textoExtra || ''))
      : '';
    const newParts = buildFormattedParts(fonte, latestExtra);
    if (!newParts.length) {
      showToast('Nenhum dado para colar.');
      return { ok: false, error: 'Nenhum dado para colar (os campos do sistema estão vazios?).' };
    }

    const sep = formatSeparator(separator);
    const savedExistingText = readElementValue(descEl);
    const incluiExtra = fonte !== 'sade';

    const finalOutput = incluiExtra
      ? applyCase(newParts.join(sep).trim())
      : prependWithoutDuplicateBlock(savedExistingText, newParts, sep);

    clearElementValue(descEl);
    writeElementValue(descEl, finalOutput);

    const legendas = {
      sade: `Colados os dados do ${nome} antes do texto!`,
      copycom: `Colado ${nome} + Copycom!`,
      capi: `Colado ${nome} + texto da Capi!`
    };
    showToast(legendas[fonte] || 'Colado!');
    return { ok: true, sistema: meuSistema };
  }

  /* ------------------------------------------------------------------ */
  /* Telefone do PABX -> campo CONTATO do SADE (Alt + C)                 */
  /* ------------------------------------------------------------------ */

  function focoAtual() {
    let el = document.activeElement;
    for (let doc; el?.tagName === 'IFRAME' && (doc = getFrameDocSafe(el)) && doc.activeElement;) el = doc.activeElement;
    return el;
  }

  // Não usa writeElementValue: ela põe o foco no campo e tiraria o cursor de onde o operador está digitando.
  function definirValorSemFoco(el, valor) {
    const win = el.ownerDocument.defaultView;
    const proto = el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
    for (const tipo of ['input', 'change']) el.dispatchEvent(new Event(tipo, { bubbles: true }));
    if (el.ownerDocument.activeElement !== el) el.dispatchEvent(new Event('blur')); // há telas que só gravam ao sair do campo
  }

  // Plano B para máscaras que ignoram o valor pronto: insere como digitação.
  function digitarNoCampo(el, valor) {
    el.focus();
    el.select();
    el.ownerDocument.execCommand('insertText', false, valor);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // O SADE só aplica a máscara quando alguém interage com o campo: entra, aperta Enter e sai, como o operador faria.
  async function aplicarMascara(el) {
    const win = el.ownerDocument.defaultView;
    const crua = el.value;
    const esperar = () => new Promise((r) => setTimeout(r, 150));
    const foco = (tipo, borbulha) => el.dispatchEvent(new win.FocusEvent(tipo, { bubbles: borbulha }));
    const tecla = (tipo) => el.dispatchEvent(new win.KeyboardEvent(tipo, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    const sair = () => { el.blur(); foco('blur', false); foco('focusout', true); };
    const entrar = () => { el.focus({ preventScroll: true }); foco('focus', false); foco('focusin', true); };

    entrar(); sair();
    await esperar();
    if (el.value !== crua) return;
    entrar(); // máscara que só age com tecla
    for (const tipo of ['keydown', 'keypress', 'keyup']) tecla(tipo);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    sair();
    await esperar();
  }

  async function preencherContato(numero) {
    await storagePronto;
    const telefone = capiFormatarTelefone(numero);
    const falha = (motivo) => ({ ok: false, error: `${motivo} Número: ${telefone}` });
    if (meuSistema !== 'sade') return falha('Esta aba não está reconhecida como SADE.');
    autoDetectSadeFields();
    let el = queryElementByDescriptor(bindings.contato);
    if (el && !/^(INPUT|TEXTAREA)$/.test(el.tagName)) el = el.querySelector('input:not([type="hidden"]), textarea');
    if (!el) return falha('Não achei o campo CONTATO do SADE. Abra a ocorrência ou vincule o campo no painel de vínculos.');
    if (el.disabled || el.readOnly) return falha('O campo CONTATO do SADE está bloqueado para edição.');

    const digitos = (v) => String(v || '').replace(/\D/g, '');
    const anterior = el.value;
    if (digitos(anterior) === digitos(telefone)) await aplicarMascara(el);
    if (digitos(el.value) === digitos(telefone) && el.value.startsWith('(')) return { ok: true, note: `O número ${el.value} já está no CONTATO do SADE.` };

    const foco = focoAtual();
    const conferir = async (valor) => { await new Promise((r) => setTimeout(r, 200)); return digitos(el.value) === digitos(valor); }; // as máscaras agem logo depois
    // Se o campo não aceitar o formato (só números ou limite curto), tenta só os dígitos, com e sem zero no começo.
    const soDigitos = digitos(telefone);
    let gravado = '';
    for (const valor of new Set([telefone, soDigitos, soDigitos.replace(/^0+/, '')])) {
      if (el.maxLength > 0 && valor.length > el.maxLength) continue;
      definirValorSemFoco(el, valor);
      if (!(await conferir(valor))) {
        digitarNoCampo(el, valor);
        if (!(await conferir(valor))) continue;
      }
      gravado = valor;
      break;
    }
    if (!gravado && el.value !== anterior) definirValorSemFoco(el, anterior); // nunca deixa um número pela metade
    if (gravado) {
      await aplicarMascara(el);
      if (digitos(el.value) !== digitos(gravado)) definirValorSemFoco(el, gravado); // a máscara não pode perder dígitos
    }
    if (foco && foco !== el && foco.tagName !== 'BODY' && focoAtual() !== foco) foco.focus({ preventScroll: true });
    if (!gravado) return falha('O campo CONTATO do SADE não aceitou o número.');
    const semFormato = el.value.startsWith('(') ? '' : ' Atenção: foi sem o formato (DDD), confira.';
    return { ok: true, note: `Número ${el.value} enviado ao CONTATO do SADE.${semFormato}${anterior.trim() ? ` (antes: ${anterior.trim()})` : ''}` };
  }

  /* ------------------------------------------------------------------ */
  /* Drawer do Chat Capivara (Alt + Shift + Q na página)                 */
  /* ------------------------------------------------------------------ */

  function buildChatDrawer() {
    mountShadowHost();
    if (chatDrawerEl) return chatDrawerEl;

    chatDrawerEl = document.createElement('div');
    chatDrawerEl.id = 'capi-api-drawer';

    const header = document.createElement('div');
    header.id = 'capi-api-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'capi-title-wrap';
    const title = document.createElement('strong');
    title.textContent = '🦫 Capi';
    const statusPill = document.createElement('span');
    statusPill.className = 'capi-status-pill';
    statusPill.textContent = 'IA';
    titleWrap.append(title);

    const headerBtns = document.createElement('div');
    headerBtns.style.cssText = 'display:flex;align-items:center;gap:5px;';

    const btnCfg = makeBtn('Config. IA', 'var(--btn-sec)', 'btn-sm');
    const closeBtn = document.createElement('button');
    closeBtn.className = 'close-btn';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      chatDrawerEl.style.display = 'none';
    });

    headerBtns.append(btnCfg, closeBtn);
    header.append(titleWrap, headerBtns);

    // Painel inline para configurar chave API do Google AI Studio ou URL do servidor
    const cfgBox = document.createElement('div');
    cfgBox.id = 'capi-gemini-cfg';

    const cfgHint = document.createElement('div');
    cfgHint.style.cssText = 'font-size:11px;color:var(--mut);line-height:1.3;';
    cfgHint.textContent = 'Opcional: a IA já usa o servidor do CopHub. Só preencha para usar sua própria chave:';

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
    logEl.id = 'capi-api-log';

    const appendMsg = (text, cls) => {
      const d = document.createElement('div');
      d.className = `capi-msg ${cls}`;
      d.textContent = text;
      logEl.appendChild(d);
      logEl.scrollTop = logEl.scrollHeight;
      return d;
    };

    const appendAction = (a) => {
      const NEEDS_CONFIRM = new Set(); // o usuário já pediu: executa direto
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
          appendMsg(window.CapiUpdate.formatActionResult(a.name, r), 'bot');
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
      const ok = makeBtn('Sim', 'var(--btn)', 'btn-sm');
      const no = makeBtn('Não', 'var(--btn-sec)', 'btn-sm');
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

      // 1) Resposta rápida e grátis por palavra-chave (sem IA), antes de gastar Gemini.
      const faqHit = window.CapiFAQ ? window.CapiFAQ.match(text) : null;
      if (faqHit) {
        appendMsg(faqHit.answer, 'bot');
        hist.push({ role: 'model', text: faqHit.answer });
        await Gemini.saveHistory(hist);
        if (faqHit.siteKey) appendAction({ name: 'open_site', args: { site: faqHit.siteKey } });
        if (faqHit.action) appendAction(faqHit.action);
        return;
      }

      // 2) Sem palavra-chave reconhecida: pergunta para a IA (Gemini, grátis).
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
    quickRow.id = 'capi-api-quick';
    // Ações diretas (sem IA) — um clique só chama o background, não depende de Gemini/servidor.
    [
      ['Abrir SADE', { name: 'open_site', args: { site: 'sade' } }],
      ['Copycom', { name: 'open_site', args: { site: 'copycom' } }],
      ['Teams Importante', { name: 'open_site', args: { site: 'teams' } }],
      ['Colar no SADE', { name: 'paste_to_sade', args: {} }],
      ['Atualizar', { name: 'check_update', args: {} }]
    ].forEach(([label, action]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => appendAction(action));
      quickRow.appendChild(b);
    });
    // "Suporte" continua indo pelo chat de propósito: testa primeiro a FAQ local (sem rede)
    // e só usa IA se nada bater com as palavras-chave.
    const supportBtn = document.createElement('button');
    supportBtn.type = 'button';
    supportBtn.textContent = 'Suporte';
    supportBtn.addEventListener('click', () => sendChat('Preciso de suporte'));
    quickRow.appendChild(supportBtn);

    const formEl = document.createElement('form');
    formEl.id = 'capi-api-form';
    const inputEl = document.createElement('input');
    inputEl.id = 'capi-api-input';
    inputEl.placeholder = 'Fale com o Capi (IA)…';
    inputEl.autocomplete = 'off';
    const sendBtn = makeBtn('Enviar', 'var(--btn)');
    sendBtn.type = 'submit';
    formEl.append(inputEl, sendBtn);

    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = inputEl.value.trim();
      if (!val) return;
      inputEl.value = '';
      sendChat(val);
    });

    const sugBtn = makeBtn('💡', 'var(--btn-sec)', 'btn-sm');
    sugBtn.type = 'button';
    sugBtn.title = 'Sugestões';
    sugBtn.onclick = () => quickRow.classList.toggle('open');
    quickRow.addEventListener('click', () => quickRow.classList.remove('open'));
    formEl.prepend(sugBtn);
    chatDrawerEl.append(header, cfgBox, logEl, quickRow, formEl);
    shadowRoot.appendChild(chatDrawerEl);
    makeDraggable(chatDrawerEl, header);

    // Carrega histórico e mensagens importantes não lidas
    (async () => {
      await syncDrawerGeminiStatusFn();
      const hist = Gemini ? await Gemini.loadHistory() : [];
      if (!hist.length) {
        appendMsg(
          'Oi! Sou o Capi 🦫 Conectado à IA para ajudar no SADE, Copycom, SANA e avisos importantes do Teams.',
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
    if (IS_COPYCOM) syncCopycomIfPresent(); else autoDetectSadeFields();
    const isHidden = !q.style.display || q.style.display === 'none';
    q.style.display = isHidden ? 'flex' : 'none';
    if (isHidden) posicionarQuickBar();   // precisa estar visível para medir; lembra onde o usuário deixou
  }

  function toggleBindPanelModal() {
    const p = buildBindPanel();
    if (quickBarEl) quickBarEl.style.display = 'none';
    if (!IS_COPYCOM) autoDetectSadeFields();
    if (IS_COPYCOM) syncCopycomIfPresent();
    const isHidden = !p.style.display || p.style.display === 'none';
    if (isHidden) resetToBottomRight(p);
    p.style.display = isHidden ? 'block' : 'none';
  }

  // Isolado em seu próprio try: se a extensão foi recarregada com esta página ainda aberta
  // (contexto invalidado) ou qualquer outra coisa falhar aqui, isso NUNCA pode impedir o
  // restante do arquivo (a partir daqui, o próprio chat) de continuar sendo definido.
  try {
    if (IS_TOP) {
      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (msg?.type !== 'DO_PASTE') return;
        transferToDescricao(msg.fonte, true, msg.texto).then(sendResponse, (e) => sendResponse({ ok: false, error: e?.message || String(e) }));
        return true;   // resposta assíncrona: o background mostra o erro (ou o sucesso) para quem pediu
      });
    }
  } catch (e) {
    console.error('[Capi] Não consegui ligar o listener de colagem (recarregue a página):', e);
  }

  async function toggleAssistantPanel() {
    const drawer = buildChatDrawer();
    const drawerVisible = drawer.style.display === 'flex';

    // Se o drawer na página já está aberto, fecha imediatamente
    if (drawerVisible) {
      drawer.style.display = 'none';
      return;
    }

    // Tenta alternar o Side Panel nativo; se o navegador exigir gesto nativo de comando,
    // abre o drawer flutuante da Capivara na própria página.
    chrome.runtime.sendMessage({ type: 'TOGGLE_SIDEPANEL' }, (res) => {
      void chrome.runtime.lastError;
      if (res?.ok) return;
      drawer.style.display = 'flex';
      if (syncDrawerGeminiStatusFn) syncDrawerGeminiStatusFn();
      setTimeout(() => {
        shadowRoot?.getElementById('capi-api-input')?.focus();
      }, 30);
    });
  }

  function executeShortcutAction(actionId) {
    if (!IS_TOP) {
      window.top.postMessage({ __capiShortcutAction: actionId }, '*');
      return;
    }

    switch (actionId) {
      case 'toggleQuickBar':
        toggleQuickBarModal();
        break;
      case 'toggleBindPanel':
        toggleBindPanelModal();
        break;
      case 'pasteSadeOnly':
        transferToDescricao('sade');
        break;
      case 'pasteSadeCp':
        transferToDescricao('copycom');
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

  // Aplica a orientação salva (vertical/horizontal) sempre que o painel existir — chamada na
  // criação e de novo se a pessoa mudar isso nas Preferências do painel lateral.
  function aplicarDirecaoQuickBar(horizontal) {
    if (quickBarEl) { quickBarEl.classList.toggle('horizontal', Boolean(horizontal)); posicionarQuickBar(); }
  }

  // Posição e tamanho dos botões de colar: o usuário arrasta (pela barrinha ou pelo espaço entre os botões) e
  // aumenta/diminui (− +, ou Ctrl + roda do mouse); fica salvo e vale em todas as abas.
  const QB_ESCALA_MIN = 0.6;
  const QB_ESCALA_MAX = 2;
  const clampNum = (n, min, max) => Math.min(Math.max(n, min), max);

  function salvarQuickUi() {
    chrome.storage.local.set({ [QUICKBAR_UI_KEY]: { x: quickUi.x, y: quickUi.y, scale: quickUi.scale } });
  }

  function posicionarQuickBar() {
    const q = quickBarEl;
    if (!q || q.style.display === 'none') return;
    q.style.setProperty('--qs', String(quickUi.scale));
    const r = q.getBoundingClientRect();
    let x = quickUi.x;
    let y = quickUi.y;
    if (typeof x !== 'number' || typeof y !== 'number') {   // padrão: canto inferior direito
      x = window.innerWidth - r.width - 10;
      y = window.innerHeight - r.height - 10;
    }
    q.style.left = `${clampNum(x, 0, Math.max(0, window.innerWidth - r.width))}px`;
    q.style.top = `${clampNum(y, 0, Math.max(0, window.innerHeight - r.height))}px`;
    q.style.right = 'auto';
    q.style.bottom = 'auto';
  }

  function mudarEscalaQuickBar(delta) {
    quickUi.scale = Math.round(clampNum(quickUi.scale + delta, QB_ESCALA_MIN, QB_ESCALA_MAX) * 100) / 100;
    posicionarQuickBar();
    salvarQuickUi();
  }

  function restaurarQuickBar() {
    quickUi = { x: null, y: null, scale: 1 };
    posicionarQuickBar();
    salvarQuickUi();
  }

  function buildQuickBar() {
    mountShadowHost();
    if (quickBarEl) return quickBarEl;

    // Fundo transparente: só os botões aparecem de verdade. A barrinha de cima (mover / tamanho) fica discreta
    // e só ganha destaque com o mouse por cima. Orientação (vertical/horizontal) mora nas Configurações do painel lateral.
    quickBarEl = document.createElement('div');
    quickBarEl.id = 'quick-bar';
    chrome.storage.local.get('capi_quickbar_dir', (res) => aplicarDirecaoQuickBar(res.capi_quickbar_dir === 'horizontal'));

    const grip = document.createElement('div');
    grip.className = 'qb-grip';
    grip.title = 'Arraste para mover • − + muda o tamanho • ⟲ volta ao padrão';
    const alca = document.createElement('span');
    alca.textContent = '⠿ mover';
    const mini = (txt, titulo, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'qb-mini';
      b.textContent = txt;
      b.title = titulo;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    grip.append(
      alca,
      mini('−', 'Diminuir os botões', () => mudarEscalaQuickBar(-0.1)),
      mini('+', 'Aumentar os botões', () => mudarEscalaQuickBar(0.1)),
      mini('⟲', 'Posição e tamanho padrão', restaurarQuickBar)
    );

    const botoesBox = document.createElement('div');
    botoesBox.className = 'quick-botoes';

    // Dois botões só. O primeiro mostra SADE ou SISCOP (o que o operador estiver usando); em qualquer aba,
    // se o sistema estiver aberto em outra, o Capi leva até lá.
    const btnCopycom = makeBtn('', '#16a34a');
    btnCopycom.addEventListener('click', () => transferToDescricao('copycom'));

    const btnSistema = makeBtn('', 'var(--btn)');
    btnSistema.addEventListener('click', () => transferToDescricao('sade'));

    botoesBox.append(btnSistema, btnCopycom);

    syncShortcutBadgesFn = () => {
      if (!Shortcuts) return;
      const nome = nomeSistema();
      btnSistema.innerHTML = `${nome} <span class="kbd-hint">${Shortcuts.formatShortcut(shortcutsMap.pasteSadeOnly)}</span>`;
      btnSistema.title = `Cola os dados do ${nome} (nome, contato, endereço…) antes do texto que já está na descrição`;
      btnCopycom.innerHTML = `COPYCOM <span class="kbd-hint">${Shortcuts.formatShortcut(shortcutsMap.pasteSadeCp)}</span>`;
      btnCopycom.title = `Cola os dados do ${nome} + o último texto gerado no Copycom`;
    };
    syncShortcutBadgesFn();

    quickBarEl.append(grip, botoesBox);
    shadowRoot.appendChild(quickBarEl);
    makeDraggable(quickBarEl, quickBarEl, (rect) => {
      quickUi.x = rect.left;
      quickUi.y = rect.top;
      salvarQuickUi();
    });
    quickBarEl.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      mudarEscalaQuickBar(e.deltaY < 0 ? 0.05 : -0.05);
    }, { passive: false });
    return quickBarEl;
  }

  function buildShortcutsBox() {
    const box = document.createElement('div');
    box.className = 'shortcuts-box';

    const header = document.createElement('div');
    header.className = 'shortcuts-header';

    const title = document.createElement('span');
    title.textContent = 'Atalhos de Teclado (clique na tecla para alterar)';

    const btnResetAll = makeBtn('Restaurar Padrões', 'var(--btn-sec)', 'btn-sm');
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
          const resetOne = makeBtn('↺', 'var(--btn-sec)', 'btn-sm');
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

    if (IS_COPYCOM) {
      autoBindCopycomSaida();
      syncCopycomIfPresent();
      const toolbar = document.createElement('div');
      toolbar.className = 'top-toolbar';

      const status = document.createElement('span');
      status.style.color = 'var(--mut)';
      status.textContent = `Saída: ${copycomBinding || '#saida'}`;

      const btnBind = makeBtn('Vincular Saída', 'var(--btn)');
      btnBind.addEventListener('click', () => {
        startPicker('Saída Copycom', (_k, descriptor) => {
          copycomBinding = descriptor;
          chrome.storage.local.set({ [STORAGE_KEY_COPYCOM_BINDING]: descriptor }, () => {
            status.textContent = `Saída: ${descriptor}`;
            showToast('Saída vinculada!');
          });
        });
      });

      const btnSync = makeBtn('Atualizar #saida', '#16a34a');
      btnSync.addEventListener('click', () => {
        syncCopycomIfPresent();
        showToast('Despacho atualizado!');
      });

      toolbar.append(status, btnBind, btnSync);
      body.append(toolbar, buildShortcutsBox());
    } else {
      const toolbar = document.createElement('div');
      toolbar.className = 'top-toolbar';

      const btnDetect = makeBtn('Auto-Detectar', '#0284c7');
      btnDetect.addEventListener('click', () => {
        if (!meuSistema) aprenderComoSiteSade();   // pedido explícito: esta página passa a ser tratada como sistema
        const count = autoDetectSadeFields(true);
        showToast(count > 0 ? `${count} campo(s) vinculado(s).` : 'Campos já vinculados.');
      });

      // Sistema desta página: Automático (pelo endereço) ou escolhido à mão — vale para este site.
      const sisBox = document.createElement('div');
      sisBox.className = 'sep-box';
      const sisLbl = document.createElement('span');
      sisLbl.style.cssText = 'color:var(--mut);font-size:9.5px;font-weight:600;white-space:nowrap;';
      sisLbl.textContent = 'Sistema desta página:';
      const sisSel = document.createElement('select');
      [['', 'Automático'], ['sade', 'SADE'], ['siscop', 'SISCOP']].forEach(([v, t]) => {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = t;
        sisSel.appendChild(o);
      });
      sisSel.value = sistemasAprendidos[location.hostname] || '';
      sisSel.addEventListener('change', () => {
        definirSistemaManual(sisSel.value);
        showToast(sisSel.value ? `Esta página agora é o ${SISTEMAS[sisSel.value]}.` : 'Sistema automático (pelo endereço).');
      });
      sisBox.append(sisLbl, sisSel);

      const sepControl = buildSeparatorControl();
      const btnPasteWithCp = makeBtn('COPYCOM', '#16a34a');
      btnPasteWithCp.title = 'Cola os dados do sistema + o último texto gerado no Copycom';
      btnPasteWithCp.addEventListener('click', () => transferToDescricao('copycom'));

      const btnPasteOnlySade = makeBtn(nomeSistema(), 'var(--btn)');
      btnPasteOnlySade.title = 'Cola só os dados do sistema (nome, contato, endereço…) antes do texto da descrição';
      btnPasteOnlySade.addEventListener('click', () => transferToDescricao('sade'));
      const prevBadges = syncShortcutBadgesFn;
      syncShortcutBadgesFn = () => {
        if (prevBadges) prevBadges();
        btnPasteOnlySade.textContent = nomeSistema();
        sisSel.value = sistemasAprendidos[location.hostname] || '';
      };

      toolbar.append(btnDetect, sisBox, sepControl, btnPasteOnlySade, btnPasteWithCp);

      // Pré-visualização (debug): o que o Capi está lendo do Copycom agora mesmo.
      const previewBox = document.createElement('div');
      previewBox.className = 'src-preview-box';

      const cpPreview = document.createElement('div');
      cpPreview.className = 'cp-preview';
      refreshCopycomFn = () => {
        const clean = applyCase(cleanRedundantRegion(copycomText, false));
        cpPreview.innerHTML = clean
          ? `<strong style="color:var(--ok-text);">COPYCOM:</strong> ${clean.slice(0, 60)}${clean.length > 60 ? '…' : ''}`
          : `<span style="color:var(--mut);">COPYCOM: aguardando...</span>`;
      };

      previewBox.append(cpPreview);
      refreshCopycomFn();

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
          nameSpan.style.color = isBound ? 'var(--txt)' : 'var(--mut)';

          const btn = makeBtn(
            isBound ? 'Alt' : 'Vinc',
            isBound ? 'var(--btn-sec)' : 'var(--btn)',
            'btn-sm'
          );

          btn.addEventListener('click', () => {
            startPicker(label, (_k, descriptor, targetEl, targetDoc) => {
              bindings[key] = descriptor;
              manualDebugInfo = extractElementDiagnostics(targetEl, targetDoc, descriptor, key, label);
              if (!meuSistema) aprenderComoSiteSade();   // vincular à mão = "esta página é um sistema"
              chrome.storage.local.set({ [STORAGE_KEY_MANUAL_DEBUG]: manualDebugInfo });
              persistBindings(() => {
                renderBindingsFn();
                if (renderManualDebugFn) renderManualDebugFn();
                showToast(`"${label}" vinculado! Dados no inspetor.`);
              });
            });
          });

          row.append(nameSpan, btn);
          listEl.appendChild(row);
        });
      };

      body.append(toolbar, previewBox, listEl, buildShortcutsBox(), buildManualInspectorBox());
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
        if (def.id.startsWith('pabx')) return; // quem trata é o pabx.js: não pode parar o evento aqui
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
          if (!IS_COPYCOM) autoDetectSadeFields();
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
          if (IS_COPYCOM) {
            autoBindCopycomSaida();
            syncCopycomIfPresent();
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
        if (IS_COPYCOM) {
          autoBindCopycomSaida();
          syncCopycomIfPresent();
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
      LEGACY_KEY_BINDINGS,
      STORAGE_KEY_MANUAL_DEBUG,
      STORAGE_KEY_COPYCOM_BINDING,
      STORAGE_KEY_SEPARATOR,
      'copycomPayload',
      'capi_sade_hosts',
      SISTEMAS_KEY,
      SISTEMA_ATIVO_KEY,
      QUICKBAR_UI_KEY,
      Shortcuts ? Shortcuts.STORAGE_KEY : 'capi_shortcuts_v1'
    ],
    (res) => {
      // vínculos por sistema (migra o formato antigo, que era um conjunto só, para o SADE)
      bindingsAll = res[STORAGE_KEY_BINDINGS] || {};
      if (!res[STORAGE_KEY_BINDINGS] && res[LEGACY_KEY_BINDINGS]) {
        bindingsAll = { sade: res[LEGACY_KEY_BINDINGS] };
        chrome.storage.local.set({ [STORAGE_KEY_BINDINGS]: bindingsAll });
        chrome.storage.local.remove(LEGACY_KEY_BINDINGS);
      }
      sistemasAprendidos = { ...(res[SISTEMAS_KEY] || {}) };
      (Array.isArray(res.capi_sade_hosts) ? res.capi_sade_hosts : []).forEach((h) => { if (!sistemasAprendidos[h]) sistemasAprendidos[h] = 'sade'; });
      sistemaAtivoGlobal = res[SISTEMA_ATIVO_KEY] || null;
      meuSistema = (!IS_HUB && (sistemasAprendidos[location.hostname] || sistemaPorUrl())) || null;
      bindings = { ...(bindingsAll[meuSistema || 'sade'] || {}) };

      manualDebugInfo = res[STORAGE_KEY_MANUAL_DEBUG] || null;
      copycomBinding = res[STORAGE_KEY_COPYCOM_BINDING] || '#saida';
      separator = formatSeparator(res[STORAGE_KEY_SEPARATOR] || ' | ');
      copycomText = res.copycomPayload?.text || '';
      if (res[QUICKBAR_UI_KEY]) quickUi = { x: null, y: null, scale: 1, ...res[QUICKBAR_UI_KEY] };
      if (Shortcuts) {
        shortcutsMap = Shortcuts.resolveShortcuts(res[Shortcuts.STORAGE_KEY]);
      }

      if (IS_TOP) {
        if (IS_COPYCOM) {
          autoBindCopycomSaida();
          syncCopycomIfPresent();
        } else if (meuSistema) {
          // Página de SADE/SISCOP: detecta os campos (a página monta o formulário aos poucos, então repete
          // algumas vezes) e liga a vigília. Em qualquer outro site NADA disso roda.
          autoDetectSadeFields();
          ligarVigiaSeSistema();
          [1000, 3000, 6000].forEach((ms) => setTimeout(autoDetectSadeFields, ms));
          anunciarSistema();
        }
      }
      if (renderBindingsFn) renderBindingsFn();
      if (renderManualDebugFn) renderManualDebugFn();
      if (renderShortcutsUiFn) renderShortcutsUiFn();
      if (refreshCopycomFn) refreshCopycomFn();
      if (syncSeparatorUiFn) syncSeparatorUiFn();
      if (syncShortcutBadgesFn) syncShortcutBadgesFn();
      resolverStorage();
    }
  );

  if (IS_TOP) {
    window.addEventListener('resize', () => posicionarQuickBar());
    // voltou para esta aba/janela: "é este o sistema que estou usando agora"
    const reanunciar = () => { if (document.visibilityState === 'visible') anunciarSistema(); };
    document.addEventListener('visibilitychange', reanunciar);
    window.addEventListener('focus', reanunciar);
  }

  // Copycom: a própria página avisa (copycom:change) a cada texto novo; os eventos abaixo + um relógio lento
  // são só rede de segurança (antes: observer em TODO o DOM + relógio de 0,6 s).
  if (IS_COPYCOM && IS_TOP) {
    ['input', 'change'].forEach((evt) => {
      document.addEventListener(evt, () => {
        clearTimeout(window.__c2sCpSyncTimer);
        window.__c2sCpSyncTimer = setTimeout(syncCopycomIfPresent, 80);
      });
    });
    document.addEventListener('copycom:change', () => syncCopycomIfPresent());
    setInterval(() => { if (!document.hidden) syncCopycomIfPresent(); }, 2500);
  }

  chrome.storage.local.get('capi_theme', (r) => {
    currentTheme = r.capi_theme === 'dark' ? 'dark' : 'light';
    if (hostEl) hostEl.setAttribute('data-theme', currentTheme);
  });

  // Nas páginas do hub (Copycom/SANA/Hub), repassa o tema escolhido no header para a extensão.
  if (IS_HUB && IS_TOP && document.querySelector('meta[name="capi:page"]')) {
    const pushTheme = () => {
      const t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      chrome.storage.local.get('capi_theme', (r) => { if (r.capi_theme !== t) chrome.storage.local.set({ capi_theme: t }); });
    };
    new MutationObserver(pushTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    pushTheme();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.capi_theme) {
      currentTheme = changes.capi_theme.newValue === 'dark' ? 'dark' : 'light';
      if (hostEl) hostEl.setAttribute('data-theme', currentTheme);
    }
    if (changes.copycomPayload) {
      copycomText = changes.copycomPayload.newValue?.text || '';
      if (refreshCopycomFn) refreshCopycomFn();
    }
    if (changes[STORAGE_KEY_BINDINGS]) {
      bindingsAll = changes[STORAGE_KEY_BINDINGS].newValue || {};
      bindings = { ...(bindingsAll[meuSistema || 'sade'] || {}) };
      if (renderBindingsFn) renderBindingsFn();
    }
    if (changes[SISTEMAS_KEY]) {
      sistemasAprendidos = changes[SISTEMAS_KEY].newValue || {};
      if (syncShortcutBadgesFn) syncShortcutBadgesFn();
    }
    if (changes[SISTEMA_ATIVO_KEY]) {
      sistemaAtivoGlobal = changes[SISTEMA_ATIVO_KEY].newValue || null;
      if (syncShortcutBadgesFn) syncShortcutBadgesFn();
    }
    if (changes[QUICKBAR_UI_KEY]) {
      quickUi = { x: null, y: null, scale: 1, ...(changes[QUICKBAR_UI_KEY].newValue || {}) };
      posicionarQuickBar();
    }
    if (changes[STORAGE_KEY_MANUAL_DEBUG]) {
      manualDebugInfo = changes[STORAGE_KEY_MANUAL_DEBUG].newValue || null;
      if (renderManualDebugFn) renderManualDebugFn();
    }
    if (changes[STORAGE_KEY_COPYCOM_BINDING]) {
      copycomBinding = changes[STORAGE_KEY_COPYCOM_BINDING].newValue || '#saida';
    }
    if (changes[STORAGE_KEY_SEPARATOR]) {
      separator = formatSeparator(changes[STORAGE_KEY_SEPARATOR].newValue || ' | ');
      if (syncSeparatorUiFn) syncSeparatorUiFn();
    }
    if (changes.capi_quickbar_dir) {
      aplicarDirecaoQuickBar(changes.capi_quickbar_dir.newValue === 'horizontal');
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
        if (IS_COPYCOM) {
          autoBindCopycomSaida();
          syncCopycomIfPresent();
        } else {
          autoDetectSadeFields();
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg?.type === 'CAPI_CONTATO') {
        preencherContato(String(msg.numero || '')).then(sendResponse, (e) => sendResponse({ ok: false, error: e?.message || String(e) }));
        return true;
      }

      if (msg?.type === 'CAPI_AVISO') {
        showToast(String(msg.texto || ''), 6000);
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

      if (msg?.type === 'CLOSE_FLOATING') {
        if (quickBarEl) quickBarEl.style.display = 'none';
        if (bindPanelEl) bindPanelEl.style.display = 'none';
        sendResponse({ ok: true });
      }

      // O background conversa com as páginas do hub por aqui (ponte window.postMessage, ver pageCall).
      if (msg?.type === 'HUB_CALL') {
        const op = String(msg.op || '');
        const permitido = (IS_COPYCOM && msg.source === 'copycom' && op.startsWith('copycom.')) || (IS_SANA && msg.source === 'SANA' && op.startsWith('SANA.')) || (IS_HUB && msg.source === 'hub' && op.startsWith('hub.'));
        if (!permitido) {
          sendResponse({ ok: false, error: 'Esta aba não é a página do hub que a operação pede.' });
          return;
        }
        pageCall(msg.source, op, msg.payload || {}, Number(msg.timeout) || 8000).then(sendResponse);
        return true;
      }
    });
  }
  } catch (e) {
    console.error('[Capi] Erro ao preparar esta página (a bolinha e o chat continuam funcionando):', e);
  }
})();