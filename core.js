// =====================================================================
// Capi — núcleo compartilhado (config + atalhos + IA + FAQ).
// Carregado ANTES de content.js / teams-news.js / sidepanel.js
// (service worker via importScripts, páginas via <script>).
// Substitui os antigos config.js + shortcuts.js + gemini-client.js.
// =====================================================================

const DEFAULT_IMPORTANT_TEAMS_URL =
  'https://teams.cloud.microsoft/l/channel/19%3AtTaEriDoSUeTQUYNME9YZZAX-ahkKaDxvCH2g7CMh9o1%40thread.tacv2/Geral?groupId=45f30406-0fe4-4c4f-b9cc-a8bdf1aa720b&tenantId=7808e005-1489-4374-954b-d3b08f193920';

/* ------------------------------------------------------------------ */
/* Configuração central                                                */
/* ------------------------------------------------------------------ */

const CAPI_CONFIG = {
  NAME: 'Capi',
  API_URL: 'https://copomplus.vercel.app/api/capi-chat',
  DEFAULT_GEMINI_MODEL: 'gemini-3.5-flash-lite',

  // Allowlist de sites que o Capi pode abrir (ação "open_site").
  // Edite aqui quando tiver a URL definitiva do SADE e dos links "depois".
  SITES: {
    copomplus: { label: 'CopomPlus', url: 'https://copomplus.vercel.app/' },
    sade: { label: 'SADE', url: 'https://COLOQUE-AQUI-A-URL-DO-SADE/' },
    copom_wiki: { label: 'Wiki COPOM', url: 'https://copom-wiki.vercel.app/' },
    teams: { label: 'Microsoft Teams (Importante)', url: DEFAULT_IMPORTANT_TEAMS_URL },
    adp: {
      label: 'ADP',
      // Atenção: este link é um SAMLRequest (login.microsoftonline.com) e pode conter
      // um token com validade curta. Se parar de funcionar, troque pela URL fixa do
      // portal do ADP (a que aparece na barra de endereço DEPOIS do login), não por
      // um novo link de login gerado na hora.
      url:
        'https://login.microsoftonline.com/7808e005-1489-4374-954b-d3b08f193920/saml2?SAMLRequest=jZHNasMwEIRfxegeyz9KIwvboMQJBFIoSdtDb0LZYoMluVo55PHrOORUKIE9LTvDfLMlKtMPQo6htUf4GQFDdDW9xYqM3gqnsENhlQEUQYuTfD2ILE6EgaDOKigS7ZuK7DhrOOdS5mvGNumaM5avlpJteZYmTbEl0Sd47JytyCSeNIgj7C0GZcO0SrKXRVIsstV7WohkmmWc5%2bzrdvemELsLVORb9Qgkkojgw%2bS0cRZHA%2f4E%2ftJp%2bDgeKtKGMKCgFNHF0OpYnYdYO0NviDhQuA6TlpI7n5jB%2f6ccvAtOu55EO%2bc1zCU9otTlTOGfaUs9UpP6uYwlvZvXJf37n%2foX'
    },
    pausas: { label: 'Pausas / Alívio', url: 'https://analyst-relief-app.lovable.app' },
    // "Pedir Férias" e "Pedir Suporte": preencha a URL assim que o time definir.
    pedir_ferias: { label: 'Pedir Férias', url: '' },
    pedir_suporte: { label: 'Pedir Suporte', url: '' }
  },

  // Monitoramento do Teams: apenas o canal padrão abaixo e itens marcados como "Importante" geram alertas.
  TEAMS_NEWS: {
    URL: DEFAULT_IMPORTANT_TEAMS_URL,
    DEFAULT_SOURCE: {
      id: 'default-important-geral',
      type: 'channel',
      label: 'Geral — Canal Oficial / Chefia',
      url: DEFAULT_IMPORTANT_TEAMS_URL,
      threadId: '19:tTaEriDoSUeTQUYNME9YZZAX-ahkKaDxvCH2g7CMh9o1@thread.tacv2',
      groupId: '45f30406-0fe4-4c4f-b9cc-a8bdf1aa720b',
      important: true,
      isDefault: true
    },
    AUTO_OPEN: true,
    MESSAGE_SELECTOR:
      '[data-tid="channel-pane-message"], [data-tid="chat-pane-message"], [data-tid="message-pane-list-item"]',
    AUTHOR_SELECTOR: '[data-tid="message-author-name"], [data-tid="author-name"]',
    BODY_SELECTOR: '[data-tid="message-body"], [id^="message-body-"]'
  },

  // Respostas rápidas por palavra-chave (gratuitas, sem IA). Checadas ANTES do Gemini.
  // Edite/adicione itens livremente — "keywords" usa correspondência simples (contém).
  FAQ: [
    {
      id: 'ferias',
      keywords: ['ferias', 'férias'],
      answer:
        'Para pedir férias, use o link de "Pedir Férias". Se o botão abaixo não abrir nada, peça para quem administra o Capi preencher a URL em core.js (CAPI_CONFIG.SITES.pedir_ferias).',
      siteKey: 'pedir_ferias'
    },
    {
      id: 'suporte_ti',
      keywords: ['suporte', 'chamado', 'problema no sistema'],
      answer:
        'Para abrir um chamado de suporte, use o link de "Pedir Suporte" abaixo. Se ainda não houver link configurado, peça para preencherem a URL em core.js (CAPI_CONFIG.SITES.pedir_suporte).',
      siteKey: 'pedir_suporte'
    },
    {
      id: 'atalhos',
      keywords: ['atalho', 'atalhos', 'tecla', 'keybind', 'keybinding'],
      answer:
        'Os atalhos ficam na aba "Atalhos" do painel do Capi. Lá dá pra reatribuir qualquer tecla e restaurar o padrão quando quiser.'
    },
    {
      id: 'atualizar',
      keywords: ['atualizar', 'atualização', 'nova versao', 'nova versão', 'update'],
      answer: 'Deixa comigo — já vou verificar se existe uma versão mais nova 🦫',
      action: { name: 'check_update' }
    },
    {
      id: 'colar_sade',
      keywords: ['colar no sade', 'colar sade', 'copiar para o sade'],
      answer: 'Abrindo o painel de colagem rápida para o SADE.',
      action: { name: 'paste_to_sade' }
    }
  ],

  GITHUB_REPO: 'xfrostmourne26-max/capi-delta',
  GITHUB_BRANCH: 'main'
};

function capiMatchFAQ(rawText) {
  const text = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  for (const item of CAPI_CONFIG.FAQ || []) {
    for (const kw of item.keywords || []) {
      const needle = String(kw)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (needle && text.includes(needle)) return item;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Atalhos / Keybindings                                               */
/* ------------------------------------------------------------------ */

const CAPI_SHORTCUT_STORAGE_KEY = 'capi_shortcuts_v1';

const CAPI_SHORTCUT_DEFINITIONS = [
  {
    id: 'toggleQuickBar',
    label: 'Painel Colar (SADE / CP)',
    description: 'Abre ou fecha o modal rápido de colagem (Colar só SADE / Colar SADE + CopomPlus).',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Quote', key: "'" }
  },
  {
    id: 'toggleBindPanel',
    label: 'Painel Vincular Campos',
    description: 'Abre ou fecha o modal de vinculação automática e manual dos campos do SADE.',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'KeyV', key: 'V' }
  },
  {
    id: 'pasteSadeOnly',
    label: 'Colar só SADE',
    description: 'Cola apenas os dados do SADE antes do texto já existente na Descrição.',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit1', key: '1' }
  },
  {
    id: 'pasteSadeCp',
    label: 'Colar SADE + CopomPlus',
    description: 'Cola os dados do SADE junto com o texto do CopomPlus na Descrição.',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit2', key: '2' }
  },
  {
    id: 'toggleAssistant',
    label: 'Chat do Capi (IA)',
    description: 'Abre ou fecha o chat assistente do Capi (Gemini).',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'KeyQ', key: 'Q' }
  }
];

const CAPI_MODIFIER_CODES = new Set([
  'ShiftLeft', 'ShiftRight',
  'AltLeft', 'AltRight',
  'ControlLeft', 'ControlRight',
  'MetaLeft', 'MetaRight'
]);

function capiCloneBinding(b) {
  return {
    alt: Boolean(b?.alt),
    shift: Boolean(b?.shift),
    ctrl: Boolean(b?.ctrl),
    meta: Boolean(b?.meta),
    code: String(b?.code || ''),
    key: String(b?.key || '')
  };
}

function capiGetDefaultShortcutMap() {
  const map = {};
  for (const def of CAPI_SHORTCUT_DEFINITIONS) {
    map[def.id] = capiCloneBinding(def.defaultBinding);
  }
  return map;
}

function capiResolveShortcuts(stored) {
  const defaults = capiGetDefaultShortcutMap();
  if (!stored || typeof stored !== 'object') return defaults;
  for (const def of CAPI_SHORTCUT_DEFINITIONS) {
    const candidate = stored[def.id];
    if (candidate && typeof candidate === 'object' && (candidate.code || candidate.key)) {
      defaults[def.id] = capiCloneBinding(candidate);
    }
  }
  return defaults;
}

function capiPrettyKeyName(binding) {
  if (!binding) return '';
  const code = binding.code || '';
  if (code === 'Quote' || binding.key === "'" || binding.key === '"') return "'";
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Key')) return code.slice(3).toUpperCase();
  if (code === 'Space') return 'Space';
  if (code.startsWith('Arrow')) return code.slice(5);
  if (binding.key && binding.key.length === 1) return binding.key.toUpperCase();
  return binding.key || code;
}

function capiFormatShortcut(binding) {
  if (!binding) return 'Não definido';
  const parts = [];
  if (binding.ctrl) parts.push('Ctrl');
  if (binding.alt) parts.push('Alt');
  if (binding.shift) parts.push('Shift');
  if (binding.meta) parts.push('Meta');
  const keyLabel = capiPrettyKeyName(binding);
  if (keyLabel) parts.push(keyLabel);
  return parts.join(' + ');
}

function capiIsSameBinding(a, b) {
  if (!a || !b) return false;
  return (
    Boolean(a.alt) === Boolean(b.alt) &&
    Boolean(a.shift) === Boolean(b.shift) &&
    Boolean(a.ctrl) === Boolean(b.ctrl) &&
    Boolean(a.meta) === Boolean(b.meta) &&
    (a.code === b.code || (a.key && b.key && a.key.toLowerCase() === b.key.toLowerCase()))
  );
}

function capiMatchesEvent(e, binding) {
  if (!e || !binding) return false;
  if (Boolean(e.altKey) !== Boolean(binding.alt)) return false;
  if (Boolean(e.shiftKey) !== Boolean(binding.shift)) return false;
  if (Boolean(e.ctrlKey) !== Boolean(binding.ctrl)) return false;
  if (Boolean(e.metaKey) !== Boolean(binding.meta)) return false;

  if (binding.code === 'Quote') {
    return (
      e.code === 'Quote' ||
      e.code === 'Backquote' ||
      e.key === "'" ||
      e.key === '"'
    );
  }

  if (binding.code && e.code === binding.code) return true;
  if (binding.key && e.key && e.key.toLowerCase() === binding.key.toLowerCase()) return true;
  return false;
}

function capiCaptureEventBinding(e) {
  if (!e || CAPI_MODIFIER_CODES.has(e.code)) return null;
  if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !/^F\d{1,2}$/.test(e.code)) {
    return { error: 'Use ao menos um modificador (Alt, Ctrl ou Shift) ou tecla F1-F12.' };
  }
  const isQuote = e.code === 'Quote' || e.key === "'" || e.key === '"';
  return {
    binding: {
      alt: Boolean(e.altKey),
      shift: Boolean(e.shiftKey),
      ctrl: Boolean(e.ctrlKey),
      meta: Boolean(e.metaKey),
      code: isQuote ? 'Quote' : (e.code || ''),
      key: isQuote ? "'" : (e.key && e.key.length === 1 ? e.key.toUpperCase() : (e.key || ''))
    }
  };
}

function capiLoadShortcuts() {
  return new Promise((resolve) => {
    chrome.storage.local.get(CAPI_SHORTCUT_STORAGE_KEY, (res) => {
      resolve(capiResolveShortcuts(res?.[CAPI_SHORTCUT_STORAGE_KEY]));
    });
  });
}

function capiSaveShortcuts(map) {
  const resolved = capiResolveShortcuts(map);
  return new Promise((resolve) => {
    chrome.storage.local.set({ [CAPI_SHORTCUT_STORAGE_KEY]: resolved }, () => resolve(resolved));
  });
}

function capiResetAllShortcuts() {
  return capiSaveShortcuts(capiGetDefaultShortcutMap());
}

async function capiResetSingleShortcut(id) {
  const def = CAPI_SHORTCUT_DEFINITIONS.find((d) => d.id === id);
  if (!def) return capiLoadShortcuts();
  const current = await capiLoadShortcuts();
  current[id] = capiCloneBinding(def.defaultBinding);
  return capiSaveShortcuts(current);
}

const CapiShortcuts = {
  STORAGE_KEY: CAPI_SHORTCUT_STORAGE_KEY,
  DEFINITIONS: CAPI_SHORTCUT_DEFINITIONS,
  getDefaultMap: capiGetDefaultShortcutMap,
  resolveShortcuts: capiResolveShortcuts,
  formatShortcut: capiFormatShortcut,
  isSameBinding: capiIsSameBinding,
  matchesEvent: capiMatchesEvent,
  captureEventBinding: capiCaptureEventBinding,
  loadShortcuts: capiLoadShortcuts,
  saveShortcuts: capiSaveShortcuts,
  resetAllShortcuts: capiResetAllShortcuts,
  resetSingleShortcut: capiResetSingleShortcut
};

/* ------------------------------------------------------------------ */
/* Cliente de IA (Google AI Studio direto OU backend Vercel) — 100% grátis */
/* ------------------------------------------------------------------ */

const CAPI_GEMINI_SETTINGS_KEY = 'capi_gemini_settings_v1';
const CAPI_CHAT_HISTORY_KEY = 'capi_chat_history_v1';
const CAPI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const CAPI_DEFAULT_SERVER_URL = 'https://copomplus.vercel.app/api/capi-chat';

const CAPI_ALLOWED_ACTIONS = new Set([
  'open_site',
  'notify',
  'paste_to_sade',
  'open_bind_panel',
  'check_update'
]);

const CAPI_SYSTEM_PROMPT = `Você é o Capi, uma capivara assistente simpática e objetiva que ajuda operadores do COPOM.
Responda SEMPRE em JSON: {"reply": string curta em pt-BR, "actions": [{"name": string, "args": object}]}.
Ações disponíveis:
- open_site {site}: site é uma chave de "sites" (ex.: "sade", "copomplus", "teams", "copom_wiki", "adp", "pausas", "pedir_ferias", "pedir_suporte").
- paste_to_sade {}: abre o painel rápido para colar o texto do CopomPlus no SADE.
- open_bind_panel {}: abre o painel de vincular campos e atalhos.
- check_update {}: verifica/instala atualização da extensão.
- notify {title, message}.
Se não precisar de ação, retorne "actions": []. Nunca invente sites ou links. Para conversar com uma pessoa específica no Teams, apenas sugira abrir o Teams (open_site "teams") — o próprio usuário continua a conversa por lá. Nunca peça nem repita senhas ou dados pessoais de ocorrências.`;

function capiGetConfig() {
  return typeof CAPI_CONFIG !== 'undefined' && CAPI_CONFIG ? CAPI_CONFIG : {};
}

function capiDefaultGeminiSettings() {
  const cfg = capiGetConfig();
  return {
    apiKey: '',
    model: cfg.DEFAULT_GEMINI_MODEL || CAPI_DEFAULT_MODEL,
    serverUrl: cfg.API_URL || CAPI_DEFAULT_SERVER_URL
  };
}

function capiLoadGeminiSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(CAPI_GEMINI_SETTINGS_KEY, (res) => {
      resolve({ ...capiDefaultGeminiSettings(), ...(res?.[CAPI_GEMINI_SETTINGS_KEY] || {}) });
    });
  });
}

function capiSaveGeminiSettings(partial) {
  return capiLoadGeminiSettings().then((current) => {
    const cfg = capiGetConfig();
    const next = {
      ...current,
      ...partial,
      apiKey: String(partial?.apiKey ?? current.apiKey).trim(),
      model: String(partial?.model ?? current.model).trim() || CAPI_DEFAULT_MODEL,
      serverUrl:
        String(partial?.serverUrl ?? current.serverUrl).trim() ||
        cfg.API_URL ||
        CAPI_DEFAULT_SERVER_URL
    };
    return new Promise((resolve) => {
      chrome.storage.local.set({ [CAPI_GEMINI_SETTINGS_KEY]: next }, () => resolve(next));
    });
  });
}

function capiLoadChatHistory() {
  return new Promise((resolve) => {
    chrome.storage.local.get(CAPI_CHAT_HISTORY_KEY, (res) => {
      resolve(Array.isArray(res?.[CAPI_CHAT_HISTORY_KEY]) ? res[CAPI_CHAT_HISTORY_KEY] : []);
    });
  });
}

function capiSaveChatHistory(messages) {
  const trimmed = (Array.isArray(messages) ? messages : []).slice(-20);
  return new Promise((resolve) => {
    chrome.storage.local.set({ [CAPI_CHAT_HISTORY_KEY]: trimmed }, () => resolve(trimmed));
  });
}

function capiNormalizeOutput(rawObj) {
  const actions = (Array.isArray(rawObj?.actions) ? rawObj.actions : [])
    .filter((a) => CAPI_ALLOWED_ACTIONS.has(a?.name))
    .slice(0, 3);
  const reply = String(rawObj?.reply || '').slice(0, 1500);
  return { reply, actions };
}

function capiSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function capiIsTemporaryDemandError(status, message) {
  const msg = String(message || '').toLowerCase();
  return (
    status === 503 ||
    status === 429 ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('temporarily unavailable')
  );
}

async function capiCallDirectGemini(settings, messages, sites, hasCopomplusText) {
  const contents = messages.slice(-12).map((m) => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: String(m.text || '').slice(0, 1500) }]
  }));

  const modelName = String(settings.model || CAPI_DEFAULT_MODEL).trim() || CAPI_DEFAULT_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;

  const payload = JSON.stringify({
    systemInstruction: {
      parts: [
        {
          text: `${CAPI_SYSTEM_PROMPT}\nsites: ${JSON.stringify(sites)}\nhasCopomplusText: ${Boolean(hasCopomplusText)}`
        }
      ]
    },
    contents,
    generationConfig: {
      responseMimeType: 'application/json'
    }
  });

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload
    });

    if (res.ok) {
      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (_) {
        parsed = { reply: raw, actions: [] };
      }
      return capiNormalizeOutput(parsed);
    }

    const errBody = await res.json().catch(() => ({}));
    const detail = errBody?.error?.message || `HTTP ${res.status}`;

    if (attempt < maxAttempts && capiIsTemporaryDemandError(res.status, detail)) {
      await capiSleep(700 * attempt);
      continue;
    }

    throw new Error(`Gemini API: ${detail}`);
  }
}

async function capiCallServerGemini(settings, messages, sites, hasCopomplusText) {
  const serverUrl = settings.serverUrl || CAPI_DEFAULT_SERVER_URL;
  const res = await fetch(serverUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: messages.slice(-12),
      sites,
      hasCopomplusText: Boolean(hasCopomplusText)
    })
  });
  if (!res.ok) {
    throw new Error(`Servidor (${res.status}). Configure sua chave API na aba IA.`);
  }
  const data = await res.json();
  return capiNormalizeOutput(data);
}

async function capiAskGemini(messages) {
  const settings = await capiLoadGeminiSettings();
  const cfg = capiGetConfig();
  const { copomplusPayload } = await chrome.storage.local.get('copomplusPayload');
  const sites = Object.fromEntries(
    Object.entries(cfg.SITES || {}).map(([k, v]) => [k, v?.label || k])
  );
  const hasCopomplusText = Boolean(copomplusPayload?.text);

  if (settings.apiKey) {
    return capiCallDirectGemini(settings, messages, sites, hasCopomplusText);
  }
  return capiCallServerGemini(settings, messages, sites, hasCopomplusText);
}

const CapiGemini = {
  GEMINI_SETTINGS_KEY: CAPI_GEMINI_SETTINGS_KEY,
  CHAT_HISTORY_KEY: CAPI_CHAT_HISTORY_KEY,
  defaultSettings: capiDefaultGeminiSettings,
  loadSettings: capiLoadGeminiSettings,
  saveSettings: capiSaveGeminiSettings,
  loadHistory: capiLoadChatHistory,
  saveHistory: capiSaveChatHistory,
  askGemini: capiAskGemini
};

const CapiFAQ = {
  match: capiMatchFAQ
};

// Disponibiliza tudo em `window` quando existir (content scripts / side panel).
// No service worker (background.js), `window` não existe — lá o importScripts()
// já injeta as const/function direto no escopo global, então tudo funciona igual.
if (typeof window !== 'undefined') {
  window.CAPI_CONFIG = CAPI_CONFIG;
  window.CapiShortcuts = CapiShortcuts;
  window.CapiGemini = CapiGemini;
  window.CapiFAQ = CapiFAQ;
}
