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
// - Visível por padrão; o usuário oculta em Preferências, no painel lateral.
// - Arraste, carinho (passe o mouse de um lado ao outro) e botão direito: menu.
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
    msg: (n, onde) => `Ei, humano! ${n} mensagem(ns) nova(s) em ${onde}. Vai ler antes que a chefia pergunte 👀`
  };

  const TAM = 64; // antes 54px — "ícones pequenos demais"
  const host = document.createElement('div');
  let tremor; // treme e pula enquanto o PABX estiver indisponível
  const tremer = (p) => { tremor?.cancel(); if (p?.perdida) tremor = host.animate({ translate: ['0 0', '-6px -14px', '6px 0', '0 0'] }, { duration: 500, iterations: Infinity }); };
  chrome.storage.local.get('capi_pabx', (d) => tremer(d.capi_pabx));
  chrome.storage.onChanged.addListener((c) => { if (c.capi_pabx) tremer(c.capi_pabx.newValue); });
  host.style.display = 'none';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    button.bola{all:initial;cursor:pointer;position:fixed;left:14px;bottom:14px;z-index:2147483646}
    img{width:100%;height:100%;object-fit:contain;display:block;filter:drop-shadow(0 4px 5px #0007);pointer-events:none;-webkit-user-drag:none;user-select:none}
    button.bola{width:${TAM}px;height:${TAM}px}
    button.bola:focus-visible{outline:2px solid #e0a93b;outline-offset:2px;border-radius:12px}
    .vira,.corpo{display:block;width:100%;height:100%;position:relative;transform-origin:50% 100%}
    .vira.virada{transform:scaleX(-1)}
    .corpo{animation:respira 3.4s ease-in-out infinite;transition:rotate .15s}
    .bola:hover .corpo{rotate:-5deg}
    .olho{position:absolute;width:8%;height:8%;top:38%;border-radius:50%;background:#c28a55;border-bottom:2px solid #3b2314;transform:scaleY(0)}
    .padrao .olho{animation:pisca 5s infinite}
    .fala .corpo{animation:fala .42s ease-in-out infinite}
    .pensa .corpo{animation:pensa 1.1s ease-in-out infinite}
    .arrasta .corpo{animation:none;scale:.94 1.08;transform-origin:50% 10%}
    .cai .corpo{animation:cai .5s ease-out}
    .feliz .corpo{animation:feliz .6s ease 2}
    .dorme .corpo{animation:respira 6s ease-in-out infinite;rotate:8deg}
    .padrao.dorme .olho{animation:none;transform:none}
    .efeito{position:fixed;z-index:2147483647;pointer-events:none;font:18px system-ui;animation:sobe 1.4s ease-out forwards}
    #menu{position:fixed;z-index:2147483647;display:grid;min-width:170px;padding:5px;background:#fff;border:2px solid #3d5a80;border-radius:12px;box-shadow:0 8px 24px #0005}
    #menu[hidden]{display:none}
    #menu button{all:initial;cursor:pointer;padding:7px 10px;border-radius:7px;font:600 13px system-ui,sans-serif;color:#0f172a}
    #menu button:hover,#menu button:focus-visible{background:#e8eef7}
    @keyframes respira{50%{transform:scale(1.02,1.045)}}
    @keyframes pisca{0%,93%,100%{transform:scaleY(0)}95%,97%{transform:scaleY(1)}}
    @keyframes fala{50%{transform:translateY(-5px) rotate(3deg)}}
    @keyframes pensa{25%{transform:rotate(-6deg)}75%{transform:rotate(6deg)}}
    @keyframes cai{30%{transform:scale(1.2,.8)}60%{transform:scale(.92,1.1)}}
    @keyframes feliz{40%{transform:translateY(-14px) scale(.95,1.08)}70%{transform:scale(1.1,.9)}}
    @keyframes sobe{to{transform:translateY(-55px);opacity:0}}
    @media (prefers-reduced-motion:reduce){.corpo,.olho,.efeito{animation:none!important}}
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
  <button class="bola" title="Capi Flutuante" aria-label="Capi Flutuante"><span class="vira"><span class="corpo"><img alt=""><i class="olho" style="left:29%"></i><i class="olho" style="left:52%"></i></span></span></button>
  `;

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
  mostrarBalao(t);
};

  // Mostra a fala na própria Capi: no mini-chat, se ele estiver aberto; senão, no balãozinho.
  function mostrarBalao(texto, { abrirUrl, acaoLabel, duracaoMs = 12000, persistente } = {}) {
    const alvo = mini.hidden ? balao : miniResp;
    alvo.textContent = texto;
    if (/^https?:\/\//i.test(abrirUrl || '')) {
      const link = document.createElement('a');
      Object.assign(link, { href: abrirUrl, target: '_blank', rel: 'noopener', textContent: acaoLabel || 'Abrir' });
      link.style.cssText = 'display:block;margin-top:6px;color:#3d5a80';
      link.onclick = (e) => e.stopPropagation();
      alvo.append(link);
    }
    acordar();
    estado('fala', 3500);
    clearTimeout(timer);
    if (alvo !== balao) return;
    const barra = document.createElement('div');
    barra.style.cssText = 'display:flex;gap:6px;justify-content:flex-end;margin-top:6px';
    const botao = (rotulo, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = rotulo;
      b.style.cssText = 'cursor:pointer;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#3d5a80;font:600 11px system-ui;padding:3px 8px';
      b.onclick = (e) => { e.stopPropagation(); balao.hidden = true; fn?.(); };
      barra.append(b);
    };
    botao('⏰ Lembrar em 10 min', () => lembrar(String(texto).slice(0, 200), 10));
    botao('✕');
    balao.append(barra);
    balao.onmouseenter = () => clearTimeout(timer);
    balao.onmouseleave = () => { if (!persistente) timer = setTimeout(() => { balao.hidden = true; }, 4000); };
    balao.hidden = false;
    if (!persistente) timer = setTimeout(() => { balao.hidden = true; }, duracaoMs);
  }

  // O background entrega aqui as falas (links, Teams, pausas, avisos). Responder ok evita a notificação do Windows.
  chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
    if (msg?.type !== 'CAPI_BALAO_FALAR') return;
    const pode = host.isConnected && document.visibilityState === 'visible'
      && prefsAtual.baloes !== false && bolinhaPermitida(prefsAtual);
    if (pode) {
      souAAbaEscolhida = true; // o background só envia para a aba focada
      atualizarVisibilidade();
      mostrarBalao(String(msg.texto || ''), msg);
    }
    responder({ ok: pode, canal: 'balao' });
  });

  let sistemasHosts = []; // hosts de SADE/SISCOP que o Capi já aprendeu (capi_sistemas)

  // 'sempre' (padrão) | 'policia' (CopHub/Copycom/SANA, SADE e SISCOP) | 'nunca'.
  let escondida = false; // "Esconder nesta aba": vale até recarregar
  function bolinhaPermitida(prefs) {
    if (escondida) return false;
    const modo = prefs?.bolinha || 'sempre'; // visível até o usuário ocultar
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
    // Perto do topo, balão e mini-chat abrem para baixo; na metade esquerda, ela se vira para o centro.
    if (y < 240) for (const el of [balao, mini]) Object.assign(el.style, { bottom: 'auto', top: `${y + TAM + 8}px` });
    else balao.style.top = mini.style.top = 'auto';
    vira.classList.toggle('virada', x < innerWidth / 2);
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
    if (!moveu) { estado('arrasta'); menu.hidden = true; }
    moveu = true;
    corpo.style.rotate = `${Math.max(-28, Math.min(28, -e.movementX * 2))}deg`; // balança com o puxão
    posicionar(e.clientX - arrasto.dx, e.clientY - arrasto.dy);
  };

  // ---- Humor e interações ----------------------------------------------------
  const corpo = root.querySelector('.corpo');
  const vira = root.querySelector('.vira');
  const menu = globalThis.capiRadial(root, root.querySelector('button.bola'));
  const ESTADOS = ['fala', 'pensa', 'arrasta', 'cai', 'feliz', 'dorme'];
  let timerEstado, timerSono, carinho = 0, ultimoLado = 0;
  function estado(nome, ms) {
    clearTimeout(timerEstado);
    bola.classList.remove(...ESTADOS);
    if (nome) bola.classList.add(nome);
    if (ms) timerEstado = setTimeout(() => bola.classList.remove(nome), ms);
  }
  function soltar() { corpo.style.rotate = ''; bola.classList.remove('arrasta'); }
  function acordar() {
    clearTimeout(timerSono);
    if (bola.classList.contains('dorme')) estado('');
    timerSono = setTimeout(() => { estado('dorme'); efeito('💤'); }, 120000);
  }
  function efeito(emoji) {
    const r = bola.getBoundingClientRect();
    if (!r.width) return;
    const e = document.createElement('span');
    e.className = 'efeito';
    e.textContent = emoji;
    Object.assign(e.style, { left: `${r.left + Math.random() * (TAM - 20)}px`, top: `${r.top}px` });
    root.append(e);
    setTimeout(() => e.remove(), 1400);
  }
  function mimo(emoji, frase) {
    acordar();
    estado('feliz', 1200);
    [0, 180, 360].forEach((t) => setTimeout(() => efeito(emoji), t));
    if (frase) { balao.textContent = frase; balao.hidden = false; clearTimeout(timer); timer = setTimeout(() => { balao.hidden = true; }, 4000); }
  }
  bola.addEventListener('pointerenter', acordar);
  bola.addEventListener('pointerleave', () => { carinho = 0; });
  bola.addEventListener('pointermove', (e) => { // carinho: vai e vem sobre ela
    if (arrasto || Math.abs(e.movementX) < 2) return;
    const lado = Math.sign(e.movementX);
    if (lado !== ultimoLado) { ultimoLado = lado; if (++carinho >= 6) { carinho = 0; mimo('❤️'); } }
  });
  const acao = (name, args = {}) => {
    mostrarBalao('Um instante… 🦫', { persistente: true });
    chrome.runtime.sendMessage({ type: 'CAPI_RUN_ACTION', name, args }, (r) => {
      const erro = chrome.runtime.lastError?.message || (!r?.ok && (r?.error || 'Não consegui fazer isso.'));
      mostrarBalao(erro || r.note || 'Feito! ✅', { duracaoMs: 20000 });
    });
  };
  const lembrar = (texto, min, confirmacao) => chrome.runtime.sendMessage({ type: 'CAPI_LEMBRETE_CRIAR', texto, min }, (r) =>
    mostrarBalao(r?.ok ? (confirmacao || `Combinado! Em ${min} min eu aviso: ${texto} ⏰`) : (r?.error || 'Não consegui criar o lembrete.'), { duracaoMs: 6000 }));
  const lembretePersonalizado = () => menu.formulario('Me avise sobre…', [
    { n: 'texto', placeholder: 'ex.: retornar a ligação' },
    { n: 'n', type: 'number', placeholder: 'daqui quanto?', value: '10' },
    { n: 'un', opcoes: [['1', 'minutos'], ['60', 'horas']] }
  ], (v) => lembrar(v.texto, Number(v.n) * Number(v.un)));
  const meusLembretes = () => chrome.runtime.sendMessage({ type: 'CAPI_LEMBRETE_LISTAR' }, (r) => {
    const itens = Object.entries(r?.lista || {}).sort((a, b) => a[1].quando - b[1].quando).slice(0, 6);
    if (!itens.length) return mostrarBalao('Nenhum lembrete marcado. 🌿', { duracaoMs: 5000 });
    menu.abrir(itens.map(([id, l]) => ({
      r: `🗑️ ${new Date(l.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} ${l.texto.slice(0, 22)}`,
      fn: () => chrome.runtime.sendMessage({ type: 'CAPI_LEMBRETE_APAGAR', id }, () => mostrarBalao('Lembrete apagado.', { duracaoMs: 4000 }))
    })));
  });
  const sortear = (l) => l[Math.floor(Math.random() * l.length)];
  const dizer = (t) => mostrarBalao(t, { duracaoMs: 12000 });
  const comEquipe = (fn) => chrome.runtime.sendMessage({ type: 'CAPI_EQUIPE_LISTA' }, (r) => {
    void chrome.runtime.lastError;
    if (!r?.pessoas?.length) return dizer('Não consegui ver a equipe. Confira se o Teams está conectado com o seu e-mail cadastrado. 🦫');
    fn(r.pessoas);
  });
  const nomeCurto = (p) => p.apelido || p.nome.split(' ').slice(0, 2).join(' ');
  const contatos = (l) => l.filter((p) => p.email).map((p) => [p.email, `${nomeCurto(p)} · ${p.cargo}`]);
  const mensagemPara = () => comEquipe((l) => menu.formulario('💌 Mensagem no Teams', [
    { n: 'email', opcoes: contatos(l) },
    { n: 'modelo', opcoes: [['', '✏️ Escrever a minha'], ['Oi! Pode me ajudar rapidinho?', '🙋 Pedir ajuda'], ['Oi! Consegue trocar um turno comigo? Te passo os detalhes.', '🔁 Trocar turno'], ['Bora uma pausa? ☕', '☕ Chamar para a pausa'], ['Parabéns! 🎉 Muitas felicidades!', '🎂 Dar parabéns'], ['Obrigado(a) pela força no plantão! 🦫', '💚 Agradecer']] },
    { n: 'texto', placeholder: 'sua mensagem (opcional com modelo)', opcional: true }
  ], (v) => {
    const mensagem = [v.modelo, v.texto].filter(Boolean).join(' ');
    if (!mensagem) return dizer('Escreva algo ou escolha um modelo. 🦫');
    const p = l.find((x) => x.email === v.email);
    acao('open_teams_chat', { para: p.nome, mensagem, confirmado: true });
  }));
  const quemE = () => comEquipe((l) => menu.formulario('🔎 Quem é?', [{ n: 'i', opcoes: l.map((p, i) => [i, nomeCurto(p)]) }], (v) => {
    const p = l[v.i];
    dizer(`${p.nome}: ${p.cargo}${p.turno ? `, turno ${p.turno}` : ''}. ${p.curiosidades.length ? sortear(p.curiosidades) : 'Ainda não sei curiosidades dessa pessoa.'}`);
  }));
  const curiosidade = () => comEquipe((l) => {
    const p = sortear(l.filter((x) => x.curiosidades.length));
    dizer(p ? `Você sabia? Sobre ${nomeCurto(p)}: ${sortear(p.curiosidades)}` : 'Ainda não tenho curiosidades. 🌿');
  });
  const aniversarios = () => comEquipe((l) => {
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const prox = l.flatMap((p) => {
      const [d, m] = String(p.aniversario).split('-').map(Number);
      if (!d || !m) return [];
      const q = new Date(hoje.getFullYear(), m - 1, d);
      if (q < hoje) q.setFullYear(q.getFullYear() + 1);
      return [{ p, q }];
    }).sort((a, b) => a.q - b.q).slice(0, 3);
    dizer(prox.length ? `🎂 ${prox.map(({ p, q }) => `${nomeCurto(p)} (${q.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })})`).join(', ')}` : 'Nenhum aniversário cadastrado ainda. 🎈');
  });
  const FRASES = ['Uma ligação de cada vez. Você dá conta. 🦫', 'Calma na voz, capricho no endereço. 📍', 'Capivara não se estressa: ela respira e confere o SADE. 🌿', 'Ombros soltos, água por perto e bora. 💧', 'Do outro lado da linha tem alguém contando com você. 💚'];
  const opcoes = () => [
    { r: '👥 Equipe', sub: [
      { r: '💌 Mandar mensagem', fn: mensagemPara },
      { r: '🔎 Quem é?', fn: quemE },
      { r: '🎲 Curiosidade', fn: curiosidade },
      { r: '🎂 Aniversários', fn: aniversarios }
    ] },
    { r: '💬 Conversar', sub: [
      { r: '⚡ Perguntar rápido', fn: () => abrirMini() },
      { r: '🗂️ Chat completo', fn: () => abrirChatCompleto() },
      { r: '🆘 Suporte no Teams', fn: () => acao('open_teams_chat', { tipo: 'suporte', confirmado: true }) }
    ] },
    { r: '⏰ Me avise', sub: [
      { r: '✏️ Sobre algo…', fn: lembretePersonalizado },
      { r: '🔔 Me chame em 10 min', fn: () => lembrar('Ei! Você pediu para eu te chamar. 🦫', 10, 'Combinado! Te chamo daqui 10 minutos. 🔔') },
      { r: '📋 Meus lembretes', fn: meusLembretes }
    ] },
    { r: '🏠 CopHub', sub: [
      { r: '🏠 Início', fn: () => acao('open_site', { site: 'hub' }) },
      { r: '📝 Copycom', fn: () => acao('open_site', { site: 'copycom' }) },
      { r: '🔎 Buscar no Copycom', fn: () => menu.formulario('Buscar no Copycom', [{ n: 'query', placeholder: 'termo' }], (v) => acao('search_copycom', v)) },
      { r: '🎯 Abrir categoria', fn: () => menu.formulario('Categoria do Copycom', [{ n: 'categoria', placeholder: 'nome da categoria' }], (v) => acao('open_copycom', v)) },
      { r: '📚 SANA', fn: () => acao('open_site', { site: 'sana' }) },
    ] },
    { r: '🖥️ Sistemas', sub: [
      { r: '🚓 SADE', fn: () => acao('open_site', { site: 'sade' }) },
      { r: '📋 Colar no SADE', fn: () => acao('paste_to_sade') },
      { r: '🗺️ SISCOP', fn: () => acao('open_site', { site: 'siscop' }) },
      { r: '📞 PABX', fn: () => acao('open_site', { site: 'pabx' }) },
      { r: '👥 Teams', fn: () => acao('open_site', { site: 'teams' }) },
      { r: '🧘 Pausas', fn: () => acao('open_site', { site: 'pausas' }) }
    ] },
    { r: '🦫 Capi', sub: [
      { r: '🌿 Dar capim', fn: () => mimo('🌿', 'Nhac! Capim fresquinho. Obrigada! 🦫') },
      { r: '❤️ Carinho', fn: () => mimo('❤️', 'Assim eu até atendo o 190 sorrindo.') },
      { r: '🍀 Frase do plantão', fn: () => mimo('🍀', sortear(FRASES)) },
      { r: '💧 Lembrar da água', fn: () => lembrar('Hora da água! 💧', 60, 'Daqui 1 hora eu lembro você de beber água. 💧') },
      { r: '🔄 Atualização', fn: () => acao('check_update') },
      { r: '🙈 Esconder aqui', fn: () => { escondida = true; atualizarVisibilidade(); } }
    ] }
  ];
  bola.oncontextmenu = (e) => {
    e.preventDefault();
    acordar();
    mini.hidden = balao.hidden = true;
    menu.abrir(opcoes());
  };
  document.addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(host)) menu.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { menu.hidden = true; fecharMini(); } });
  function trocarIcone(val) {
    img.src = resolverIcone(val);
    bola.classList.toggle('padrao', !val || /icons\/capi-/.test(val)); // piscar só nos desenhos da própria Capi
  }
  acordar();

  // Clique único x duplo clique: o Chrome não distingue isso sozinho pra nós aqui —
  // esperamos uma janela curta pra ver se chega um segundo clique.
  let timerClique = null;
  const JANELA_DUPLO_CLIQUE = 320;

  bola.onpointerup = () => {
    arrasto = null;
    soltar();
    if (moveu) estado('cai', 500);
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
    q.textContent = a.args?.para ? `Abrir o chat do Teams com ${a.args.para}?${a.args.mensagem ? ` Mensagem: "${a.args.mensagem}"` : ''}` : 'Quer que eu te leve para o chat de suporte no Teams?';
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
  bola.onpointercancel = () => { arrasto = null; soltar(); };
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
  bola.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirMini(); } };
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
    estado('pensa');
    chrome.runtime.sendMessage({ type: 'CAPI_CHAT_MESSAGE', text: texto }, (res) => {
      miniInput.disabled = false;
      miniInput.focus();
      estado(res?.ok ? 'fala' : '', 2500);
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
  function falaDoSite(falas = falasAtual) {
    const sites = falas?.sites || {};
    const h = location.hostname.replace(/^www\./, '');
    const dom = Object.keys(sites).find((d) => h === d || h.endsWith(`.${d}`));
    if (!dom) return null;
    const v = sites[dom];
    return Array.isArray(v) ? v[Math.floor(Math.random() * v.length)] : v;
  }
  balao.onclick = abrirMini;

  const naoLidas = (inbox = []) => {
    const n = inbox.filter((m) => !m.read);
    if (n.length) falar(FALAS.msg(n.length, n[0].sourceLabel || 'Teams'));
  };
  chrome.storage.local.get(['capi_inbox', 'capi_icon', 'capi_pos', 'capi_falas', 'capi_prefs', 'capi_sistemas'], (d) => {
    sistemasHosts = Object.keys(d.capi_sistemas || {});
    falasAtual = d.capi_falas || null;
    prefsAtual = d.capi_prefs || {};
    trocarIcone(d.capi_icon);
    document.documentElement.appendChild(host);
    atualizarVisibilidade(); // provisório — a resposta do background (abaixo) decide de vez
    naoLidas(d.capi_inbox);
    if (d.capi_pos) posicionar(d.capi_pos.x, d.capi_pos.y);
   
  });
  chrome.storage.onChanged.addListener((c) => {
    if (c.capi_prefs) { prefsAtual = c.capi_prefs.newValue || {}; atualizarVisibilidade(); }
    if (c.capi_falas) { falasAtual = c.capi_falas.newValue || null; atualizarVisibilidade(); }
    if (c.capi_icon) trocarIcone(c.capi_icon.newValue);
    if (c.capi_pos?.newValue && !arrasto) posicionar(c.capi_pos.newValue.x, c.capi_pos.newValue.y);
    if (document.visibilityState !== 'visible') return;
    if (c.capi_inbox && (c.capi_inbox.newValue?.length || 0) && c.capi_inbox.newValue[0].id !== c.capi_inbox.oldValue?.[0]?.id) naoLidas(c.capi_inbox.newValue);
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
