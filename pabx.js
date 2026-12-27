// Capi no PABX (painel do agente): acompanha o estado do operador e dá atalhos de atendimento.
(() => {
  if (window.__capiPabx) return;
  window.__capiPabx = true;

  let teclas = {};
  const carregar = () => capiLoadShortcuts().then((m) => { teclas = m; });
  carregar();
  chrome.storage.onChanged.addListener((c) => { if (c.capi_shortcuts_v1) carregar(); });
  const acaoDaTecla = (e) => Object.keys(teclas).find((id) => id.startsWith('pabx') && capiMatchesEvent(e, teclas[id]));
  const enviar = (msg) => { try { chrome.runtime.sendMessage(msg, () => void chrome.runtime.lastError); } catch (_) {} };

  // Fora do PABX: repassa os atalhos e mantém o alerta de INDISPONÍVEL preso na tela.
  if (location.hostname !== 'pabxip.copom.pmpr.parana') {
    let pabx, faixa;
    const pintar = (v) => {
      pabx = v;
      if (window !== top) return;
      if (!v?.perdida) { faixa?.remove(); faixa = null; return; }
      if (faixa?.isConnected) return;
      faixa = document.createElement('div');
      const r = faixa.attachShadow({ mode: 'open' });
      r.innerHTML = `<style>div{position:fixed;right:16px;bottom:120px;z-index:2147483647;font:700 14px system-ui;color:#fff;background:#dc2626;border-radius:12px;padding:12px;box-shadow:0 6px 24px #0007;animation:p 1s infinite}
        span{display:inline-block;font-size:30px;vertical-align:middle;animation:j .5s infinite}button{display:block;margin-top:8px;cursor:pointer}
        @keyframes p{50%{background:#7f1d1d}}@keyframes j{50%{transform:translateY(-9px) rotate(9deg)}}</style>
        <div role="alert"><span>🦫</span> Você está INDISPONÍVEL no PABX!<button>Voltar a ficar disponível</button></div>`;
      r.querySelector('button').onclick = () => enviar({ type: 'CAPI_PABX_ACAO', acao: 'pabxDisponivel' });
      document.documentElement.appendChild(faixa);
    };
    chrome.storage.local.get('capi_pabx', (d) => pintar(d.capi_pabx));
    chrome.storage.onChanged.addListener((c) => { if (c.capi_pabx) pintar(c.capi_pabx.newValue); });
    document.addEventListener('keydown', (e) => {
      const acao = !e.repeat && pabx?.estado && acaoDaTecla(e);
      if (!acao) return;
      e.preventDefault();
      enviar({ type: 'CAPI_PABX_ACAO', acao });
    }, true);
    return;
  }
  if (window !== top) return;

  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const rotulo = (el) => norm(el.value && el.tagName === 'INPUT' ? el.value : el.innerText);
  const visivel = (el) => el.getClientRects().length > 0;
  const clicaveis = () => [...document.querySelectorAll('button, a, input[type=button], input[type=submit], [onclick], li, td, div, span')].filter(visivel);
  const botao = (nome) => clicaveis().reverse().find((el) => rotulo(el) === nome);
  const habilitado = (el) => el && !el.disabled && !/disabled|desabilitado/i.test(el.className);

  // O status é o botão destacado COM cronômetro (em "Indisponível" ele é o terceiro da barra). "Login" não tem.
  const RE_STATUS = /^\W*(?:(DISPONIVEL|CHAMANDO|ATENDENDO|INDISPONIVEL|PAUSA)\W*\d{1,2}(?::\d{2})+|(LOGIN))$/;
  const botaoStatus = () => clicaveis().find((el) => RE_STATUS.test(rotulo(el)));
  const lerEstado = () => {
    const el = botaoStatus();
    const m = el && rotulo(el).match(RE_STATUS);
    if (m) return (m[1] || m[2]).replace('CHAMANDO', 'CHAMADA');
    // Sem nenhum cronômetro e com um "Disponível" branco/cinza: ainda não logou.
    return botao('DISPONIVEL') ? 'LOGIN' : '';
  };
  const ficarDisponivel = () => (botao('DISPONIVEL') || botaoStatus())?.click();

  // Número: campo ao lado do de transferência; se não for legível, a última linha do histórico.
  // (Há chamadas só com "capturada", sem "entrante".) A fila só existe na linha "entrante".
  function solicitante() {
    const texto = document.body.innerText + [...document.querySelectorAll('textarea')].map((t) => t.value).join('\n');
    const ultimo = [...texto.matchAll(/Chamada\s+(?:entrante:|capturada)\s*\[([^\]]*)\]/g)].pop();
    const doCampo = [...document.querySelectorAll('input')].filter((i) => visivel(i) && i !== campo())
      .map((i) => i.value.trim()).find((v) => /^\d{8,}$|PRIVADO/i.test(v));
    const bruto = doCampo ?? ultimo?.[1];
    if (bruto === undefined) return null;
    const numero = bruto.replace(/\D/g, '');
    const entrante = [...texto.matchAll(/Chamada\s+entrante:\s*\[([^\]]*)\]\s*vinda\s+da\s+fila\s*\[([^\]]*)\]/g)].pop();
    return { numero: /^(\d)\1+$/.test(numero) ? '' : numero, fila: entrante?.[1] === bruto ? entrante[2] : '' };
  }

  const root = document.createElement('div').attachShadow({ mode: 'open' });
  root.innerHTML = `<style>div{position:fixed;right:10px;top:64px;z-index:2147483647;max-width:300px;font:14px system-ui;background:#fff;color:#111;border:2px solid #2563eb;border-radius:10px;padding:10px;box-shadow:0 6px 20px #0005}
    div.alerta{border-color:#dc2626;background:#fef2f2;font-weight:700;animation:p 1s infinite}@keyframes p{50%{background:#fca5a5;transform:translateX(-6px)}}div[hidden]{display:none}button{margin:8px 6px 0 0;cursor:pointer}</style><div hidden role="status"><span></span><br></div>`;
  document.documentElement.appendChild(root.host);
  const caixa = root.querySelector('div');
  let timer;
  function avisar(texto, { alerta = false, acoes = [], ms = 4000 } = {}) {
    clearTimeout(timer);
    caixa.className = alerta ? 'alerta' : '';
    caixa.querySelector('span').textContent = texto;
    caixa.querySelectorAll('button').forEach((b) => b.remove());
    for (const [nome, fn] of acoes) caixa.append(Object.assign(document.createElement('button'), { textContent: nome, onclick: fn }));
    caixa.hidden = false;
    if (ms) timer = setTimeout(() => { caixa.hidden = true; }, ms);
  }

  async function copiar() {
    const s = solicitante();
    if (!s?.numero) return avisar('Sem número do solicitante (privado ou não identificado).');
    try { await navigator.clipboard.writeText(s.numero); avisar(`Número ${s.numero} copiado.`); }
    catch (_) { avisar(`Não consegui copiar. Número: ${s.numero}`, { ms: 8000 }); }
  }

  function clicar(nome) {
    const el = botao(nome);
    if (!habilitado(el)) return avisar(`Botão "${nome}" indisponível agora.`);
    el.click();
  }

  // Campo de discagem/transferência: o primeiro campo de texto visível e editável do painel.
  const campo = () => [...document.querySelectorAll('input:not([type]), input[type=text], input[type=tel], input[type=number]')]
    .find((i) => visivel(i) && !i.disabled && !i.readOnly);

  let confirmarDesligar = 0;
  const ATALHOS = {
    pabxCampo: () => { const c = campo(); if (c) { c.focus(); c.select(); } },
    pabxTransferir: () => { if (campo()?.value.trim()) clicar('TRANSFERIR'); },
    pabxCopiar: copiar,
    pabxDisponivel: () => { if (['LOGIN', 'INDISPONIVEL', 'PAUSA'].includes(lerEstado())) ficarDisponivel(); },
    pabxDesligar: () => { // duas vezes, para não derrubar uma emergência sem querer
      if (Date.now() - confirmarDesligar < 1500) { confirmarDesligar = 0; return clicar('DESLIGAR'); }
      confirmarDesligar = Date.now();
      avisar('Repita o atalho para DESLIGAR.', { alerta: true, ms: 1500 });
    }
  };
  const executar = (id) => { if (lerEstado()) ATALHOS[id]?.(); };
  document.addEventListener('keydown', (e) => {
    const id = !e.repeat && acaoDaTecla(e);
    if (!id || !lerEstado()) return;
    e.preventDefault();
    executar(id);
  }, true);
  chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'CAPI_PABX_CMD') executar(m.acao); });

  let anterior = '';
  let perdida = false;
  function verificar() {
    const estado = lerEstado();
    if (!estado || estado === anterior) return;
    // Perdida = tocou e caiu para indisponível sem passar por "Atendendo".
    if (estado === 'INDISPONIVEL') perdida = true; // só some quando voltar a ficar disponível
    if (['DISPONIVEL', 'CHAMADA', 'ATENDENDO', 'PAUSA'].includes(estado)) perdida = false;
    anterior = estado;
    const s = solicitante();
    if (perdida) {
      avisar('🦫 Você está INDISPONÍVEL no PABX!', { alerta: true, ms: 0, acoes: [['Voltar a ficar disponível', ficarDisponivel]] });
    } else if (estado === 'CHAMADA' || estado === 'ATENDENDO') {
      avisar(`${estado === 'CHAMADA' ? '📞 Chamada' : '🎧 Atendendo'}${s ? ` · ${[s.fila, s.numero || 'número privado'].filter(Boolean).join(' · ')}` : ''}`,
        { ms: 6000, acoes: s?.numero ? [['Copiar número (Alt+C)', copiar]] : [] });
    } else if (estado === 'LOGIN') {
      avisar('Você ainda não está logado. Clique em DISPONÍVEL (Alt+L).', { ms: 8000 });
    } else caixa.hidden = true;
    try { chrome.runtime.sendMessage({ type: 'CAPI_PABX', estado, perdida }, () => void chrome.runtime.lastError); } catch (_) {}
  }
  chrome.storage.local.get('capi_pabx', (d) => { perdida = Boolean(d.capi_pabx?.perdida); setInterval(verificar, 700); });
})();
