importScripts('core.js', 'graph.js');

const DOUBLE_CLICK_MS = 400;
const IMPORTANT_SOURCES_KEY = 'capi_important_sources';
const LAST_UPDATE_NOTIFIED_KEY = 'capi_last_update_notified_version';

const lastClickByTab = new Map();
const pendingClickTimers = new Map();
const sidePanelPorts = new Map(); // windowId -> Set<Port>

const GH_PREFIX = CAPI_CONFIG.GITHUB_SUBDIR ? CAPI_CONFIG.GITHUB_SUBDIR.replace(/^\/+|\/+$/g, '') + '/' : '';
const REMOTE_MANIFEST_URL =
  `https://raw.githubusercontent.com/${CAPI_CONFIG.GITHUB_REPO}/${CAPI_CONFIG.GITHUB_BRANCH}/${GH_PREFIX}manifest.json`;
const UPDATE_PAGE = chrome.runtime.getURL('update.html');

// Abre (ou foca) a tela de atualização — nunca duplica a aba.
async function openUpdatePage() {
  const [existing] = await chrome.tabs.query({ url: UPDATE_PAGE });
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: UPDATE_PAGE });
  }
}
const GITHUB_RELEASES_URL = `https://github.com/${CAPI_CONFIG.GITHUB_REPO}/releases/latest`;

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

// Instalação pela loja (Chrome/Edge) tem "update_url" no manifest; pacote descompactado/GitHub não tem.
const isStoreInstall = () => Boolean(chrome.runtime.getManifest().update_url);

async function smartUpdate() {
  const store = await updateViaStore();
  if (store.updating) return { ...store, source: 'store' };
  // Pela loja: quem manda é a loja (a revisão pode demorar). Não avisar versão "nova" do GitHub que ainda não foi aprovada.
  if (isStoreInstall()) return { ...store, installed: true, updateAvailable: false, source: 'store' };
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
  if (item.sourceId === 'tag-important') return CAPI_CONFIG.TEAMS_NEWS.TAG_SOURCE;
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
  const { capi_avisos = [], capi_avisos_read = 0 } = await chrome.storage.local.get(['capi_avisos', 'capi_avisos_read']);
  const unread =
    capi_inbox.filter((n) => !n.read && (activeIds.has(n.sourceId) || n.sourceId === 'tag-important')).length +
    capi_avisos.filter((a) => a.id > capi_avisos_read).length;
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

const TEAMS_HOSTS = ['teams.microsoft.com', 'teams.cloud.microsoft', 'teams.live.com'];
const isTeamsUrl = (u) => {
  try { return TEAMS_HOSTS.includes(new URL(u).hostname); } catch (_) { return false; }
};

/** Melhor aba de Teams já aberta (fixada > com canal padrão > qualquer uma). */
async function findTeamsTab() {
  const tabs = (await chrome.tabs.query({})).filter((t) => t.url && isTeamsUrl(t.url));
  if (!tabs.length) return null;
  const tokens = extractTeamsTokens(CAPI_CONFIG.TEAMS_NEWS.URL);
  const score = (t) =>
    (t.pinned ? 4 : 0) + ([...extractTeamsTokens(t.url)].some((x) => tokens.has(x)) ? 2 : 0) + (t.active ? 1 : 0);
  return tabs.sort((a, b) => score(b) - score(a))[0];
}

async function getTeamsPrefs() {
  const p = await chrome.storage.local.get(['capi_teams_auto_open', 'capi_teams_prefer_desktop']);
  return { autoOpen: p.capi_teams_auto_open !== false, preferDesktop: p.capi_teams_prefer_desktop === true };
}

const toDesktopTeamsUrl = (u) => String(u).replace(/^https:\/\/teams\.(?:microsoft\.com|cloud\.microsoft)\//, 'msteams:/');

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

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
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

/* ------------------------------------------------------------------ */
/* Abas dos sistemas permitidos (COPHUB, SADE, SANA, COPYCOM, SIDA, Teams) */
/* ------------------------------------------------------------------ */

function systemOfUrl(url) {
  let u;
  try { u = new URL(url); } catch (_) { return null; }
  if (isTeamsUrl(url)) return 'teams';
  for (const key of ['copycom', 'sida', 'sade', 'sana', 'hub']) {
    const s = CAPI_CONFIG.SITES[key];
    if (!s?.url || /COLOQUE-AQUI/.test(s.url)) continue;
    try {
      const t = new URL(s.url);
      if (t.hostname !== u.hostname) continue;
      if (key === 'copycom' || key === 'sida') { if (u.pathname.startsWith(t.pathname.replace(/\/$/, ''))) return key; continue; }
      if (key === 'hub' && /^\/(copycom|sida)(\/|$)/.test(u.pathname)) continue;
      return key;
    } catch (_) {}
  }
  return null;
}

async function listSystemTabs() {
  const tabs = await chrome.tabs.query({});
  return tabs
    .map((t) => ({ id: t.id, windowId: t.windowId, active: t.active, system: systemOfUrl(t.url), title: String(t.title || '').slice(0, 90), host: (() => { try { return new URL(t.url).hostname; } catch (_) { return ''; } })() }))
    .filter((t) => t.system);
}

// Contexto enviado à IA em cada pergunta: só título/sistema das abas permitidas (nunca URL completa) + a página que o usuário mandou ler.
async function capiGatherContext() {
  let tabs = [];
  try { tabs = (await listSystemTabs()).map(({ system, title, active }) => ({ sistema: system, titulo: title, ativa: active })); } catch (_) {}
  const { capi_page_context: pc } = await chrome.storage.session.get('capi_page_context');
  const pageContext = pc && Date.now() - pc.at < 10 * 60_000 ? `[${pc.title}]\n${pc.text}` : '';
  return { tabs, pageContext };
}

async function readTabText(query) {
  const all = await listSystemTabs();
  const q = String(query || '').toLowerCase();
  const tab =
    (q && all.find((t) => t.system === q || t.title.toLowerCase().includes(q) || t.host.includes(q))) ||
    all.find((t) => t.active) || null;
  if (!tab) return { ok: false, error: 'Não achei essa aba entre os sistemas permitidos (COPHUB, SADE, SANA, COPYCOM, SIDA, Teams).' };
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => (document.body?.innerText || '').replace(/\s{3,}/g, '\n\n').slice(0, 6000)
  });
  const text = String(res?.result || '').trim();
  if (!text) return { ok: false, error: 'A aba não tem texto legível (ou ainda está carregando).' };
  await chrome.storage.session.set({ capi_page_context: { at: Date.now(), title: tab.title, text } });
  return { ok: true, note: `Li a aba “${tab.title}” (${text.length} caracteres). Pode perguntar sobre ela — fica disponível por 10 minutos.` };
}

const ACTIONS = {
  async list_tabs() {
    const tabs = await listSystemTabs();
    if (!tabs.length) return { ok: true, note: 'Nenhuma aba dos sistemas permitidos está aberta.' };
    return { ok: true, note: 'Abas abertas:\n' + tabs.map((t) => `• [${t.system}] ${t.title}${t.active ? ' (ativa)' : ''}`).join('\n') };
  },

  async read_tab({ tab }) {
    return readTabText(tab);
  },

  async ask_support({ message }) {
    const sup = CAPI_CONFIG.SUPPORT;
    const st = await CapiGraph.status();
    const act = (await listSystemTabs()).find((t) => t.active);
    const text = `🦫 Pedido de suporte via Capi\n${String(message || '').slice(0, 1500)}${act ? `\n(Aba: ${act.system} — ${act.title})` : ''}`;
    if (!sup.EMAIL) return { ok: false, error: 'E-mail do suporte não configurado (CAPI_CONFIG.SUPPORT.EMAIL em core.js).' };
    if (st.connected) {
      try {
        await CapiGraph.sendTeamsMessage(sup.EMAIL, text);
        return { ok: true, note: `✓ Mensagem enviada para ${sup.LABEL} no Teams, em seu nome.` };
      } catch (err) {
        // cai para o link do Teams com a mensagem já escrita (o usuário só aperta Enter)
        await ACTIONS.open_site({ url: `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(sup.EMAIL)}&message=${encodeURIComponent(text)}` });
        return { ok: true, note: `Não consegui enviar sozinho (${err.message}). Abri o chat com ${sup.LABEL} já com o texto — é só enviar.` };
      }
    }
    await ACTIONS.open_site({ url: `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(sup.EMAIL)}&message=${encodeURIComponent(text)}` });
    return { ok: true, note: `Abri o chat com ${sup.LABEL} já com o texto — é só enviar. (Conecte sua conta na aba “Conta” para eu enviar sozinho.)` };
  },

  async send_teams_message({ to, text }) {
    if (!(await CapiGraph.status()).connected) return { ok: false, error: 'Conecte sua conta Microsoft na aba “Conta” para eu enviar mensagens no Teams.' };
    await CapiGraph.sendTeamsMessage(to, text);
    return { ok: true, note: `✓ Mensagem enviada para ${to} no Teams.` };
  },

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
    const tabs = await chrome.tabs.query({});
    const targetUrl = new URL(target);

    if (isTeamsUrl(target)) {
      const prefs = await getTeamsPrefs();
      const teamsTab = await findTeamsTab();
      // Já existe Teams aberto no navegador? USA ELE (nunca abre outro).
      if (teamsTab) {
        const same = [...extractTeamsTokens(teamsTab.url)].some((x) => extractTeamsTokens(target).has(x));
        await chrome.tabs.update(teamsTab.id, same ? { active: true } : { active: true, url: target });
        await chrome.windows.update(teamsTab.windowId, { focused: true });
        return { ok: true, reused: true };
      }
      // Usuário prefere o app desktop: abre pelo protocolo msteams: (o navegador pergunta uma vez).
      if (prefs.preferDesktop) {
        await chrome.tabs.create({ url: toDesktopTeamsUrl(target) });
        return { ok: true, desktop: true };
      }
    }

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

  async open_bind_panel() {
    const tab = await getActiveTab();
    if (!tab?.id) return { ok: false, error: 'Sem aba ativa' };
    return { ok: await dispatchToTopFrame(tab.id, { type: 'OPEN_BIND_PANEL' }) };
  },

  async search_sida({ query }) {
    return queryHubPage('sida', 'SIDA_SEARCH', { query }, { keepBackground: true });
  },

  async search_copycom({ query }) {
    return queryHubPage('copycom', 'COPYCOM_SEARCH', { query }, { keepBackground: true });
  },

  async open_copycom({ categoria }) {
    return queryHubPage('copycom', 'COPYCOM_OPEN', { categoria }, { keepBackground: false });
  },

  async check_update() {
    const result = await smartUpdate();
    // Instalação fora da loja não se atualiza sozinha: abre a tela que baixa do GitHub e grava na pasta (1 clique).
    if (!result.updating && result.updateAvailable) await openUpdatePage();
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
  if (!result?.updateAvailable) { await chrome.storage.local.remove('capi_update_info'); return; }
  await chrome.storage.local.set({ capi_update_info: { latest: result.latestVersion, at: Date.now() } });

  const { [LAST_UPDATE_NOTIFIED_KEY]: lastNotified } = await chrome.storage.local.get(
    LAST_UPDATE_NOTIFIED_KEY
  );
  if (lastNotified === result.latestVersion) return; // já avisamos dessa versão

  await chrome.storage.local.set({ [LAST_UPDATE_NOTIFIED_KEY]: result.latestVersion, capi_update_info: { latest: result.latestVersion, at: Date.now() } });
  await chrome.notifications.create(`capi-update:${result.latestVersion}`, {
    type: 'basic',
    iconUrl: 'icons/icon-128.png',
    title: '🦫 Nova versão do Capi disponível!',
    message: `v${result.latestVersion} já está pronta. Clique aqui para atualizar (1 clique).`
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

  const targetUrl = matched.url || item.channelUrl || CAPI_CONFIG.TEAMS_NEWS.URL;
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

let ensuringTeamsTab = null;
function ensureTeamsNewsTab() {
  // Trava: onInstalled + onStartup (ou reinstalação) disparando juntos nunca criam duas abas.
  if (ensuringTeamsTab) return ensuringTeamsTab;
  ensuringTeamsTab = (async () => {
    const cfg = CAPI_CONFIG.TEAMS_NEWS;
    if (!cfg?.AUTO_OPEN || !cfg.URL) return;
    const prefs = await getTeamsPrefs();
    if (!prefs.autoOpen || prefs.preferDesktop) return;   // usuário desligou, ou usa o app desktop
    if (await findTeamsTab()) return;                      // já tem Teams aberto (qualquer aba): USA ELA
    await chrome.tabs.create({ url: cfg.URL, active: false, pinned: true });
  })().finally(() => { ensuringTeamsTab = null; });
  return ensuringTeamsTab;
}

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
  if (id.startsWith('capi-aviso:')) {
    chrome.windows.getCurrent((w) => w?.id && chrome.sidePanel.open({ windowId: w.id }).catch(() => {}));
    return;
  }
  if (id.startsWith('capi-update:')) openUpdatePage();
});

/* ------------------------------------------------------------------ */
/* Avisos para todos os operadores (api/capi-avisos) + regras           */
/* ------------------------------------------------------------------ */

async function hubFetch(path, init = {}) {
  const token = await CapiGraph.getAccessToken();
  if (!token) throw new Error('Conecte sua conta Microsoft na aba “Conta”.');
  const r = await fetch(`${CAPI_CONFIG.HUB_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) }
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 403 ? 'Sem permissão para isso.' : j.detail || j.error || `HTTP ${r.status}`);
  return j;
}

async function pollAvisos({ notify = true } = {}) {
  if (!(await CapiGraph.status()).connected) return { ok: false, error: 'offline' };
  const { capi_avisos = [], capi_avisos_seen = 0 } = await chrome.storage.local.get(['capi_avisos', 'capi_avisos_seen']);
  const j = await hubFetch(`/api/capi-avisos?since=${capi_avisos_seen}`);
  const novos = (j.avisos || []).filter((a) => a.id > capi_avisos_seen).sort((a, b) => a.id - b.id);
  await chrome.storage.local.set({ capi_me: j.me });
  if (!novos.length) return { ok: true, me: j.me, novos: 0 };
  const maxId = Math.max(...novos.map((a) => a.id));
  const next = [...novos.reverse(), ...capi_avisos].slice(0, 50);
  // 1ª sincronização (instalação nova): só carrega o histórico, sem encher o usuário de notificações antigas.
  const primeira = capi_avisos_seen === 0;
  await chrome.storage.local.set({ capi_avisos: next, capi_avisos_seen: maxId, ...(primeira ? { capi_avisos_read: maxId } : {}) });
  if (notify && !primeira) {
    for (const a of novos.slice(0, 3)) {
      await chrome.notifications.create(`capi-aviso:${a.id}`, {
        type: 'basic',
        iconUrl: 'icons/icon-128.png',
        title: a.tipo === 'alinhamento' ? '🦫 Novo alinhamento' : `🦫 Aviso${a.autor_nome ? ' — ' + a.autor_nome : ''}`,
        message: String(a.texto).slice(0, 300),
        requireInteraction: a.tipo !== 'alinhamento'
      });
    }
  }
  await syncImportantBadge();
  return { ok: true, me: j.me, novos: novos.length };
}

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'capi-update-check') checkForUpdateInBackground();
  if (a.name === 'capi-avisos') pollAvisos().catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[IMPORTANT_SOURCES_KEY] || changes.capi_inbox)) {
    syncImportantBadge();
  }
});

/* ------------------------------------------------------------------ */
/* Ciclo de vida                                                       */
/* ------------------------------------------------------------------ */

chrome.runtime.onInstalled.addListener(async (details) => {
  const data = await chrome.storage.local.get(['copycom_output_selector_v1', 'c2s_separator']);
  const updates = {};
  if (!data.copycom_output_selector_v1) updates.copycom_output_selector_v1 = '#saida';
  if (!data.c2s_separator) updates.c2s_separator = ' | ';
  if (Object.keys(updates).length) await chrome.storage.local.set(updates);

  await ensureDefaultImportantSource();
  await syncImportantBadge();
  ensureTeamsNewsTab();

  chrome.alarms.create('capi-update-check', { periodInMinutes: 180 }); // a cada 3h
  chrome.alarms.create('capi-avisos', { periodInMinutes: 1 });
  createContextMenus();
  await triggerAutoBindOnAllTabs();
  checkForUpdateInBackground();

  if (details.reason === 'update') {
    chrome.storage.local.remove('capi_update_info');
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: '🦫 Capi atualizado',
      message: `Agora na versão ${chrome.runtime.getManifest().version}.`
    });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureDefaultImportantSource();
  await syncImportantBadge();
  ensureTeamsNewsTab();
  chrome.alarms.create('capi-update-check', { periodInMinutes: 180 });
  chrome.alarms.create('capi-avisos', { periodInMinutes: 1 });
  pollAvisos().catch(() => {});
  triggerAutoBindOnAllTabs();
  checkForUpdateInBackground();
});

// Atalho nativo registrado no navegador (preserva gesto do usuário para abrir/fechar o Side Panel)
chrome.commands.onCommand.addListener((cmd) => {
  if (cmd !== 'open-assistant') return;
  const openWindows = [...sidePanelPorts.entries()].filter(([, set]) => set.size > 0);
  if (openWindows.length > 0) {
    for (const [winId] of openWindows) closeNativeSidePanel(winId);
    return;
  }
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const winId = tabs?.[0]?.windowId;
    if (typeof winId === 'number') {
      chrome.sidePanel.open({ windowId: winId }).catch(() => {});
    }
  });
});

/* ------------------------------------------------------------------ */
/* Clique no ícone da extensão                                          */
/*   1 clique  -> painel "Colar no SADE" / "Colar SADE + Copycom"        */
/*   2 cliques -> abre o Capi (chat no painel lateral)                  */
/*   botão direito -> menu: Vincular campos, colar, Capi, atualizar     */
/* ------------------------------------------------------------------ */

// Abre o Capi. Precisa rodar SEM await antes (o Chrome exige o "gesto" do clique para abrir o painel lateral).
function openCapiFromGesture(tab) {
  const tabId = tab?.id;
  const winId = tab?.windowId;
  if (closeNativeSidePanel(winId)) return; // já estava aberto: o 2º duplo-clique fecha (alterna)
  chrome.sidePanel.open({ windowId: winId }).catch(() => {
    // sem gesto/sem suporte: abre o chat flutuante dentro da própria página
    if (tabId) dispatchToTopFrame(tabId, { type: 'OPEN_CHAT_DRAWER' });
  });
}

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  const tabId = tab.id;
  ensureContentScriptReady(tabId);

  const now = Date.now();
  const prev = lastClickByTab.get(tabId) || 0;
  lastClickByTab.set(tabId, now);

  if (now - prev <= DOUBLE_CLICK_MS) {
    const t = pendingClickTimers.get(tabId);
    if (t) {
      clearTimeout(t);
      pendingClickTimers.delete(tabId);
    }
    lastClickByTab.set(tabId, 0);
    openCapiFromGesture(tab);
    return;
  }

  const prevTimer = pendingClickTimers.get(tabId);
  if (prevTimer) clearTimeout(prevTimer);
  pendingClickTimers.set(
    tabId,
    setTimeout(() => {
      pendingClickTimers.delete(tabId);
      dispatchToTopFrame(tabId, { type: 'OPEN_QUICK_ACTION' });
    }, DOUBLE_CLICK_MS)
  );
});

const MENU_ITEMS = [
  { id: 'capi-bind', title: '🔗 Vincular campos (SADE)…' },
  { id: 'capi-paste-cp', title: '📋 Colar SADE + Copycom' },
  { id: 'capi-paste-sade', title: '📋 Colar só SADE' },
  { id: 'capi-chat', title: '🦫 Abrir o Capi (chat)' },
  { id: 'capi-update', title: '🔄 Verificar atualização' }
];

function createContextMenus() {
  chrome.contextMenus.removeAll(() => {
    for (const it of MENU_ITEMS) chrome.contextMenus.create({ ...it, contexts: ['action'] });
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const tabId = tab?.id;
  switch (info.menuItemId) {
    case 'capi-chat':
      openCapiFromGesture(tab);          // clique de menu também conta como gesto
      break;
    case 'capi-update':
      ACTIONS.check_update();
      break;
    case 'capi-bind':
      if (tabId) dispatchToTopFrame(tabId, { type: 'OPEN_BIND_PANEL' });
      break;
    case 'capi-paste-cp':
      if (tabId) dispatchToTopFrame(tabId, { type: 'RUN_PASTE', withCopycom: true });
      break;
    case 'capi-paste-sade':
      if (tabId) dispatchToTopFrame(tabId, { type: 'RUN_PASTE', withCopycom: false });
      break;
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
    case 'CAPI_GRAPH_STATUS':
      CapiGraph.status().then(sendResponse);
      return true;
    case 'CAPI_GRAPH_LOGIN':
      CapiGraph.login(msg.withSend ? `${CAPI_CONFIG.GRAPH.LOGIN_SCOPES} ${CAPI_CONFIG.GRAPH.SEND_SCOPES}` : CAPI_CONFIG.GRAPH.LOGIN_SCOPES)
        .then(() => { pollAvisos({ notify: false }).catch(() => {}); return CapiGraph.status(); })
        .then(sendResponse)
        .catch((err) => sendResponse({ error: err.message }));
      return true;
    case 'CAPI_GRAPH_LOGOUT':
      CapiGraph.logout().then(() => sendResponse({ ok: true }));
      return true;
    case 'CAPI_AVISOS_POLL':
      pollAvisos({ notify: false }).then(sendResponse).catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    case 'CAPI_AVISOS_READ':
      chrome.storage.local.get('capi_avisos_seen').then(({ capi_avisos_seen = 0 }) =>
        chrome.storage.local.set({ capi_avisos_read: capi_avisos_seen })).then(() => syncImportantBadge()).then(() => sendResponse({ ok: true }));
      return true;
    case 'CAPI_AVISO_SEND':
      hubFetch('/api/capi-avisos', { method: 'POST', body: JSON.stringify({ texto: msg.texto }) })
        .then((j) => sendResponse({ ok: true, aviso: j.aviso }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    case 'CAPI_AVISO_DELETE':
      hubFetch(`/api/capi-avisos?id=${Number(msg.id)}`, { method: 'DELETE' })
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    case 'CAPI_REGRAS_LIST':
      hubFetch('/api/capi-regras').then((j) => sendResponse({ ok: true, ...j })).catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    case 'CAPI_REGRA_SAVE':
      hubFetch('/api/capi-regras', { method: 'POST', body: JSON.stringify(msg.regra) })
        .then((j) => sendResponse({ ok: true, ...j })).catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    case 'CAPI_REGRA_DELETE':
      hubFetch(`/api/capi-regras?id=${Number(msg.id)}`, { method: 'DELETE' })
        .then(() => sendResponse({ ok: true })).catch((err) => sendResponse({ ok: false, error: err.message }));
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
      smartUpdate().then(async (r) => {
        if (msg.type === 'UPDATE_NOW' && r.updateAvailable && !r.updating) await openUpdatePage();
        sendResponse(r);
      });
      return true;
    case 'SYNC_COPYCOM_NOW': {
      const payload = { text: String(msg.text || '').trim(), updatedAt: Date.now() };
      chrome.storage.local.set({ copycomPayload: payload }, () => sendResponse({ ok: true, payload }));
      return true;
    }
    case 'OPEN_PANEL_FROM_WEB':
      getActiveTab().then(async (tab) => {
        if (!tab?.id) return sendResponse({ ok: false });
        const type = msg.mode === 'bind' ? 'OPEN_BIND_PANEL' : 'OPEN_QUICK_ACTION';
        sendResponse({ ok: await dispatchToTopFrame(tab.id, { type }) });
      });
      return true;
  }
});