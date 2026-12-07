const DOUBLE_CLICK_MS = 400;
const lastClickByTab = new Map();
const pendingClickTimers = new Map();

const GITHUB_REPO = 'SEU_USUARIO/copomplus-to-sade';
const GITHUB_BRANCH = 'main';
const REMOTE_MANIFEST_URL = `https://raw.githubusercontent.com/${GITHUB_REPO}/${GITHUB_BRANCH}/manifest.json`;
const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function compareVersions(a, b) {
  const pa = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function checkLatestVersionFromGitHub() {
  const localVersion = chrome.runtime.getManifest().version;
  try {
    const res = await fetch(`${REMOTE_MANIFEST_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const remoteManifest = await res.json();
    const latestVersion = remoteManifest?.version || localVersion;
    const updateAvailable = compareVersions(latestVersion, localVersion) > 0;

    return {
      ok: true,
      installed: true,
      currentVersion: localVersion,
      latestVersion,
      updateAvailable,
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
      error: err?.message || 'Erro ao consultar GitHub'
    };
  }
}

async function ensureContentScriptReady(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: 'PING_READY' }, { frameId: 0 });
    if (pong?.ready) return true;
  } catch (_) {}

  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['content.js']
    });
  } catch (_) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        files: ['content.js']
      });
    } catch (err) {
      console.error('[copomplus-to-sade] Falha ao injetar content.js:', err);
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
  const ready = await ensureContentScriptReady(tabId);
  if (!ready) return false;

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

chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.local.get(['copomplus_output_selector_v2', 'c2s_separator']);
  const updates = {};

  if (!data.copomplus_output_selector_v2) {
    updates.copomplus_output_selector_v2 = '#resultado';
  }
  if (!data.c2s_separator) {
    updates.c2s_separator = ' | ';
  }
  if (Object.keys(updates).length > 0) {
    await chrome.storage.local.set(updates);
  }

  await triggerAutoBindOnAllTabs();
});

chrome.runtime.onStartup.addListener(() => {
  triggerAutoBindOnAllTabs();
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  const tabId = tab.id;

  ensureContentScriptReady(tabId);

  const now = Date.now();
  const prev = lastClickByTab.get(tabId) || 0;
  lastClickByTab.set(tabId, now);

  if (now - prev <= DOUBLE_CLICK_MS) {
    const existingTimer = pendingClickTimers.get(tabId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      pendingClickTimers.delete(tabId);
    }
    lastClickByTab.set(tabId, 0);
    dispatchToTopFrame(tabId, { type: 'OPEN_BIND_PANEL' });
    return;
  }

  const prevTimer = pendingClickTimers.get(tabId);
  if (prevTimer) clearTimeout(prevTimer);

  const timer = setTimeout(() => {
    pendingClickTimers.delete(tabId);
    dispatchToTopFrame(tabId, { type: 'OPEN_QUICK_ACTION' });
  }, DOUBLE_CLICK_MS);

  pendingClickTimers.set(tabId, timer);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'SAVE_COPOMPLUS_TEXT') {
    const payload = {
      text: String(msg.text || '').trim(),
      updatedAt: Date.now()
    };
    chrome.storage.local.set({ copomplusPayload: payload }, () => {
      sendResponse({ ok: true, payload });
    });
    return true;
  }

  if (msg?.type === 'GET_COPOMPLUS_TEXT') {
    chrome.storage.local.get('copomplusPayload', (res) => {
      sendResponse({ ok: true, payload: res.copomplusPayload || null });
    });
    return true;
  }

  if (msg?.type === 'CHECK_GITHUB_UPDATE') {
    checkLatestVersionFromGitHub().then(sendResponse);
    return true;
  }
});

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'PING_EXTENSION') {
    sendResponse({
      ok: true,
      installed: true,
      version: chrome.runtime.getManifest().version,
      origin: sender?.origin || ''
    });
    return;
  }

  if (msg?.type === 'CHECK_UPDATE') {
    checkLatestVersionFromGitHub().then(sendResponse);
    return true;
  }

  if (msg?.type === 'SYNC_COPOMPLUS_NOW') {
    const text = String(msg.text || '').trim();
    const payload = { text, updatedAt: Date.now() };
    chrome.storage.local.set({ copomplusPayload: payload }, () => {
      sendResponse({ ok: true, payload });
    });
    return true;
  }

  if (msg?.type === 'OPEN_PANEL_FROM_WEB') {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tabId = tabs?.[0]?.id;
      if (!tabId) {
        sendResponse({ ok: false });
        return;
      }
      const mode = msg.mode === 'bind' ? 'OPEN_BIND_PANEL' : 'OPEN_QUICK_ACTION';
      const sent = await dispatchToTopFrame(tabId, { type: mode });
      sendResponse({ ok: sent });
    });
    return true;
  }
});