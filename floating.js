// ============================================================================
// "Capi Flutuante" — a bolinha da Capivara que acompanha o usuário pela web.
// Faz sentido ter UMA instância por ABA (cada página tem a sua, é como o
// Chrome funciona), mas todas leem as MESMAS preferências/posição/avisos do
// chrome.storage.local — por isso parecem "a mesma", mesmo em abas/janelas
// diferentes. Não existe uma única bolinha "viajando" entre abas (o Chrome não
// permite isso a um content script), e não há como ela "viver fora do
// navegador" sem um programa à parte, de fora da extensão.
//
// - Clique único: abre um mini-chat ao lado da bolinha (sem precisar abrir o
//   painel lateral) — rápido, para uma pergunta ou pedido só.
// - Duplo clique: abre o painel lateral (o chat completo).
// - Oculta por padrão numa instalação nova; o usuário ativa em Preferências,
//   no painel lateral.
// ============================================================================
// Atalho do chat (padrão Alt+Shift+Q) em QUALQUER site, inclusive os que "engolem" teclas (Microsoft Teams):
// escuta na janela, na fase de captura (antes dos atalhos da própria página) e em todos os frames.
(() => {
  if (window.__capiHotkeyChat) return;
  window.__capiHotkeyChat = true;
  let binding = null;
  const carregar = () => CapiShortcuts.loadShortcuts().then((m) => { binding = m.toggleAssistant; });
  carregar();
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c[CapiShortcuts.STORAGE_KEY]) carregar(); });
  window.addEventListener('keydown', (e) => {
    if (!binding || e.repeat || !CapiShortcuts.matchesEvent(e, binding)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    chrome.runtime.sendMessage({ type: 'TOGGLE_SIDEPANEL' }, (res) => {
      void chrome.runtime.lastError;
      if (res?.ok) return;
      // O Chrome recusou o painel nativo (ex.: janela de app/PWA): usa o chat flutuante da página.
      if (window === window.top) globalThis.capiToggle?.();
      else window.top.postMessage({ __capiShortcutAction: 'toggleAssistant' }, '*');
    });
  }, true);
})();

(() => {
  if (window !== window.top || window.__capiFloat) return;
  window.__capiFloat = true;

  const FALAS = {
    msg: (n, onde) => `Ei, humano! ${n} mensagem(ns) nova(s) em ${onde}. Vai ler antes que a chefia pergunte 👀`,
    update: (v) => `Saiu a versão ${v}. Me atualiza, vai? Tô me sentindo ultrapassada 🦫`
  };

  const TAM = 64; // antes 54px — "ícones pequenos demais"
  const host = document.createElement('div');
  host.style.display = 'none';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    button.bola{all:initial;cursor:pointer;position:fixed;left:14px;bottom:14px;z-index:2147483646}
    img{width:${TAM}px;height:${TAM}px;border-radius:50%;object-fit:contain;background:#fff;box-shadow:0 4px 14px #0006;display:block;pointer-events:none;-webkit-user-drag:none;user-select:none}
    #b{position:fixed;left:14px;bottom:${TAM + 24}px;z-index:2147483646;max-width:240px;background:#fff;color:#0f172a;border:2px solid #3d5a80;border-radius:14px 14px 14px 2px;padding:10px 12px;font:600 13px/1.4 system-ui,sans-serif;box-shadow:0 6px 20px #0004;cursor:pointer}
    #b[hidden]{display:none}
    #mini{position:fixed;left:14px;bottom:${TAM + 24}px;z-index:2147483647;width:260px;max-width:calc(100vw - 28px);background:#fff;color:#0f172a;border:2px solid #3d5a80;border-radius:14px 14px 14px 2px;box-shadow:0 10px 30px #0006;font:13px/1.4 system-ui,sans-serif;overflow:hidden}
    #mini[hidden]{display:none}
    #mini-resp{padding:10px 12px;max-height:180px;overflow:auto;white-space:pre-wrap;border-bottom:1px solid #e5e7eb}
    #mini-resp:empty{display:none}
    #mini-form{display:flex;gap:6px;padding:8px}
    #mini-form input{flex:1;min-width:0;border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;font:inherit}
    #mini-form button{all:initial;cursor:pointer;background:#3d5a80;color:#fff;border-radius:8px;padding:7px 10px;font:600 12px system-ui,sans-serif}
    #mini-form button:disabled{opacity:.6;cursor:default}
    #mini-dica{padding:4px 12px 8px;color:#64748b;font-size:10.5px}
  </style>
  <div id="b" role="status" hidden></div>
  <div id="mini" hidden>
    <div id="mini-resp"></div>
    <form id="mini-form">
      <input id="mini-q" placeholder="Pergunte ou peça algo rápido…" autocomplete="off">
      <button type="submit">Enviar</button>
    </form>
    <div id="mini-dica">Duplo clique na Capi abre o chat completo</div>
  </div>
  <button class="bola" title="Capi Flutuante" aria-label="Capi Flutuante"><img alt=""></button>`;

  const balao = root.getElementById('b');
  const img = root.querySelector('img');
  const mini = root.getElementById('mini');
  const miniResp = root.getElementById('mini-resp');
  const miniForm = root.getElementById('mini-form');
  const miniInput = root.getElementById('mini-q');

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
  let souAAbaEscolhida = false; // só a aba "escolhida" pelo background mostra a bolinha agora
  const atualizarVisibilidade = () => {
    host.style.display = (bolinhaPermitida(prefsAtual) && souAAbaEscolhida) ? '' : 'none';
  };
  const falar = (t) => {
  if (prefsAtual.falar === false) return; // Capi muda
  if (!souAAbaEscolhida) return; // somente a aba/janela focada fala
  if (prefsAtual.baloes === false || !bolinhaPermitida(prefsAtual)) {
    if (window === window.top && !document.hidden) chrome.runtime.sendMessage({ type: 'CAPI_FALAR', texto: t });
    return;
  }
  balao.textContent = t;
  balao.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { balao.hidden = true; }, 12000);
};

  let sistemasHosts = []; // hosts de SADE/SISCOP que o Capi já aprendeu (capi_sistemas)

  // 'sempre' | 'policia' (só nos sites do CopHub/Copycom/SANA, SADE e SISCOP) | 'nunca' (padrão).
  function bolinhaPermitida(prefs) {
    const modo = prefs?.bolinha || 'nunca'; // instalação nova = invisível até o usuário ativar
    if (modo === 'nunca') return false;
    if (modo === 'sempre') return true;
    if (falaDoSite()) return true; // sites que têm fala da Capi (agar.io, tiktok, reddit...) também mostram a bolinha
    const policiais = new Set([...(CAPI_CONFIG.HUB_HOSTS || []), ...sistemasHosts, 'teams.microsoft.com', 'teams.cloud.microsoft', 'teams.live.com']);
    try {
      const sadeHost = CAPI_CONFIG.SITES?.sade?.url ? new URL(CAPI_CONFIG.SITES.sade.url).hostname : '';
      if (sadeHost) policiais.add(sadeHost);
    } catch (_) {}
    return policiais.has(location.hostname);
  }

  const bola = root.querySelector('button.bola');
  let arrasto = null, moveu = false;
  const posicionar = (x, y) => {
    x = Math.min(Math.max(x, 4), innerWidth - (TAM + 6));
    y = Math.min(Math.max(y, 4), innerHeight - (TAM + 6));
    Object.assign(bola.style, { left: `${x}px`, top: `${y}px`, bottom: 'auto' });
    const ladoEsq = `${Math.min(x, innerWidth - 270)}px`;
    const debaixo = `${innerHeight - y + 8}px`;
    Object.assign(balao.style, { left: ladoEsq, bottom: debaixo });
    Object.assign(mini.style, { left: ladoEsq, bottom: debaixo });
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

  // Clique único x duplo clique: o Chrome não distingue isso sozinho pra nós aqui —
  // esperamos uma janela curta pra ver se chega um segundo clique.
  let timerClique = null;
  const JANELA_DUPLO_CLIQUE = 320;

  bola.onpointerup = () => {
    arrasto = null;
    const r = bola.getBoundingClientRect();
    if (moveu) chrome.storage.local.set({ capi_pos: { x: r.left, y: r.top } });
  };

  // Usa o "click" do navegador (e.detail = 1º, 2º clique...) em vez de medir tempo no pointerup:
  // é bem mais confiável com setPointerCapture e em páginas pesadas.
  // Antes de levar o operador ao Teams (suporte), pergunta se ele quer ir.
  function perguntarSuporte(a) {
    const box = document.createElement('div');
    box.style.cssText = 'margin-top:8px;display:flex;gap:6px;align-items:center;flex-wrap:wrap';
    const q = document.createElement('span');
    q.textContent = 'Quer que eu te leve para o chat de suporte no Teams?';
    const mk = (txt, fn) => { const b = document.createElement('button'); b.textContent = txt; b.style.cssText = 'cursor:pointer;padding:3px 10px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit'; b.onclick = fn; return b; };
    const sim = mk('Sim', () => { box.remove(); chrome.runtime.sendMessage({ type: 'CAPI_RUN_ACTION', name: a.name, args: { ...(a.args || {}), confirmado: true } }, () => void chrome.runtime.lastError); });
    const nao = mk('Agora não', () => box.remove());
    box.append(q, sim, nao);
    miniResp.append(box);
  }

  function abrirChatCompleto() {
    fecharMini();
    balao.hidden = true;
    chrome.runtime.sendMessage({ type: 'TOGGLE_SIDEPANEL' }, (res) => {
      void chrome.runtime.lastError;
      if (!res?.ok) globalThis.capiToggle?.(); // painel nativo recusou: chat flutuante da própria página
    });
  }
  bola.onclick = (e) => {
    if (moveu) { moveu = false; return; } // foi um arrasto, não um clique
    clearTimeout(timerClique);
    if (e.detail >= 2) { abrirChatCompleto(); return; } // duplo clique: chat completo
    timerClique = setTimeout(abrirMini, JANELA_DUPLO_CLIQUE); // clique único: mini-chat
  };
  bola.onpointercancel = () => { arrasto = null; };
  bola.ondragstart = (e) => e.preventDefault();

  function abrirMini() {
    balao.hidden = true;
    mini.hidden = !mini.hidden;
    if (!mini.hidden) setTimeout(() => miniInput.focus(), 10);
  }
  function fecharMini() { mini.hidden = true; }
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'CLOSE_FLOATING') { fecharMini(); balao.hidden = true; }
  });
  bola.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') abrirMini(); };
  document.addEventListener('pointerdown', (e) => {
    if (!mini.hidden && e.composedPath && !e.composedPath().includes(bola) && !e.composedPath().includes(mini)) fecharMini();
  });

  // Mini-chat: manda UMA pergunta (sem o histórico da conversa — é pra ser rápido),
  // mostra a resposta ali mesmo, e executa as ações que a Capi pedir, como no painel lateral.
  miniForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const texto = miniInput.value.trim();
    if (!texto) return;
    miniInput.value = '';
    miniInput.disabled = true;
    miniResp.textContent = '🦫 …';
    chrome.runtime.sendMessage({ type: 'CAPI_CHAT_MESSAGE', text: texto }, (res) => {
      miniInput.disabled = false;
      miniInput.focus();
      if (!res || !res.ok) { miniResp.textContent = `Não consegui responder (${res?.error || 'erro'}). Abra o chat completo (duplo clique).`; return; }
      miniResp.textContent = res.reply || '…';
      (res.actions || []).forEach((a) => {
        const args = a.args || {};
        if (a.name === 'colar_texto_capi') {
          // Mesma preferência "SADE + descrição" x "só a descrição" escolhida no painel lateral.
          chrome.storage.local.get('capi_colar_modo', ({ capi_colar_modo }) => {
            chrome.runtime.sendMessage({ type: 'CAPI_RUN_ACTION', name: a.name, args: { ...args, somenteTexto: capi_colar_modo === 'so-texto' } }, () => {});
          });
          return;
        }
        chrome.runtime.sendMessage({ type: 'CAPI_RUN_ACTION', name: a.name, args }, (r) => {
          // Ações que mexem em dados (ex.: publicar no SANA) só rodam com o "Sim" no chat completo.
          if (r && r.precisaConfirmar) {
            if (a.name === 'open_teams_chat') { perguntarSuporte(a); return; }
            miniResp.textContent += `\n\n⚠ ${r.error} Abra o chat completo (duplo clique na Capi).`;
          }
          else if (r && r.ok === false && r.error) miniResp.textContent += `\n\n⚠ ${r.error}`;
          else if (r && r.ok && r.note) miniResp.textContent += `\n\n${r.note}`;
        });
      });
    });
  });

  // Falas por site publicadas no CopHub (capi-falas.json). Valor = texto ou lista de textos (sorteia uma).
  let falasAtual = null;
  let jaFalouSite = false;
  function falaDoSite(falas = falasAtual) {
    const sites = falas?.sites || {};
    const h = location.hostname.replace(/^www\./, '');
    const dom = Object.keys(sites).find((d) => h === d || h.endsWith(`.${d}`));
    if (!dom) return null;
    const v = sites[dom];
    return Array.isArray(v) ? v[Math.floor(Math.random() * v.length)] : v;
  }
  function tentarFalarDoSite() {
    if (jaFalouSite || document.hidden) return;
    const t = falaDoSite();
    if (t) { jaFalouSite = true; falar(t); }
  }
  balao.onclick = abrirMini;
  setTimeout(tentarFalarDoSite, 2000);

  const naoLidas = (inbox = []) => {
    const n = inbox.filter((m) => !m.read);
    if (n.length) falar(FALAS.msg(n.length, n[0].sourceLabel || 'Teams'));
  };
  chrome.storage.local.get(['capi_inbox', 'capi_icon', 'capi_new_version', 'capi_pos', 'capi_falas', 'capi_prefs', 'capi_sistemas'], (d) => {
    sistemasHosts = Object.keys(d.capi_sistemas || {});
    falasAtual = d.capi_falas || null;
    prefsAtual = d.capi_prefs || {};
    img.src = resolverIcone(d.capi_icon);
    document.documentElement.appendChild(host);
    atualizarVisibilidade(); // provisório — a resposta do background (abaixo) decide de vez
    if (d.capi_new_version) falar(FALAS.update(d.capi_new_version));
    else naoLidas(d.capi_inbox);
    if (d.capi_pos) posicionar(d.capi_pos.x, d.capi_pos.y);
    tentarFalarDoSite();
  });
  chrome.storage.onChanged.addListener((c) => {
    if (c.capi_prefs) { prefsAtual = c.capi_prefs.newValue || {}; atualizarVisibilidade(); }
    if (c.capi_falas) { falasAtual = c.capi_falas.newValue || null; atualizarVisibilidade(); tentarFalarDoSite(); }
    if (c.capi_icon) img.src = resolverIcone(c.capi_icon.newValue);
    if (c.capi_pos?.newValue && !arrasto) posicionar(c.capi_pos.newValue.x, c.capi_pos.newValue.y);
    if (document.visibilityState !== 'visible') return;
    if (c.capi_inbox && (c.capi_inbox.newValue?.length || 0) && c.capi_inbox.newValue[0].id !== c.capi_inbox.oldValue?.[0]?.id) naoLidas(c.capi_inbox.newValue);
    if (c.capi_new_version?.newValue) falar(FALAS.update(c.capi_new_version.newValue));
  });

  // A bolinha SEGUE o usuário: só aparece na aba que ele está vendo, na janela em foco. O background decide
  // (sem guardar estado, então nada se perde quando o service worker dorme) e é perguntado sempre que
  // esta aba carrega, volta a ficar visível ou ganha o foco; ele também avisa quando o usuário troca de aba/janela.
  let seqPergunta = 0;

function perguntarSeSouEu() {
  const seq = ++seqPergunta;
  if (document.visibilityState !== 'visible') {
    souAAbaEscolhida = false;
    atualizarVisibilidade();
    mini.hidden = true;
    balao.hidden = true;
    return;
  }
  try {
    chrome.runtime.sendMessage({ type: 'CAPI_FLOAT_READY' }, (res) => {
      void chrome.runtime.lastError;
      if (seq !== seqPergunta) return; // chegou resposta velha depois de outra troca de foco
      souAAbaEscolhida = Boolean(res?.mostrar);
      atualizarVisibilidade();
      if (!souAAbaEscolhida) { mini.hidden = true; balao.hidden = true; }
      else tentarFalarDoSite();
    });
  } catch (_) {}
}

perguntarSeSouEu();
document.addEventListener('visibilitychange', perguntarSeSouEu);
window.addEventListener('focus', perguntarSeSouEu);
window.addEventListener('resize', () => {
  if (!souAAbaEscolhida) return;
  const r = bola.getBoundingClientRect();
  if (r.width) posicionar(r.left, r.top);
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'CAPI_BOLINHA_MOSTRAR') {
    seqPergunta++;
    souAAbaEscolhida = document.visibilityState === 'visible';
    atualizarVisibilidade();
    if (souAAbaEscolhida) tentarFalarDoSite();
  }
  if (msg?.type === 'CAPI_BOLINHA_ESCONDER') {
    seqPergunta++;
    souAAbaEscolhida = false;
    atualizarVisibilidade();
    mini.hidden = true;
    balao.hidden = true;
  }
});
})();
