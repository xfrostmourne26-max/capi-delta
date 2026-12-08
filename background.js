importScripts('config.js');

const DOUBLE_CLICK_MS = 400;
const IMPORTANT_SOURCES_KEY = 'capi_important_sources';

const lastClickByTab = new Map();
const pendingClickTimers = new Map();
const sidePanelPorts = new Map(); // windowId -> Set<Port>

const REMOTE_MANIFEST_URL =
  `https://raw.githubusercontent.com/${CAPI_CONFIG.GITHUB_REPO}/${CAPI_CONFIG.GITHUB_BRANCH}/manifest.json`;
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

  const files = ['config.js', 'shortcuts.js', 'gemini-client.js', 'content.js'];
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
  } catch (_) {
    try {
      await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files });
    } catch (err) {
      console.error('[capi-delta] Falha ao injetar content.js:', err);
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

const ACTIONS = {
  async open_site({ site, url }) {
    const target = url || CAPI_CONFIG.SITES[site]?.url;
    if (!target || !isAllowedUrl(target)) return { ok: false, error: 'Site não permitido' };
    const tabs = await chrome.tabs.query({});
    const targetUrl = new URL(target);
    const existing = tabs.find((t) => {
      try {
        const u = new URL(t.url);
        if (u.hostname !== targetUrl.hostname) return false;
        if (targetUrl.hostname.includes('teams.')) {
          return u.pathname === targetUrl.pathname;
        }
        return true;
      } catch (_) {
        return false;
      }
    });
    if (existing) {
      await chrome.tabs.update(existing.id, { active: true });
      await chrome.windows.update(existing.windowId, { focused: true });
      return { ok: true, reused: true };
    }
    await chrome.tabs.create({ url: target });
    return { ok: true };
  },

  async teams_message({ to, message }) {
    const users = encodeURIComponent(String(to || '').trim());
    const msg = encodeURIComponent(String(message || '').trim());
    if (!users) {
      await chrome.tabs.create({ url: CAPI_CONFIG.TEAMS_NEWS.URL });
      return { ok: true, note: 'Canal importante aberto no Teams.' };
    }
    await chrome.tabs.create({
      url: `https://teams.cloud.microsoft/l/chat/0/0?users=${users}&message=${msg}`
    });
    return { ok: true, note: 'Mensagem privada preparada no Teams. Confirme o envio.' };
  },

  async notify({ title, message }) {
    await chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: String(title || 'capi-delta').slice(0, 80),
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

  async check_update() {
    return smartUpdate();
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
/* Notícias RSS (opcional) & Mensagens Importantes do Teams            */
/* ------------------------------------------------------------------ */

async function fetchNews() {
  const feeds = CAPI_CONFIG.NEWS_FEEDS || [];
  if (!feeds.length) return;
  const { capi_seen_news = [] } = await chrome.storage.local.get('capi_seen_news');
  const seen = new Set(capi_seen_news);

  for (const feed of feeds) {
    try {
      const xml = await (await fetch(feed, { cache: 'no-store' })).text();
      const items = [...xml.matchAll(/<item[\s\S]*?<\/item>|<entry[\s\S]*?<\/entry>/g)].slice(0, 5);
      for (const [block] of items) {
        const title = (block.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/) || [])[1]?.trim();
        const link = (block.match(/<link[^>]*>([^<]+)<\/link>/) || block.match(/<link[^>]*href="([^"]+)"/) || [])[1]?.trim();
        const id = link || title;
        if (!title || seen.has(id)) continue;
        seen.add(id);
        await chrome.notifications.create(`news:${id}`.slice(0, 200), {
          type: 'basic',
          iconUrl: 'icons/icon-128.png',
          title: '🦫 capi-delta — novidade',
          message: title.slice(0, 250)
        });
      }
    } catch (err) {
      console.warn('[capi-delta] feed falhou:', feed, err?.message);
    }
  }
  await chrome.storage.local.set({ capi_seen_news: [...seen].slice(-200) });
}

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
  const targetTokens = extractTeamsTokens(cfg.URL);
  const tabs = await chrome.tabs.query({});
  const alreadyOpen = tabs.some((t) => {
    if (!t.url) return false;
    const tabTokens = extractTeamsTokens(t.url);
    for (const tok of targetTokens) {
      if (tabTokens.has(tok)) return true;
    }
    return false;
  });
  if (alreadyOpen) return;
  await chrome.tabs.create({ url: cfg.URL, active: false, pinned: true });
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
  if (id.startsWith('news:')) {
    const link = id.slice(5);
    if (/^https?:\/\//i.test(link)) chrome.tabs.create({ url: link });
  }
});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'capi-news') fetchNews();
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
  const data = await chrome.storage.local.get(['copomplus_output_selector_v2', 'c2s_separator']);
  const updates = {};
  if (!data.copomplus_output_selector_v2) updates.copomplus_output_selector_v2 = '#resultado';
  if (!data.c2s_separator) updates.c2s_separator = ' | ';
  if (Object.keys(updates).length) await chrome.storage.local.set(updates);

  await ensureDefaultImportantSource();
  await syncImportantBadge();
  ensureTeamsNewsTab();

  chrome.alarms.create('capi-news', { periodInMinutes: Math.max(15, CAPI_CONFIG.NEWS_EVERY_MINUTES || 60) });
  await triggerAutoBindOnAllTabs();

  if (details.reason === 'update') {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: '🦫 capi-delta atualizada',
      message: `Agora na versão ${chrome.runtime.getManifest().version}.`
    });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureDefaultImportantSource();
  await syncImportantBadge();
  ensureTeamsNewsTab();
  chrome.alarms.create('capi-news', { periodInMinutes: Math.max(15, CAPI_CONFIG.NEWS_EVERY_MINUTES || 60) });
  triggerAutoBindOnAllTabs();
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
    dispatchToTopFrame(tabId, { type: 'OPEN_BIND_PANEL' });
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

/* ------------------------------------------------------------------ */
/* Mensagens internas (content script / side panel)                    */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg?.type) {
    case 'SAVE_COPOMPLUS_TEXT': {
      const payload = { text: String(msg.text || '').trim(), updatedAt: Date.now() };
      chrome.storage.local.set({ copomplusPayload: payload }, () => sendResponse({ ok: true, payload }));
      return true;
    }
    case 'GET_COPOMPLUS_TEXT':
      chrome.storage.local.get('copomplusPayload', (res) =>
        sendResponse({ ok: true, payload: res.copomplusPayload || null })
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
    case 'CAPI_RUN_ACTION':
      runAction(msg.name, msg.args).then(sendResponse);
      return true;
  }
});

/* ------------------------------------------------------------------ */
/* Mensagens externas (somente https://copomplus.vercel.app)           */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  switch (msg?.type) {
    case 'PING_EXTENSION':
      sendResponse({
        ok: true,
        installed: true,
        name: 'capi-delta',
        version: chrome.runtime.getManifest().version,
        origin: sender?.origin || ''
      });
      return;
    case 'CHECK_UPDATE':
    case 'UPDATE_NOW':
      smartUpdate().then(sendResponse);
      return true;
    case 'SYNC_COPOMPLUS_NOW': {
      const payload = { text: String(msg.text || '').trim(), updatedAt: Date.now() };
      chrome.storage.local.set({ copomplusPayload: payload }, () => sendResponse({ ok: true, payload }));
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