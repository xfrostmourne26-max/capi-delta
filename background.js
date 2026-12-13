importScripts('core.js', 'teams-tab.js', 'seasons.js');

const DOUBLE_CLICK_MS = 400;
const IMPORTANT_SOURCES_KEY = 'capi_important_sources';
const LAST_UPDATE_NOTIFIED_KEY = 'capi_last_update_notified_version';

const lastClickByTab = new Map();
const pendingClickTimers = new Map();
const sidePanelPorts = new Map(); // windowId -> Set<Port>

const REMOTE_MANIFEST_URL =
  `https://raw.githubusercontent.com/${CAPI_CONFIG.GITHUB_REPO}/${CAPI_CONFIG.GITHUB_BRANCH}/manifest.json`;
const GITHUB_RELEASES_URL = `https://github.com/${CAPI_CONFIG.GITHUB_REPO}/archive/refs/heads/${CAPI_CONFIG.GITHUB_BRANCH}.zip`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* Versão / atualização                                                */
/* ------------------------------------------------------------------ */

function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

async function updateViaStore() {
  const current = chrome.runtime.getManifest().version;
  try {
    const result = await chrome.runtime.requestUpdateCheck();
    const status = result?.status ?? result?.[0];
    const version = result?.details?.version ?? result?.[1]?.version;
    if (status === 'update_available') {
      setTimeout(() => chrome.runtime.reload(), 800);
      return { ok: true, status, currentVersion: current, latestVersion: version, updating: true };
    }
    return { ok: true, status: status || 'no_update', currentVersion: current, latestVersion: current, updating: false };
  } catch (err) {
    return { ok: false, status: 'error', currentVersion: current, error: err?.message };
  }
}

async function checkLatestVersionFromGitHub() {
  const localVersion = chrome.runtime.getManifest().version;
  try {
    const res = await fetch(`${REMOTE_MANIFEST_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const latest = (await res.json())?.version || localVersion;
    return {
      ok: true,
      installed: true,
      currentVersion: localVersion,
      latestVersion: latest,
      updateAvailable: compareVersions(latest, localVersion) > 0,
      releaseUrl: GITHUB_RELEASES_URL
    };
  } catch (err) {
    return {
      ok: false,
      installed: true,
      currentVersion: localVersion,
      latestVersion: localVersion,
      updateAvailable: false,
      releaseUrl: GITHUB_RELEASES_URL,
      error: err?.message
    };
  }
}

async function smartUpdate() {
  const store = await updateViaStore();
  if (store.updating) return { ...store, source: 'store' };
  const gh = await checkLatestVersionFromGitHub();
  return { ...gh, source: 'github', storeStatus: store.status };
}

/* ------------------------------------------------------------------ */
/* Fontes Importantes do Teams (filtro estrito)                       */
/* ------------------------------------------------------------------ */

function normalizeStr(v) {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTeamsTokens(rawUrl) {
  const tokens = new Set();
  if (!rawUrl) return tokens;
  let decoded = String(rawUrl);
  try {
    decoded = decodeURIComponent(decoded);
  } catch (_) {}

  const threadMatch = decoded.match(/19:[^/?&#\s]+@thread\.[a-z0-9._-]+/i);
  if (threadMatch) tokens.add(threadMatch[0].toLowerCase());

  try {
    const u = new URL(decoded);
    const groupId = u.searchParams.get('groupId');
    if (groupId) tokens.add(groupId.toLowerCase());
  } catch (_) {}

  return tokens;
}

async function ensureDefaultImportantSource() {
  const def = CAPI_CONFIG.TEAMS_NEWS.DEFAULT_SOURCE;
  const { [IMPORTANT_SOURCES_KEY]: existing = [] } = await chrome.storage.local.get(IMPORTANT_SOURCES_KEY);
  const list = Array.isArray(existing) ? existing : [];
  const hasDefault = list.some((s) => s.id === def.id);
  if (!hasDefault) {
    const next = [{ ...def }, ...list];
    await chrome.storage.local.set({ [IMPORTANT_SOURCES_KEY]: next });
    return next;
  }
  return list;
}

function findMatchingImportantSource(item, sources) {
  const active = (sources || []).filter((s) => s && s.important !== false);
  if (!active.length) return null;

  if (item.sourceId) {
    const byId = active.find((s) => s.id === item.sourceId);
    if (byId) return byId;
  }

  const itemTokens = extractTeamsTokens(item.channelUrl);
  const normHeader = normalizeStr(item.channelTitle);
  const normAuthor = normalizeStr(item.author);

  for (const src of active) {
    const srcTokens = extractTeamsTokens(src.url);
    if (src.threadId) srcTokens.add(String(src.threadId).toLowerCase());
    if (src.groupId) srcTokens.add(String(src.groupId).toLowerCase());

    for (const tok of srcTokens) {
      if (itemTokens.has(tok)) return src;
    }

    const normLabel = normalizeStr(src.matchText || src.label);
    if (!normLabel) continue;

    if (src.type === 'contact' || src.type === 'member') {
      if ((normAuthor && normAuthor.includes(normLabel)) || (normHeader && normHeader.includes(normLabel))) {
        return src;
      }
    } else if (normHeader && normHeader.includes(normLabel)) {
      return src;
    }
  }

  return null;
}

async function syncImportantBadge() {
  const sources = await ensureDefaultImportantSource();
  const activeIds = new Set(sources.filter((s) => s.important !== false).map((s) => s.id));
  const { capi_inbox = [] } = await chrome.storage.local.get('capi_inbox');
  const unread = capi_inbox.filter((n) => !n.read && activeIds.has(n.sourceId)).length;
  chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
  chrome.action.setBadgeText({ text: unread > 0 ? String(unread) : '' });
}

/* ------------------------------------------------------------------ */
/* Content script                                                      */
/* ------------------------------------------------------------------ */

async function ensureContentScriptReady(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: 'PING_READY' }, { frameId: 0 });
    if (pong?.ready) return true;
  } catch (_) {}

  const files = ['core.js', 'content.js'];
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
  } catch (_) {
    try {
      await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files });
    } catch (err) {
      console.error('[Capi] Falha ao injetar content.js:', err);
      return false;
    }
  }

  for (let i = 0; i < 8; i++) {
    await sleep(60);
    try {
      const pong = await chrome.tabs.sendMessage(tabId, { type: 'PING_READY' }, { frameId: 0 });
      if (pong?.ready) return true;
    } catch (_) {}
  }
  return true;
}

async function dispatchToTopFrame(tabId, message) {
  if (!(await ensureContentScriptReady(tabId))) return false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
      return true;
    } catch (_) {
      await sleep(80);
    }
  }
  return false;
}

async function triggerAutoBindOnAllTabs() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id && tab.url && /^https?:\/\//i.test(tab.url)) {
      ensureContentScriptReady(tab.id).then(() => {
        chrome.tabs.sendMessage(tab.id, { type: 'AUTO_BIND_NOW' }, { frameId: 0 }).catch(() => {});
      });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Controle do Side Panel (Abrir / Fechar + fallback para Drawer)      */
/* ------------------------------------------------------------------ */

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'capi-sidepanel') return;
  let boundWindowId = null;

  port.onMessage.addListener((msg) => {
    if (msg?.type === 'SIDEPANEL_READY' && typeof msg.windowId === 'number') {
      boundWindowId = msg.windowId;
      if (!sidePanelPorts.has(boundWindowId)) sidePanelPorts.set(boundWindowId, new Set());
      sidePanelPorts.get(boundWindowId).add(port);
    }
  });

  port.onDisconnect.addListener(() => {
    if (boundWindowId !== null && sidePanelPorts.has(boundWindowId)) {
      sidePanelPorts.get(boundWindowId).delete(port);
      if (sidePanelPorts.get(boundWindowId).size === 0) {
        sidePanelPorts.delete(boundWindowId);
      }
    }
  });
});

function closeNativeSidePanel(windowId) {
  const openPorts = sidePanelPorts.get(windowId);
  if (!openPorts || openPorts.size === 0) return false;
  for (const port of openPorts) {
    try {
      port.postMessage({ type: 'CLOSE_SIDEPANEL' });
    } catch (_) {}
  }
  return true;
}

async function irParaSade(fonte, origem, texto) {
  const { capi_sade_tab: id } = await chrome.storage.session.get('capi_sade_tab');
  const tab = (id && (await chrome.tabs.get(id).catch(() => null))) ||
    (await chrome.tabs.query({})).find((t) => /\bsade\b/i.test(`${t.title} ${t.url}`));
  if (!tab) return { ok: false, error: 'Não encontrei a aba do SADE. Abra-a e tente de novo.' };
  if (tab.id === origem) return { ok: false };
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  await ensureContentScriptReady(tab.id);
  return { ok: await dispatchToTopFrame(tab.id, { type: 'DO_PASTE', fonte, texto }) };
}

// Frases do balão publicadas no CopHub: muda na Vercel, sem lançar atualização.
async function capiBuscarFalas() {
  const res = await fetch(`${CAPI_HUB_URL}/capi-falas.json`, { cache: 'no-store' });
  if (res.ok) await chrome.storage.local.set({ capi_falas: await res.json() });
}

async function toggleSidePanelForWindow(windowId) {
  if (typeof windowId !== 'number') return { ok: false, useDrawer: true };
  if (closeNativeSidePanel(windowId)) {
    return { ok: true, state: 'closed' };
  }
  try {
    await chrome.sidePanel.open({ windowId });
    return { ok: true, state: 'opened' };
  } catch (_) {
    // Quando disparado via keydown de página (sem gesto nativo de chrome.commands),
    // sinaliza ao content.js para abrir o drawer flutuante da Capivara.
    return { ok: false, useDrawer: true };
  }
}

/* ------------------------------------------------------------------ */
/* Ações do assistente (allowlist de segurança)                        */
/* ------------------------------------------------------------------ */

function isAllowedUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    if (u.hostname === 'teams.cloud.microsoft' || u.hostname === 'teams.microsoft.com') return true;
    const list = [...Object.values(CAPI_CONFIG.SITES), { url: CAPI_CONFIG.TEAMS_NEWS?.URL }];
    return list.some((s) => {
      try {
        return new URL(s.url).hostname === u.hostname;
      } catch (_) {
        return false;
      }
    });
  } catch (_) {
    return false;
  }
}

// A aba "ativa agora" não pode depender de qual JANELA tem foco do sistema operacional no
// instante exato em que o chat/menu dispara uma ação — isso falhava sempre que o usuário
// clicava num botão do painel lateral (o foco do SO, nesse momento, está no painel, não na
// janela do site). Por isso rastreamos a última aba realmente usada, o tempo todo, e usamos
// ela: funciona não importa qual janela ou site esteja em foco quando a ação é pedida.
let capiUltimaAbaId = null;
chrome.tabs.onActivated.addListener(({ tabId }) => { capiUltimaAbaId = tabId; });
chrome.tabs.onRemoved.addListener((tabId) => { if (capiUltimaAbaId === tabId) capiUltimaAbaId = null; });
chrome.tabs.query({ active: true }).then((tabs) => { if (tabs[0]) capiUltimaAbaId = tabs[0].id; });

async function getActiveTab() {
  if (capiUltimaAbaId != null) {
    const tab = await chrome.tabs.get(capiUltimaAbaId).catch(() => null);
    if (tab) return tab;
  }
  const [fallback] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return fallback || null;
}

/* Acha (ou abre) a aba de uma página do hub e conversa com o content script dela. */
async function queryHubPage(siteKey, messageType, payload, { keepBackground }) {
  const target = CAPI_CONFIG.SITES[siteKey]?.url;
  if (!target) return { ok: false, error: `"${siteKey}" não está configurado em core.js (CAPI_CONFIG.SITES).` };
  const targetUrl = new URL(target);
  const tabs = await chrome.tabs.query({});
  let tab = tabs.find((t) => {
    try {
      const u = new URL(t.url);
      return u.hostname === targetUrl.hostname && u.pathname.startsWith(targetUrl.pathname.replace(/\/$/, ''));
    } catch (_) {
      return false;
    }
  });
  if (!tab) tab = await chrome.tabs.create({ url: target, active: !keepBackground });
  else if (!keepBackground) await chrome.tabs.update(tab.id, { active: true });

  // a página pode ainda estar carregando: tenta algumas vezes até o content script responder
  let lastErr = 'sem resposta';
  for (let i = 0; i < 8; i++) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: messageType, ...payload });
      if (res) return res;
    } catch (err) {
      lastErr = err.message;
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  return { ok: false, error: `Não consegui falar com a aba de ${CAPI_CONFIG.SITES[siteKey].label} (${lastErr}). Abra a página uma vez e tente de novo.` };
}

const ACTIONS = {
  async open_site({ site, url }) {
    const siteEntry = site ? CAPI_CONFIG.SITES[site] : null;
    const target = url || siteEntry?.url;
    if (site && siteEntry && !siteEntry.url) {
      return {
        ok: false,
        error: `Link de "${siteEntry.label}" ainda não foi configurado. Peça para preencherem a URL em core.js (CAPI_CONFIG.SITES.${site}).`
      };
    }
    if (!target || !isAllowedUrl(target)) return { ok: false, error: 'Site não permitido' };
    const targetUrl = new URL(target);
    if (CAPI_TEAMS_HOSTS.includes(targetUrl.hostname)) return capiTeamsTab({ url: target, navigate: true });
    const tabs = await chrome.tabs.query({});
    // Casa por domínio apenas (não por caminho): o Teams, por exemplo, reescreve a URL da
    // aba sozinho depois de carregar (client-side routing), então exigir pathname idêntico
    // nunca batia e sempre abria uma aba nova. Uma aba do mesmo site já aberta conta como "a" aba.
    const existing = tabs.find((t) => {
      try {
        return new URL(t.url).hostname === targetUrl.hostname;
      } catch (_) {
        return false;
      }
    });
    if (existing) {
      // Navega a aba existente até o link certo (não só foca uma aba antiga/errada do mesmo site).
      await chrome.tabs.update(existing.id, { active: true, url: target });
      await chrome.windows.update(existing.windowId, { focused: true });
      return { ok: true, reused: true };
    }
    await chrome.tabs.create({ url: target });
    return { ok: true };
  },

  async notify({ title, message }) {
    await chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: String(title || 'Capi').slice(0, 80),
      message: String(message || '').slice(0, 300)
    });
    return { ok: true };
  },

  async paste_to_sade() {
    const tab = await getActiveTab();
    if (!tab?.id) return { ok: false, error: 'Sem aba ativa' };
    return { ok: await dispatchToTopFrame(tab.id, { type: 'OPEN_QUICK_ACTION' }) };
  },

  async toggle_bolinha() {
    await alternarBolinha();
    return { ok: true };
  },

  async open_bind_panel() {
    await triggerAutoBindOnAllTabs(); // vincula antes de mostrar
    const tab = await getActiveTab();
    if (!tab?.id) return { ok: false, error: 'Sem aba ativa' };
    return { ok: await dispatchToTopFrame(tab.id, { type: 'OPEN_BIND_PANEL' }) };
  },

  async search_SANA({ query }) {
    return queryHubPage('sana', 'SANA_SEARCH', { query }, { keepBackground: true });
  },

  // A própria Capi redigiu uma descrição de ocorrência (ver regras no prompt) e o operador
  // pediu para colar: junta com os campos normais do SADE, igual aos outros 3 botões.
  async colar_texto_capi({ texto }) {
    if (!texto || !String(texto).trim()) return { ok: false, error: 'Sem texto para colar.' };
    return irParaSade('capi', null, String(texto));
  },

  async search_copycom({ query }) {
    return queryHubPage('copycom', 'COPYCOM_SEARCH', { query }, { keepBackground: true });
  },

  async open_copycom({ categoria }) {
    return queryHubPage('copycom', 'COPYCOM_OPEN', { categoria }, { keepBackground: false });
  },

  async check_update() {
    const result = await smartUpdate();
    // Instalação via GitHub/modo dev não se atualiza sozinha: leva o usuário até a release.
    if (!result.updating && result.updateAvailable && result.releaseUrl) {
      chrome.tabs.create({ url: result.releaseUrl });
    }
    return result;
  }
};

async function runAction(name, args) {
  const fn = ACTIONS[name];
  if (!fn) return { ok: false, error: `Ação desconhecida: ${name}` };
  try {
    return await fn(args || {});
  } catch (err) {
    return { ok: false, error: err?.message };
  }
}

/* ------------------------------------------------------------------ */
/* Aviso proativo de nova versão (verificação periódica em segundo plano) */
/* ------------------------------------------------------------------ */

async function checkForUpdateInBackground() {
  const result = await smartUpdate();
  // Se já atualizou sozinha via loja (updateViaStore), não precisa avisar nada.
  if (result?.updating) return;
  if (!result?.updateAvailable) return;

  const { [LAST_UPDATE_NOTIFIED_KEY]: lastNotified } = await chrome.storage.local.get(
    LAST_UPDATE_NOTIFIED_KEY
  );
  if (lastNotified === result.latestVersion) return; // já avisamos dessa versão

  await chrome.storage.local.set({ [LAST_UPDATE_NOTIFIED_KEY]: result.latestVersion });
  await chrome.storage.local.set({ capi_new_version: result.latestVersion });
  await chrome.notifications.create(`capi-update:${result.latestVersion}`, {
    type: 'basic',
    iconUrl: 'icons/icon-128.png',
    title: '🦫 Nova versão do Capi disponível!',
    message: `v${result.latestVersion} já está pronta. Clique aqui para baixar.`
  });
}

/* ------------------------------------------------------------------ */
/* Mensagens Importantes do Teams                                      */
/* ------------------------------------------------------------------ */

async function handleTeamsNews(item) {
  const sources = await ensureDefaultImportantSource();
  const matched = findMatchingImportantSource(item, sources);
  if (!matched) {
    return { ok: true, ignored: true };
  }

  const { capi_inbox = [] } = await chrome.storage.local.get('capi_inbox');
  if (capi_inbox.some((n) => n.id === item.id)) return { ok: true, duplicate: true };

  const targetUrl = matched.url || CAPI_CONFIG.TEAMS_NEWS.URL;
  const entry = {
    id: item.id,
    sourceId: matched.id,
    sourceLabel: matched.label,
    sourceUrl: targetUrl,
    author: String(item.author || '').slice(0, 80),
    text: String(item.text || '').slice(0, 600),
    ts: Date.now(),
    read: false
  };

  const next = [entry, ...capi_inbox].slice(0, 50);
  await chrome.storage.local.set({ capi_inbox: next });
  await syncImportantBadge();

  await chrome.notifications.create(`teams:${encodeURIComponent(targetUrl)}:${item.id}`.slice(0, 200), {
    type: 'basic',
    iconUrl: 'icons/icon-128.png',
    title: `🦫 Importante (${matched.label})${entry.author ? ' — ' + entry.author : ''}`,
    message: entry.text || 'Nova mensagem importante no Teams.'
  });
  return { ok: true };
}

async function ensureTeamsNewsTab() {
  const cfg = CAPI_CONFIG.TEAMS_NEWS;
  if (!cfg?.AUTO_OPEN || !cfg.URL) return;
  await capiTeamsTab({ url: cfg.URL, activate: false });
}

// Após reinstalar, as abas do Teams já abertas precisam receber o monitor de novo.
async function religarTeams() {
  for (const tab of await chrome.tabs.query({})) {
    if (!capiIsTeams(capiTabUrl(tab))) continue;
    await ensureContentScriptReady(tab.id);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['teams-news.js'] }).catch(() => {});
  }
}

// Aviso de versão nova para o balão + ícone da data.
async function aoIniciar() {
  const { capi_new_version: v } = await chrome.storage.local.get('capi_new_version');
  if (v && compareVersions(v, chrome.runtime.getManifest().version) <= 0) await chrome.storage.local.remove('capi_new_version');
  await capiAtualizarIcone().catch((e) => console.warn('[Capi] ícone:', e));
  await capiBuscarFalas().catch(() => {});
  chrome.alarms.create('capi-icone', { periodInMinutes: 60 });
}

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'capi-icone') capiAtualizarIcone().catch(() => {});
  if (a.name === 'capi-icone') capiBuscarFalas().catch(() => {});
});

chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith('teams:')) {
    const parts = id.split(':');
    let targetUrl = CAPI_CONFIG.TEAMS_NEWS.URL;
    if (parts.length >= 3) {
      try {
        const decoded = decodeURIComponent(parts[1]);
        if (isAllowedUrl(decoded)) targetUrl = decoded;
      } catch (_) {}
    }
    ACTIONS.open_site({ url: targetUrl });
    return;
  }
  if (id.startsWith('capi-update:')) {
    chrome.tabs.create({ url: GITHUB_RELEASES_URL });
  }
});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'capi-update-check') checkForUpdateInBackground();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[IMPORTANT_SOURCES_KEY] || changes.capi_inbox)) {
    syncImportantBadge();
  }
});

/* ------------------------------------------------------------------ */
/* Ciclo de vida                                                       */
/* ------------------------------------------------------------------ */

// Mostrar/ocultar a bolinha: clique direito no ícone da extensão.
// A indicação (bolinha) tem 3 modos possíveis em capi_prefs.bolinha: 'sempre' | 'policia' | 'nunca'.
// O menu do botão direito é só um atalho rápido: alterna entre "sempre" e "nunca".
async function alternarBolinha() {
  const { capi_prefs } = await chrome.storage.local.get('capi_prefs');
  const atual = capi_prefs?.bolinha || 'sempre';
  await chrome.storage.local.set({ capi_prefs: { ...capi_prefs, bolinha: atual === 'nunca' ? 'sempre' : 'nunca' } });
}
async function abrirPainelVinculosNaAba() {
  const tab = await getActiveTab();
  if (tab?.id) dispatchToTopFrame(tab.id, { type: 'OPEN_BIND_PANEL' });
}
chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === 'capi-bolinha') alternarBolinha();
  if (info.menuItemId === 'capi-abrir-chat') abrirOuFecharChat();
  if (info.menuItemId === 'capi-painel-vinculos') abrirPainelVinculosNaAba();
});
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'capi-abrir-chat', title: 'Abrir o chat do Capi', contexts: ['action'] }, () => void chrome.runtime.lastError);
  chrome.contextMenus.create({ id: 'capi-painel-vinculos', title: 'Painel de vínculos (SADE)', contexts: ['action'] }, () => void chrome.runtime.lastError);
  chrome.contextMenus.create({ id: 'capi-bolinha', title: 'Mostrar/ocultar a indicação (bolinha)', contexts: ['action'] }, () => void chrome.runtime.lastError);
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const data = await chrome.storage.local.get(['copycom_output_selector_v1', 'c2s_separator']);
  const updates = {};
  if (!data.copycom_output_selector_v1) updates.copycom_output_selector_v1 = '#saida';
  if (!data.c2s_separator) updates.c2s_separator = ' | ';
  if (Object.keys(updates).length) await chrome.storage.local.set(updates);

  await ensureDefaultImportantSource();
  await syncImportantBadge();
  ensureTeamsNewsTab();

  chrome.alarms.create('capi-update-check', { periodInMinutes: 360 }); // a cada 6h
  await aoIniciar();
  await religarTeams();
  await triggerAutoBindOnAllTabs();

  if (details.reason === 'update') {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: '🦫 Capi atualizado',
      message: `Agora na versão ${chrome.runtime.getManifest().version}.`
    });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await aoIniciar();
  await ensureDefaultImportantSource();
  await syncImportantBadge();
  ensureTeamsNewsTab();
  chrome.alarms.create('capi-update-check', { periodInMinutes: 360 });
  triggerAutoBindOnAllTabs();
  checkForUpdateInBackground();
});

// Abre o chat (painel lateral) se estiver fechado, ou fecha se já estiver aberto.
// Usado pelo atalho de teclado, pelo menu do botão direito e pela bolinha flutuante.
async function abrirOuFecharChat() {
  const openWindows = [...sidePanelPorts.entries()].filter(([, set]) => set.size > 0);
  if (openWindows.length > 0) {
    for (const [winId] of openWindows) closeNativeSidePanel(winId);
    return;
  }
  const tab = await getActiveTab();
  if (typeof tab?.windowId === 'number') chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
}

// Atalho nativo registrado no navegador (preserva gesto do usuário para abrir/fechar o Side Panel)
chrome.commands.onCommand.addListener((cmd) => {
  if (cmd === 'open-assistant') abrirOuFecharChat();
});

// Um clique no ícone abre os 3 botões de colar. Dois cliques seguidos abrem o CHAT (o painel
// de vínculos/debug só abre pelos botões "Painéis" do chat ou pelo menu do botão direito).
let capiUltimoCliqueIcone = 0;
let capiTimerCliqueIcone = null;
const CAPI_JANELA_DUPLO_CLIQUE_MS = 380;

chrome.action.onClicked.addListener((tab) => {
  const agora = Date.now();
  if (agora - capiUltimoCliqueIcone < CAPI_JANELA_DUPLO_CLIQUE_MS) {
    clearTimeout(capiTimerCliqueIcone);
    capiUltimoCliqueIcone = 0;
    abrirOuFecharChat();
  } else {
    capiUltimoCliqueIcone = agora;
    clearTimeout(capiTimerCliqueIcone);
    capiTimerCliqueIcone = setTimeout(() => {
      capiUltimoCliqueIcone = 0;
      dispatchToTopFrame(tab.id, { type: 'OPEN_QUICK_ACTION' });
    }, CAPI_JANELA_DUPLO_CLIQUE_MS);
  }
});

/* ------------------------------------------------------------------ */
/* Mensagens internas (content script / side panel)                    */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg?.type) {
    case 'SAVE_COPYCOM_TEXT': {
      const payload = { text: String(msg.text || '').trim(), updatedAt: Date.now() };
      chrome.storage.local.set({ copycomPayload: payload }, () => sendResponse({ ok: true, payload }));
      return true;
    }
    case 'GET_COPYCOM_TEXT':
      chrome.storage.local.get('copycomPayload', (res) =>
        sendResponse({ ok: true, payload: res.copycomPayload || null })
      );
      return true;
    case 'TOGGLE_SIDEPANEL': {
      const winId = sender?.tab?.windowId;
      if (typeof winId === 'number') {
        toggleSidePanelForWindow(winId).then(sendResponse);
      } else {
        getActiveTab().then((tab) => toggleSidePanelForWindow(tab?.windowId).then(sendResponse));
      }
      return true;
    }
    case 'CHECK_GITHUB_UPDATE':
      checkLatestVersionFromGitHub().then(sendResponse);
      return true;
    case 'CAPI_UPDATE_NOW':
      smartUpdate().then(sendResponse);
      return true;
    case 'OPEN_TEAMS': // só foca a aba, sem recarregar o Teams
      capiTeamsTab({ url: CAPI_CONFIG.TEAMS_NEWS.URL }).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    case 'TOGGLE_BOLINHA':
      alternarBolinha();
      return false;
    case 'SADE_HERE':
      if (sender.tab) chrome.storage.session.set({ capi_sade_tab: sender.tab.id });
      return false;
    case 'FOCUS_SADE':
      irParaSade(msg.fonte, sender.tab?.id, msg.texto).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    // O content script do site (CopHub/SADE) pediu o painel: usado pelos botões "Painéis" do chat.
    case 'OPEN_PANEL_FROM_WEB':
      getActiveTab().then(async (tab) => {
        if (!tab?.id) return sendResponse({ ok: false, error: 'Nenhuma aba para abrir o painel.' });
        const type = msg.mode === 'bind' ? 'OPEN_BIND_PANEL' : 'OPEN_QUICK_ACTION';
        sendResponse({ ok: await dispatchToTopFrame(tab.id, { type }) });
      });
      return true;
    case 'SAVE_COPOMPLUS_TEXT': {
      const payload = { text: String(msg.text || '').trim(), updatedAt: Date.now() };
      chrome.storage.local.set({ copomplusPayload: payload }, () => sendResponse({ ok: true, payload }));
      return true;
    }
    case 'CAPI_TEAMS_NEWS':
      handleTeamsNews(msg.item || {}).then(sendResponse);
      return true;
    case 'CAPI_MARK_READ':
      chrome.storage.local
        .get('capi_inbox')
        .then(({ capi_inbox = [] }) =>
          chrome.storage.local.set({ capi_inbox: capi_inbox.map((n) => ({ ...n, read: true })) })
        )
        .then(() => syncImportantBadge())
        .then(() => sendResponse({ ok: true }));
      return true;
    case 'CAPI_ASK_AI':
      CapiGemini.askGemini(msg.messages || [])
        .then((data) => sendResponse({ data }))
        .catch((err) => sendResponse({ error: err?.message || String(err) }));
      return true;
    case 'CAPI_RUN_ACTION':
      runAction(msg.name, msg.args).then(sendResponse);
      return true;
  }
});

/* ------------------------------------------------------------------ */
/* Mensagens externas (somente o hub COPOM+, ver manifest.json)           */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  switch (msg?.type) {
    case 'PING_EXTENSION':
      sendResponse({
        ok: true,
        installed: true,
        name: 'Capi',
        version: chrome.runtime.getManifest().version,
        origin: sender?.origin || ''
      });
      return;
    case 'CHECK_UPDATE':
    case 'UPDATE_NOW':
      smartUpdate().then(sendResponse);
      return true;
    case 'SYNC_COPYCOM_NOW': {
      const payload = { text: String(msg.text || '').trim(), updatedAt: Date.now() };
      chrome.storage.local.set({ copycomPayload: payload }, () => sendResponse({ ok: true, payload }));
      return true;
    }
  }
});