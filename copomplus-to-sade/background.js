const DOUBLE_CLICK_MS = 450;
let lastClickByTab = new Map();
let pendingSingleClickTimer = null;

async function sendToTopFrame(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    return true;
  } catch (_) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        files: ['content.js']
      });
      await new Promise((r) => setTimeout(r, 150));
      await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
      return true;
    } catch (err) {
      console.error('[copomplus-to-sade] Falha ao comunicar com a aba:', err);
      return false;
    }
  }
}

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;

  const now = Date.now();
  const prev = lastClickByTab.get(tab.id) || 0;
  lastClickByTab.set(tab.id, now);

  if (now - prev <= DOUBLE_CLICK_MS) {
    if (pendingSingleClickTimer) {
      clearTimeout(pendingSingleClickTimer);
      pendingSingleClickTimer = null;
    }
    lastClickByTab.set(tab.id, 0);
    sendToTopFrame(tab.id, { type: 'OPEN_BIND_PANEL' });
    return;
  }

  if (pendingSingleClickTimer) {
    clearTimeout(pendingSingleClickTimer);
  }
  pendingSingleClickTimer = setTimeout(() => {
    pendingSingleClickTimer = null;
    sendToTopFrame(tab.id, { type: 'OPEN_QUICK_ACTION' });
  }, DOUBLE_CLICK_MS);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'SAVE_COPOMPLUS_TEXT') {
    const payload = {
      text: (msg.text || '').trim(),
      updatedAt: Date.now()
    };
    chrome.storage.local.set({ copomplusPayload: payload }, () => {
      sendResponse({ ok: true, payload });
    });
    return true;
  }

  if (msg.type === 'CLEAR_COPOMPLUS_TEXT') {
    chrome.storage.local.remove('copomplusPayload', () => {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === 'GET_COPOMPLUS_TEXT') {
    chrome.storage.local.get('copomplusPayload', (res) => {
      sendResponse({ ok: true, payload: res.copomplusPayload || null });
    });
    return true;
  }
});