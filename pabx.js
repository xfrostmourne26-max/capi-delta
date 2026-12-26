// Capi no PABX (painel do agente): acompanha o estado do operador e dá atalhos de atendimento.
(() => {
  if (window.__capiPabx) return;
  window.__capiPabx = true;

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
    div.alerta{border-color:#dc2626;background:#fef2f2}div[hidden]{display:none}button{margin:8px 6px 0 0;cursor:pointer}</style><div hidden role="status"><span></span><br></div>`;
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
    KeyT: () => { const c = campo(); if (c) { c.focus(); c.select(); } },
    Enter: () => { if (document.activeElement === campo()) clicar('TRANSFERIR'); },
    KeyC: copiar,
    KeyL: () => { if (['LOGIN', 'INDISPONIVEL', 'PAUSA'].includes(lerEstado())) ficarDisponivel(); },
    KeyX: () => { // duas vezes, para não derrubar uma emergência sem querer
      if (Date.now() - confirmarDesligar < 1500) { confirmarDesligar = 0; return clicar('DESLIGAR'); }
      confirmarDesligar = Date.now();
      avisar('Aperte Alt+X de novo para DESLIGAR.', { alerta: true, ms: 1500 });
    }
  };
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || !ATALHOS[e.code] || !lerEstado()) return;
    e.preventDefault();
    ATALHOS[e.code]();
  }, true);

  let anterior = '';
  let perdida = false;
  function verificar() {
    const estado = lerEstado();
    if (!estado || estado === anterior) return;
    // Perdida = tocou e caiu para indisponível sem passar por "Atendendo".
    if (anterior === 'CHAMADA' && estado === 'INDISPONIVEL') perdida = true;
    if (['DISPONIVEL', 'CHAMADA', 'ATENDENDO', 'PAUSA', 'LOGIN'].includes(estado)) perdida = false;
    anterior = estado;
    const s = solicitante();
    if (perdida) {
      avisar('🦫 Você perdeu uma ligação e está INDISPONÍVEL!', { alerta: true, ms: 0, acoes: [['Voltar a ficar disponível', ficarDisponivel]] });
    } else if (estado === 'CHAMADA' || estado === 'ATENDENDO') {
      avisar(`${estado === 'CHAMADA' ? '📞 Chamada' : '🎧 Atendendo'}${s ? ` · ${[s.fila, s.numero || 'número privado'].filter(Boolean).join(' · ')}` : ''}`,
        { ms: 6000, acoes: s?.numero ? [['Copiar número (Alt+C)', copiar]] : [] });
    } else if (estado === 'LOGIN') {
      avisar('Você ainda não está logado. Clique em DISPONÍVEL (Alt+L).', { ms: 8000 });
    } else caixa.hidden = true;
    try { chrome.runtime.sendMessage({ type: 'CAPI_PABX', estado, perdida }, () => void chrome.runtime.lastError); } catch (_) {}
  }
  setInterval(verificar, 700);
})();
