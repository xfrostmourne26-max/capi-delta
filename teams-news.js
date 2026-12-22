// Observa o Microsoft Teams Web e notifica APENAS postagens novas vindas do canal padrão
// ("Geral") ou de links/contatos/membros/grupos/chats marcados como "Importante".
(() => {
  if (window !== window.top || window.__capiTeamsNews) return;
  window.__capiTeamsNews = true;

  // Quem está logado no Teams Web: ver capiLerIdentidadeTeams() em core.js (também usada pelo background sob demanda).
  function salvarIdentidade() {
    const u = capiLerIdentidadeTeams();
    if (u) chrome.storage.local.set({ capi_identidade: u });
  }
  // O Teams demora a gravar o login: tenta algumas vezes no começo e depois a cada 10 min.
  [3000, 8000, 20000, 45000].forEach((ms) => setTimeout(salvarIdentidade, ms));
  setInterval(salvarIdentidade, 10 * 60 * 1000);

  const C = CAPI_CONFIG.TEAMS_NEWS;
  const IMPORTANT_SOURCES_KEY = 'capi_important_sources';
  const LAST_N = 3;
  const seen = new Set();
  let baseline = false;
  let importantSources = [C.DEFAULT_SOURCE];

  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const normalize = (s) =>
    clean(s)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const hash = (s) => {
    let h = 0;
    for (const ch of s) h = (h * 31 + ch.codePointAt(0)) | 0;
    return String(h);
  };

  function extractTokens(rawUrl) {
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

  function syncImportantSources(rawList) {
    const list = Array.isArray(rawList) ? rawList : [];
    const hasDefault = list.some((s) => s.id === C.DEFAULT_SOURCE.id);
    const full = hasDefault ? list : [C.DEFAULT_SOURCE, ...list];
    importantSources = full.filter((s) => s && s.important !== false);
  }

  chrome.storage.local.get(IMPORTANT_SOURCES_KEY, (res) => {
    syncImportantSources(res?.[IMPORTANT_SOURCES_KEY]);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[IMPORTANT_SOURCES_KEY]) {
      syncImportantSources(changes[IMPORTANT_SOURCES_KEY].newValue);
    }
  });

  function getActiveHeaderTitle() {
    const headerEl = document.querySelector(
      '[data-tid="chat-header-title"], [data-tid="channel-header-title"], [data-tid="entity-header-title"], main h1, main h2'
    );
    return clean(headerEl?.textContent || document.title);
  }

  function matchImportantSource(author) {
    if (!importantSources.length) return null;

    const currentTokens = extractTokens(location.href);
    const normHeader = normalize(getActiveHeaderTitle());
    const normAuthor = normalize(author);

    for (const src of importantSources) {
      const srcTokens = extractTokens(src.url);
      if (src.threadId) srcTokens.add(String(src.threadId).toLowerCase());
      if (src.groupId) srcTokens.add(String(src.groupId).toLowerCase());

      for (const tok of srcTokens) {
        if (currentTokens.has(tok)) return src;
      }

      const normLabel = normalize(src.matchText || src.label);
      if (!normLabel) continue;

      if (src.type === 'contact' || src.type === 'member') {
        if (
          (normAuthor && normAuthor.includes(normLabel)) ||
          (normHeader && normHeader.includes(normLabel))
        ) {
          return src;
        }
      } else if (normHeader && normHeader.includes(normLabel)) {
        return src;
      }
    }

    return null;
  }

  function readMsg(el) {
    const author = clean(el.querySelector(C.AUTHOR_SELECTOR)?.textContent);
    const text = clean(el.querySelector(C.BODY_SELECTOR)?.textContent || el.textContent);
    const id =
      el.getAttribute('data-mid') ||
      el.closest('[data-mid]')?.getAttribute('data-mid') ||
      el.id ||
      hash(author + '|' + text.slice(0, 200));
    return { id, author, text };
  }

  function scan() {
    const els = Array.from(document.querySelectorAll(C.MESSAGE_SELECTOR));
    if (!els.length) return;

    const channelTitle = getActiveHeaderTitle();
    const channelUrl = location.href;
    const tail = new Set(els.slice(-LAST_N));

    for (const el of els) {
      const msg = readMsg(el);
      if (!msg.text || seen.has(msg.id)) continue;
      seen.add(msg.id);

      if (!baseline || !tail.has(el)) continue;

      const matched = matchImportantSource(msg.author);
      if (!matched) continue;

      chrome.runtime
        .sendMessage({
          type: 'CAPI_TEAMS_NEWS',
          item: {
            ...msg,
            sourceId: matched.id,
            channelTitle,
            channelUrl
          }
        })
        .catch(() => {});
    }
  }

  setTimeout(() => {
    scan();
    baseline = true;
  }, 6000);

  const obs = new MutationObserver(() => {
    clearTimeout(obs._t);
    obs._t = setTimeout(scan, 500);
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  setInterval(scan, 15000);
})();