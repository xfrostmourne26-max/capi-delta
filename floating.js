// Capivara flutuante + balão de fala.
(() => {
  if (window !== window.top || window.__capiFloat) return;
  window.__capiFloat = true;
  // Frases do balão: edite à vontade.
  const FALAS = {
    msg: (n, onde) => `Ei, humano! ${n} mensagem(ns) nova(s) em ${onde}. Vai ler antes que a chefia pergunte 👀`,
    update: (v) => `Saiu a versão ${v}. Me atualiza, vai? Tô me sentindo ultrapassada 🦫`
  };
  // Pedido do site CopHub: usar a aba do Teams.
  if (CAPI_CONFIG.HUB_HOSTS.includes(location.hostname)) {
    document.documentElement.dataset.capiVersion = chrome.runtime.getManifest().version;
    window.addEventListener('message', (e) => {
      if (e.source !== window || e.data?.source !== 'cophub' || e.data.type !== 'open-teams') return;
      chrome.runtime.sendMessage({ type: 'OPEN_TEAMS' }, (res) => {
        window.postMessage({ source: 'capi-teams', ok: Boolean(res?.ok) }, location.origin);
      });
    });
  }
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    button{all:initial;cursor:pointer;position:fixed;left:14px;bottom:14px;z-index:2147483646}
    img{width:54px;height:54px;border-radius:50%;object-fit:contain;background:#fff;box-shadow:0 4px 14px #0006;display:block;pointer-events:none;-webkit-user-drag:none;user-select:none}
    #b{position:fixed;left:14px;bottom:78px;z-index:2147483646;max-width:240px;background:#fff;color:#0f172a;border:2px solid #3d5a80;border-radius:14px 14px 14px 2px;padding:10px 12px;font:600 13px/1.4 system-ui,sans-serif;box-shadow:0 6px 20px #0004;cursor:pointer}
    #b[hidden]{display:none}
  </style><div id="b" role="status" hidden></div><button title="Falar com o Capi" aria-label="Falar com o Capi"><img alt=""></button>`;
  const balao = root.getElementById('b');
  const img = root.querySelector('img');

  const resolverIcone = (val) => {
    const src = val || 'icons/capi-icon-default.svg';
    return /^(data:|https?:|chrome-extension:)/i.test(src) ? src : chrome.runtime.getURL(src);
  };
  img.onerror = () => {
    const fallback = chrome.runtime.getURL('icons/capi-icon-default-128.png');
    if (img.src !== fallback) img.src = fallback;
  };

  let timer;
  let prefsAtual = {};
  const falar = (t) => {
    if (prefsAtual.baloes === false) return; // o usuário desligou os balões de mensagem
    balao.textContent = t;
    balao.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { balao.hidden = true; }, 12000);
  };

  // 'sempre' | 'policia' (só nos sites do CopHub/Copycom/SANA, COP+ antigo e SADE) | 'nunca'.
  function bolinhaPermitida(prefs) {
    const modo = prefs?.bolinha || 'sempre';
    if (modo === 'nunca') return false;
    if (modo === 'sempre') return true;
    const policiais = new Set([...(CAPI_CONFIG.HUB_HOSTS || []), 'copomplus.vercel.app']);
    try {
      const sadeHost = CAPI_CONFIG.SITES?.sade?.url ? new URL(CAPI_CONFIG.SITES.sade.url).hostname : '';
      if (sadeHost) policiais.add(sadeHost);
    } catch (_) {}
    return policiais.has(location.hostname);
  }
  const bola = root.querySelector('button');
  let arrasto = null, moveu = false;
  const posicionar = (x, y) => {
    x = Math.min(Math.max(x, 4), innerWidth - 52);
    y = Math.min(Math.max(y, 4), innerHeight - 52);
    Object.assign(bola.style, { left: `${x}px`, top: `${y}px`, bottom: 'auto' });
    Object.assign(balao.style, { left: `${Math.min(x, innerWidth - 270)}px`, bottom: `${innerHeight - y + 8}px` });
  };
  bola.style.touchAction = 'none';
  bola.onpointerdown = (e) => {
    const r = bola.getBoundingClientRect();
    arrasto = { dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY };
    moveu = false;
    bola.setPointerCapture(e.pointerId);
  };
  bola.onpointermove = (e) => {
    if (!arrasto || Math.hypot(e.clientX - arrasto.x, e.clientY - arrasto.y) < 5) return;
    moveu = true;
    posicionar(e.clientX - arrasto.dx, e.clientY - arrasto.dy);
  };
  bola.onpointerup = () => {
    arrasto = null;
    const r = bola.getBoundingClientRect();
    if (moveu) chrome.storage.local.set({ capi_pos: { x: r.left, y: r.top } });
    else abrir(); // clique simples; arrastar nunca abre o painel
  };
  bola.onpointercancel = () => { arrasto = null; };
  bola.ondragstart = (e) => e.preventDefault();
  const falarDoSite = (falas) => {
    const sites = falas?.sites || {};
    const h = location.hostname.replace(/^www\./, '');
    const dom = Object.keys(sites).find((d) => h === d || h.endsWith(`.${d}`));
    if (dom) falar(sites[dom]);
  };
  const abrir = () => { balao.hidden = true; globalThis.capiToggle?.(); };
  balao.onclick = abrir;
  bola.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') abrir(); };

  const naoLidas = (inbox = []) => {
    const n = inbox.filter((m) => !m.read);
    if (n.length) falar(FALAS.msg(n.length, n[0].sourceLabel || 'Teams'));
  };
  chrome.storage.local.get(['capi_inbox', 'capi_icon', 'capi_new_version', 'capi_pos', 'capi_falas', 'capi_prefs'], (d) => {
    prefsAtual = d.capi_prefs || {};
    img.src = resolverIcone(d.capi_icon);
    host.style.display = bolinhaPermitida(prefsAtual) ? '' : 'none';
    document.documentElement.appendChild(host);
    if (d.capi_new_version) falar(FALAS.update(d.capi_new_version));
    else naoLidas(d.capi_inbox);
    if (d.capi_pos) posicionar(d.capi_pos.x, d.capi_pos.y);
    falarDoSite(d.capi_falas);
  });
  chrome.storage.onChanged.addListener((c) => {
    if (c.capi_prefs) {
      prefsAtual = c.capi_prefs.newValue || {};
      host.style.display = bolinhaPermitida(prefsAtual) ? '' : 'none';
    }
    if (c.capi_icon) img.src = resolverIcone(c.capi_icon.newValue);
    if (document.visibilityState !== 'visible') return;
    if (c.capi_inbox && (c.capi_inbox.newValue?.length || 0) && c.capi_inbox.newValue[0].id !== c.capi_inbox.oldValue?.[0]?.id) naoLidas(c.capi_inbox.newValue);
    if (c.capi_new_version?.newValue) falar(FALAS.update(c.capi_new_version.newValue));
  });
})();