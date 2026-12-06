const DOUBLE_CLICK_MS = 400;
const lastClickByTab = new Map();
const pendingClickTimers = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  const tabId = tab.id;

  // Garante injeção imediata já no primeiro toque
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

  if (msg?.type === 'CLEAR_COPOMPLUS_TEXT') {
    chrome.storage.local.remove('copomplusPayload', () => {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg?.type === 'GET_COPOMPLUS_TEXT') {
    chrome.storage.local.get('copomplusPayload', (res) => {
      sendResponse({ ok: true, payload: res.copomplusPayload || null });
    });
    return true;
  }
});