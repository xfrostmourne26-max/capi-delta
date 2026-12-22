// Monitor do Teams Web: (1) mensagens novas na conversa aberta; (2) não lidas na lista lateral.
// Só vale para o canal padrão ("Geral") e para o que foi marcado como "Importante" no Capi.
(() => {
  if (window !== window.top || window.__capiTeamsNews) return;
  window.__capiTeamsNews = true;

  const C = CAPI_CONFIG.TEAMS_NEWS;
  const KEY = 'capi_important_sources';
  const ITENS = '[role="treeitem"], [data-tid^="chat-list-item"], [data-tid^="channel-list-item"]';
  const NAO_LIDA = /\b(n[aã]o lid[ao]s?|unread)\b/i;
  const limpar = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const vistos = new Set();
  let fontes = [C.DEFAULT_SOURCE];
  let pronto = false;
  let abriu = true; // a aba acabou de abrir ou voltou a ficar visível
  let ultimo = '';
  let timer = 0;

  function salvarIdentidade() {
    const u = capiLerIdentidadeTeams();
    if (u) chrome.storage.local.set({ capi_identidade: u });
  }

  function carregar(lista) {
    const l = Array.isArray(lista) ? lista : [];
    const todas = l.some((s) => s.id === C.DEFAULT_SOURCE.id) ? l : [C.DEFAULT_SOURCE, ...l];
    fontes = todas.filter((s) => s && s.important !== false);
    ultimo = '';
  }

  const tituloAberto = () => limpar(document.querySelector(
    '[data-tid="chat-header-title"], [data-tid="channel-header-title"], [data-tid="entity-header-title"], main h1, main h2'
  )?.textContent || document.title);

  function fonteDaMensagem(autor, titulo) {
    const atuais = capiTeamsTokens(location.href);
    const t = capiNorm(titulo);
    const a = capiNorm(autor);
    return fontes.find((s) => {
      if ([...capiTokensDaFonte(s)].some((k) => atuais.has(k))) return true;
      const nome = capiNorm(s.matchText || s.label);
      if (!nome) return false;
      return t.includes(nome) || ((s.type === 'contact' || s.type === 'member') && a.includes(nome));
    });
  }

  function lerMensagens() {
    const els = [...document.querySelectorAll(C.MESSAGE_SELECTOR)];
    const inicioCauda = els.length - 3;
    els.forEach((el, i) => {
      const author = limpar(el.querySelector(C.AUTHOR_SELECTOR)?.textContent);
      const text = limpar(el.querySelector(C.BODY_SELECTOR)?.textContent || el.textContent);
      const id = el.getAttribute('data-mid') || el.closest('[data-mid]')?.getAttribute('data-mid') || el.id || `${author}|${text.slice(0, 200)}`;
      if (!text || vistos.has(id)) return;
      vistos.add(id);
      if (!pronto || i < inicioCauda) return;
      const channelTitle = tituloAberto();
      const fonte = fonteDaMensagem(author, channelTitle);
      if (!fonte) return;
      chrome.runtime.sendMessage({
        type: 'CAPI_TEAMS_NEWS',
        item: { id, author, text, sourceId: fonte.id, channelTitle, channelUrl: location.href }
      }).catch(() => {});
    });
  }

  function estaNaoLida(el) {
    const rotulos = [el, ...el.querySelectorAll('[aria-label]')].map((n) => n.getAttribute('aria-label') || '').join(' ');
    if (NAO_LIDA.test(rotulos) || el.querySelector('[data-tid*="unread" i]')) return true;
    if (el.getAttribute('aria-selected') === 'true') return false;
    // O Teams destaca em negrito o nome das conversas não lidas.
    const nome = [...el.querySelectorAll('span, div')].find((n) => !n.children.length && limpar(n.textContent));
    return !!nome && Number(getComputedStyle(nome).fontWeight) >= 600;
  }

  function fonteDoItem(el) {
    let html = el.outerHTML;
    try { html = decodeURIComponent(html); } catch (_) {}
    const threads = html.toLowerCase().match(/19:[^"'/?&#\s<>]+@thread\.[a-z0-9._-]+/g) || [];
    const linhas = String(el.innerText || el.textContent || '').split('\n').map(capiNorm).filter(Boolean);
    return fontes.find((s) => {
      const ids = [...capiTokensDaFonte(s)].filter((k) => k.startsWith('19:'));
      if (ids.length && threads.length) return ids.some((k) => threads.includes(k));
      const nome = capiNorm(String(s.matchText || s.label || '').split(' — ')[0]);
      return !!nome && linhas.slice(0, 2).includes(nome);
    });
  }

  function lerNaoLidas() {
    if (!pronto) return;
    const todos = [...document.querySelectorAll(ITENS)].filter((el) => !el.querySelector('[role="treeitem"]'));
    if (!todos.length) return; // lista ainda não carregou: não apaga o que já se sabia
    const achadas = new Map();
    for (const el of todos) {
      if (!estaNaoLida(el)) continue;
      const s = fonteDoItem(el);
      if (s) achadas.set(s.id, { sourceId: s.id, nome: String(s.label).split(' — ')[0], url: s.url || C.URL, padrao: s.id === C.DEFAULT_SOURCE.id });
    }
    const items = [...achadas.values()];
    const assinatura = items.map((i) => i.sourceId).sort().join();
    const voltou = abriu && !document.hidden;
    if (assinatura === ultimo && !voltou) return;
    ultimo = assinatura;
    if (voltou) abriu = false;
    chrome.runtime.sendMessage({ type: 'CAPI_TEAMS_UNREAD', items, abriu: voltou })
      .then((r) => { if (r?.texto) faixa(r.texto); })
      .catch(() => {});
  }

  // Aviso dentro do próprio Teams, para quem está com as notificações do sistema desligadas.
  function faixa(texto) {
    document.getElementById('capi-faixa')?.remove();
    const d = document.createElement('div');
    d.id = 'capi-faixa';
    d.setAttribute('role', 'alert');
    d.textContent = `🦫 ${texto}  ✕`;
    d.style.cssText = 'position:fixed;top:56px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:90vw;padding:12px 18px;border-radius:10px;background:#3d5a80;color:#fff;font:600 14px system-ui;box-shadow:0 8px 24px #0006;cursor:pointer';
    d.onclick = () => d.remove();
    document.body.append(d);
    setTimeout(() => d.remove(), 20000);
  }

  const varrer = () => { timer = 0; lerMensagens(); lerNaoLidas(); };
  const agendar = () => { timer ||= setTimeout(varrer, 700); };

  chrome.storage.local.get(KEY, (r) => carregar(r?.[KEY]));
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'local' && ch[KEY]) { carregar(ch[KEY].newValue); agendar(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { abriu = true; agendar(); }
  });
  [3000, 8000, 20000, 45000].forEach((ms) => setTimeout(salvarIdentidade, ms));
  setInterval(salvarIdentidade, 10 * 60 * 1000);
  setTimeout(() => { lerMensagens(); pronto = true; lerNaoLidas(); }, 6000);
  new MutationObserver(agendar).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(varrer, 15000);
})();
