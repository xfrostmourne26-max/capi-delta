// Cliente compartilhado do Gemini (Google AI Studio direto OU backend Vercel).
// Usado tanto pelo Side Panel quanto pelo Chat Drawer na página (Alt + Shift + Q).
(() => {
  const GEMINI_SETTINGS_KEY = 'capi_gemini_settings_v1';
  const CHAT_HISTORY_KEY = 'capi_chat_history_v1';
  const DEFAULT_MODEL = 'gemini-3.8-flash';
  const DEFAULT_SERVER_URL = 'https://copomplus.vercel.app/api/capi-chat';

  const ALLOWED_ACTIONS = new Set([
    'open_site',
    'teams_message',
    'notify',
    'paste_to_sade',
    'open_bind_panel',
    'check_update'
  ]);

  const SYSTEM_PROMPT = `Você é a capi-delta, uma capivara assistente simpática e objetiva que ajuda operadores do COPOM.
Responda SEMPRE em JSON: {"reply": string curta em pt-BR, "actions": [{"name": string, "args": object}]}.
Ações disponíveis:
- open_site {site}: site é uma chave de "sites" (ex.: "sade", "copomplus", "teams").
- teams_message {to, message}: to = e-mail corporativo do destinatário. Se o usuário pedir para abrir o canal importante sem destinatário, pode chamar sem "to".
- paste_to_sade {}: abre o painel rápido para colar o texto do CopomPlus no SADE.
- open_bind_panel {}: abre o painel de vincular campos e atalhos.
- check_update {}: verifica/instala atualização da extensão.
- notify {title, message}.
Se não precisar de ação, retorne "actions": []. Nunca invente sites ou e-mails. Nunca peça nem repita senhas ou dados pessoais de ocorrências.`;

  function getConfig() {
    return typeof CAPI_CONFIG !== 'undefined' && CAPI_CONFIG ? CAPI_CONFIG : {};
  }

  function defaultSettings() {
    const cfg = getConfig();
    return {
      apiKey: '',
      model: cfg.DEFAULT_GEMINI_MODEL || DEFAULT_MODEL,
      serverUrl: cfg.API_URL || DEFAULT_SERVER_URL
    };
  }

  function loadSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get(GEMINI_SETTINGS_KEY, (res) => {
        resolve({ ...defaultSettings(), ...(res?.[GEMINI_SETTINGS_KEY] || {}) });
      });
    });
  }

  function saveSettings(partial) {
    return loadSettings().then((current) => {
      const cfg = getConfig();
      const next = {
        ...current,
        ...partial,
        apiKey: String(partial?.apiKey ?? current.apiKey).trim(),
        model: String(partial?.model ?? current.model).trim() || DEFAULT_MODEL,
        serverUrl:
          String(partial?.serverUrl ?? current.serverUrl).trim() ||
          cfg.API_URL ||
          DEFAULT_SERVER_URL
      };
      return new Promise((resolve) => {
        chrome.storage.local.set({ [GEMINI_SETTINGS_KEY]: next }, () => resolve(next));
      });
    });
  }

  function loadHistory() {
    return new Promise((resolve) => {
      chrome.storage.local.get(CHAT_HISTORY_KEY, (res) => {
        resolve(Array.isArray(res?.[CHAT_HISTORY_KEY]) ? res[CHAT_HISTORY_KEY] : []);
      });
    });
  }

  function saveHistory(messages) {
    const trimmed = (Array.isArray(messages) ? messages : []).slice(-20);
    return new Promise((resolve) => {
      chrome.storage.local.set({ [CHAT_HISTORY_KEY]: trimmed }, () => resolve(trimmed));
    });
  }

  function normalizeOutput(rawObj) {
    const actions = (Array.isArray(rawObj?.actions) ? rawObj.actions : [])
      .filter((a) => ALLOWED_ACTIONS.has(a?.name))
      .slice(0, 3);
    const reply = String(rawObj?.reply || '').slice(0, 1500);
    return { reply, actions };
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isTemporaryDemandError(status, message) {
    const msg = String(message || '').toLowerCase();
    return (
      status === 503 ||
      status === 429 ||
      msg.includes('high demand') ||
      msg.includes('overloaded') ||
      msg.includes('temporarily unavailable')
    );
  }

  async function callDirectGemini(settings, messages, sites, hasCopomplusText) {
    const contents = messages.slice(-12).map((m) => ({
      role: m.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(m.text || '').slice(0, 1500) }]
    }));

    const modelName = String(settings.model || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;

    const payload = JSON.stringify({
      systemInstruction: {
        parts: [
          {
            text: `${SYSTEM_PROMPT}\nsites: ${JSON.stringify(sites)}\nhasCopomplusText: ${Boolean(hasCopomplusText)}`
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
        return normalizeOutput(parsed);
      }

      const errBody = await res.json().catch(() => ({}));
      const detail = errBody?.error?.message || `HTTP ${res.status}`;

      if (attempt < maxAttempts && isTemporaryDemandError(res.status, detail)) {
        await sleep(700 * attempt);
        continue;
      }

      throw new Error(`Gemini API: ${detail}`);
    }
  }

  async function callServerGemini(settings, messages, sites, hasCopomplusText) {
    const serverUrl = settings.serverUrl || DEFAULT_SERVER_URL;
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
      throw new Error(`Servidor (${res.status}). Configure sua chave API na aba Gemini.`);
    }
    const data = await res.json();
    return normalizeOutput(data);
  }

  async function askGemini(messages) {
    const settings = await loadSettings();
    const cfg = getConfig();
    const { copomplusPayload } = await chrome.storage.local.get('copomplusPayload');
    const sites = Object.fromEntries(
      Object.entries(cfg.SITES || {}).map(([k, v]) => [k, v?.label || k])
    );
    const hasCopomplusText = Boolean(copomplusPayload?.text);

    if (settings.apiKey) {
      return callDirectGemini(settings, messages, sites, hasCopomplusText);
    }
    return callServerGemini(settings, messages, sites, hasCopomplusText);
  }

  window.CapiGemini = {
    GEMINI_SETTINGS_KEY,
    CHAT_HISTORY_KEY,
    defaultSettings,
    loadSettings,
    saveSettings,
    loadHistory,
    saveHistory,
    askGemini
  };
})();