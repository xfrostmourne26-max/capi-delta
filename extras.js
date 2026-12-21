// Capi 3.14 (corrigido): falas por link, toast/fallback, pausas NR-17 e salvar/restaurar layout.
const PAUSAS_URL = 'https://analyst-relief-app.lovable.app/publico';
const PREFS_LAYOUT = ['capi_prefs', 'capi_theme', 'capi_colar_modo', 'capi_quickbar_ui', 'capi_quickbar_dir', 'capi_sistema_pref', 'c2s_separator'];
const COOLDOWN_FALA_MS = 4 * 3600e3;
const BADGE_ALARM = 'capi-limpar-badge';
const STOP_NOMES = new Set(['DE', 'DA', 'DO', 'DOS', 'DAS', 'E']);

const prefsCapi = async () => (await chrome.storage.local.get('capi_prefs')).capi_prefs || {};

// "Capi muda": nenhuma notificação sai quando a preferência está desligada.
const notificarOriginal = chrome.notifications.create.bind(chrome.notifications);
chrome.notifications.create = async (...args) => ((await prefsCapi()).falar === false ? '' : notificarOriginal(...args));

function criarNotificacao(id, opts) {
  return new Promise((resolve, reject) => {
    try {
      notificarOriginal(id, opts, (createdId) => {
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message));
        else resolve(createdId || id);
      });
    } catch (e) {
      reject(e);
    }
  });
}

async function limparBadgeFala() {
  if (typeof syncImportantBadge === 'function') {
    await syncImportantBadge().catch(() => {});
  } else {
    await chrome.action.setBadgeText({ text: '' }).catch(() => {});
  }
  await chrome.action.setTitle({ title: 'Capi | clique para abrir o painel' }).catch(() => {});
}

// Fallback visual só entra em cena se as notificações do SO/Chrome estiverem bloqueadas ou falharem.
function exibirToastNoDom(texto, abrirUrl) {
  const id = 'capi-toast-fallback-host';
  document.getElementById(id)?.remove();

  const host = document.createElement('div');
  host.id = id;
  host.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;max-width:340px;';
  const shadow = host.attachShadow({ mode: 'open' });

  const box = document.createElement('div');
  box.style.cssText = 'font:13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;background:#1e293b;color:#f8fafc;padding:12px 14px;border-radius:12px;box-shadow:0 10px 28px rgba(0,0,0,.32);border:1px solid #334155;';

  const topo = document.createElement('div');
  topo.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;font-weight:700;color:#fbbf24;';
  topo.textContent = 'Capi 🦫';

  const fechar = document.createElement('button');
  fechar.textContent = '×';
  fechar.style.cssText = 'border:0;background:transparent;color:#cbd5e1;font-size:16px;cursor:pointer;padding:0 4px;line-height:1;';
  fechar.onclick = () => host.remove();
  topo.appendChild(fechar);

  const msg = document.createElement('div');
  msg.textContent = texto;

  box.append(topo, msg);

  if (abrirUrl) {
    const btn = document.createElement('button');
    btn.textContent = 'Abrir site de pausas';
    btn.style.cssText = 'margin-top:9px;border:0;background:#2563eb;color:#fff;font-weight:600;font-size:12px;padding:6px 10px;border-radius:7px;cursor:pointer;';
    btn.onclick = () => {
      window.open(abrirUrl, '_blank', 'noopener');
      host.remove();
    };
    box.appendChild(btn);
  }

  shadow.appendChild(box);
  document.documentElement.appendChild(host);
  setTimeout(() => host.remove(), 12000);
}

async function mostrarAvisoNaAbaAtiva(texto, abrirUrl) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) return;
  await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [0] },
    func: exibirToastNoDom,
    args: [texto, abrirUrl || '']
  }).catch(() => {});
}

async function capiToast(texto, chave = texto, opcoes = {}) {
  const msg = String(texto || '').trim();
  if (!msg) return false;
  if ((await prefsCapi()).falar === false) return false;

  const cooldown = typeof opcoes.cooldownMs === 'number' ? opcoes.cooldownMs : COOLDOWN_FALA_MS;
  const { capi_ditas: ditas = {} } = await chrome.storage.local.get('capi_ditas');
  const agora = Date.now();
  const chaveReal = String(chave || msg);

  if (!opcoes.forcar && cooldown > 0) {
    if (agora - (ditas[chaveReal] || 0) < cooldown) return false;
    if (opcoes.checarTexto !== false && agora - (ditas[msg] || 0) < cooldown) return false;
    if (opcoes.chaveExtra && agora - (ditas[opcoes.chaveExtra] || 0) < cooldown) return false;
  }

  for (const k in ditas) if (agora - ditas[k] > 864e5) delete ditas[k];
  ditas[chaveReal] = agora;
  if (opcoes.checarTexto !== false) ditas[msg] = agora;
  if (opcoes.chaveExtra) ditas[opcoes.chaveExtra] = agora;
  await chrome.storage.local.set({ capi_ditas: ditas });

  const iconUrl = typeof capiIconeAtual === 'function'
    ? capiIconeAtual(128)
    : chrome.runtime.getURL('icons/capi-icon-default-128.png');

  await chrome.action.setBadgeBackgroundColor({ color: '#d97706' }).catch(() => {});
  await chrome.action.setBadgeText({ text: '!' }).catch(() => {});
  await chrome.action.setTitle({ title: `Capi: ${msg}` }).catch(() => {});
  chrome.alarms.create(BADGE_ALARM, { delayInMinutes: 0.5 });

  const notifId = opcoes.id || `capi-fala:${agora}`;
  try {
    const nivel = await new Promise((resolve) =>
      chrome.notifications.getPermissionLevel((lvl) => resolve(lvl))
    );
    if (nivel === 'denied') {
      console.warn('[Capi] Notificações bloqueadas no navegador/SO:', msg);
      await mostrarAvisoNaAbaAtiva(msg, opcoes.abrirUrl).catch(() => {});
      return false;
    }
    await criarNotificacao(notifId, {
      type: 'basic',
      iconUrl,
      title: opcoes.titulo || 'Capi 🦫',
      message: msg,
      priority: opcoes.prioridade ?? 1,
      requireInteraction: Boolean(opcoes.persistente)
    });
    return true;
  } catch (err) {
    console.warn('[Capi] Falha ao criar notificação:', err);
    await mostrarAvisoNaAbaAtiva(msg, opcoes.abrirUrl).catch(() => {});
    return false;
  }
}

// ---------- Falas ao acessar links (capi-falas.json) ----------
let ultimoFetchFalas = 0;

function escolherFala(valor) {
  if (typeof valor === 'string') return valor.trim();
  if (Array.isArray(valor)) {
    const validas = valor.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean);
    return validas.length ? validas[Math.floor(Math.random() * validas.length)] : '';
  }
  return '';
}

function urlCasaComPadrao(u, host, padraoBruto) {
  const p = String(padraoBruto || '').trim().toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^\*\./, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
  if (!p || p.startsWith('_')) return false;
  if (p.includes('/')) return `${host}${u.pathname}${u.search}`.toLowerCase().includes(p);
  return host === p || host.endsWith(`.${p}`);
}

function extrairFalaParaUrl(rawUrl, dados) {
  if (!dados || !rawUrl) return null;
  let u;
  try { u = new URL(rawUrl); } catch (_) { return null; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!host) return null;

  const chavesIgnoradas = new Set(['versao', 'version', 'atualizado', 'updatedat', 'default', 'padrao', '_comment', 'descricao']);

  if (Array.isArray(dados)) {
    for (const item of dados) {
      if (!item || typeof item !== 'object') continue;
      const alvos = [];
      for (const k of ['match', 'dominio', 'domain', 'host', 'site', 'url', 'padrao']) {
        if (typeof item[k] === 'string') alvos.push(item[k]);
        else if (Array.isArray(item[k])) alvos.push(...item[k]);
      }
      for (const k of ['dominios', 'hosts', 'sites', 'matches']) {
        if (Array.isArray(item[k])) alvos.push(...item[k]);
      }
      const alvoMatch = alvos.find((a) => urlCasaComPadrao(u, host, a));
      if (!alvoMatch) continue;
      const fala = escolherFala(item.falas ?? item.frases ?? item.mensagens ?? item.texto ?? item.msg ?? item.fala);
      if (fala) {
        return {
          dominio: String(alvoMatch).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, ''),
          texto: fala
        };
      }
    }
    return null;
  }

  if (typeof dados !== 'object') return null;

  for (const k of ['sites', 'dominios', 'regras', 'links', 'falas', 'porHost', 'porDominio']) {
    if (dados[k] && typeof dados[k] === 'object') {
      const sub = extrairFalaParaUrl(rawUrl, dados[k]);
      if (sub) return sub;
    }
  }

  for (const [chave, val] of Object.entries(dados)) {
    if (chavesIgnoradas.has(chave.toLowerCase())) continue;
    if (urlCasaComPadrao(u, host, chave)) {
      const fala = escolherFala(val) || (val && typeof val === 'object'
        ? escolherFala(val.falas ?? val.frases ?? val.mensagens ?? val.texto ?? val.msg ?? val.fala)
        : '');
      if (fala) {
        return {
          dominio: chave.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, ''),
          texto: fala
        };
      }
    }
  }

  return null;
}

async function verificarLinkCapi(rawUrl) {
  if (!/^https?:\/\//i.test(rawUrl || '') || ehUrlDePausas(rawUrl)) return;
  if ((await prefsCapi()).falar === false) return;

  let { capi_falas: falas } = await chrome.storage.local.get('capi_falas');
  if (!falas && typeof capiBuscarFalas === 'function' && Date.now() - ultimoFetchFalas > 5 * 60e3) {
    ultimoFetchFalas = Date.now();
    await capiBuscarFalas().catch(() => {});
    ({ capi_falas: falas } = await chrome.storage.local.get('capi_falas'));
  }

  const achou = extrairFalaParaUrl(rawUrl, falas);
  if (!achou) return;
  await capiToast(achou.texto, `site:${achou.dominio}`, {
    id: `capi-fala:${achou.dominio}:${Date.now()}`
  });
}

// ---------- Pausas NR-17 ----------
const limpo = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

function ehUrlDePausas(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const alvo = new URL(PAUSAS_URL);
    return u.origin === alvo.origin && u.pathname.replace(/\/$/, '').startsWith(alvo.pathname.replace(/\/$/, ''));
  } catch (_) {
    return false;
  }
}

function remetenteDePausas(sender) {
  return sender?.id === chrome.runtime.id && ehUrlDePausas(sender.tab?.url || '');
}

function tokensNome(s) {
  return limpo(s)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOP_NOMES.has(t));
}

function buscarMinhaLinha(linhas, nomeAlvo) {
  if (!Array.isArray(linhas) || !linhas.length) return null;
  const alvoLimpo = limpo(nomeAlvo);
  if (!alvoLimpo) return null;

  const exata = linhas.filter((l) => limpo(l.nome) === alvoLimpo);
  if (exata.length === 1) return exata[0];

  const meus = tokensNome(nomeAlvo);
  if (!meus.length) return null;

  const subTabela = linhas.filter((l) => {
    const t = tokensNome(l.nome);
    return t.length >= 2 && t.every((p) => meus.includes(p));
  });
  if (subTabela.length === 1) return subTabela[0];

  const subUsuario = meus.length >= 2
    ? linhas.filter((l) => {
        const t = tokensNome(l.nome);
        return t.length >= 2 && meus.every((p) => t.includes(p));
      })
    : [];
  if (subUsuario.length === 1) return subUsuario[0];

  if (meus.length >= 2) {
    const primeiro = meus[0];
    const ultimo = meus[meus.length - 1];
    const porExtremos = linhas.filter((l) => {
      const t = tokensNome(l.nome);
      return t.length >= 2 && t[0] === primeiro && t[t.length - 1] === ultimo;
    });
    if (porExtremos.length === 1) return porExtremos[0];
  }

  if (meus.length === 1) {
    const um = linhas.filter((l) => tokensNome(l.nome).includes(meus[0]));
    if (um.length === 1) return um[0];
  }

  return null;
}

const hashPausas = (pausas) => (pausas || []).map((p) => `${p.tipo}@${p.hora}`).sort().join('|');
const formatarPausas = (pausas) => (pausas || []).map((p) => `${p.tipo} ${p.hora}`).join(', ');
const turnoAtual = (agora = new Date()) => `${agora.toDateString()}-${Math.floor(agora.getHours() / 6)}`;

function pausaAindaValidaNoTurno(estado, turno, agora = new Date()) {
  if (!estado?.pausas?.length) return false;
  if (estado.pausasConfirmadasTurno === turno) return true;
  // Mantém pausas após a virada de meia-noite (ex.: turno 18:00–00:20) se ainda restar pausa nos próximos 60 min.
  if (agora.getHours() < 2 && agora.getTime() - (estado.marcadoEm || 0) < 7 * 3600e3) {
    const min = agora.getHours() * 60 + agora.getMinutes();
    return estado.pausas.some((p) => {
      const m = String(p.hora || '').match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return false;
      const falta = (Number(m[1]) * 60 + Number(m[2]) - min + 1440) % 1440;
      return falta <= 60;
    });
  }
  return false;
}

// Função autocontida: roda dentro da aba oculta aberta por baixarEscala()
async function lerTodasAsEquipesNoDom() {
  const limparTexto = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  const expandirLinha = (tr) => {
    const out = [];
    for (const cell of tr.cells) {
      const span = Math.max(1, parseInt(cell.colSpan, 10) || 1);
      const txt = (cell.textContent || '').replace(/\s+/g, ' ').trim();
      for (let k = 0; k < span; k++) out.push(txt);
    }
    return out;
  };
  const extrairTabela = () => {
    const linhas = [...document.querySelectorAll('tr')].map(expandirLinha).filter((l) => l.length > 0);
    const horasRaw = linhas.find((l) => l.filter((c) => /\b\d{1,2}:\d{2}\b/.test(c)).length > 5);
    if (!horasRaw) return [];
    const horas = horasRaw.map((c) => c.match(/\b(\d{1,2}:\d{2})\b/)?.[1] || '');
    const out = [];
    for (const l of linhas) {
      if (!l.some((c) => /^P\d$/i.test(c.replace(/\s+/g, '')))) continue;
      const pausas = [];
      l.forEach((c, i) => {
        const tipo = c.replace(/\s+/g, '').toUpperCase();
        const prev = (l[i - 1] || '').replace(/\s+/g, '').toUpperCase();
        if (/^P\d$/.test(tipo) && prev !== tipo && horas[i]) {
          pausas.push({ tipo, hora: horas[i] });
        }
      });
      const nome = (l[0] || '').replace(/Trilha.*$/i, '').trim();
      if (nome && pausas.length) out.push({ nome, pausas });
    }
    return out;
  };

  const mapa = new Map();
  const adicionar = (lista) => {
    for (const item of lista) {
      const chave = limparTexto(item.nome);
      if (chave && !mapa.has(chave)) mapa.set(chave, item);
    }
  };

  const inicial = extrairTabela();
  if (!inicial.length) return null;
  adicionar(inicial);

  const botoes = [...document.querySelectorAll('button, [role="tab"]')].filter((b) =>
    /^(EQUIPE\s+)?(ALPHA|BRAVO|CHARLIE|DELTA)$/i.test((b.textContent || '').replace(/\s+/g, ' ').trim())
  );
  for (const btn of botoes) {
    try {
      btn.click();
      await new Promise((r) => setTimeout(r, 500));
      adicionar(extrairTabela());
    } catch (_) {}
  }

  return [...mapa.values()];
}

async function baixarEscala() {
  const tab = await chrome.tabs.create({ url: PAUSAS_URL, active: false });
  try {
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: lerTodasAsEquipesNoDom }).catch(() => [null]);
      if (res?.result?.length) return res.result;
    }
    return null;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// Função autocontida: roda na aba de pausas aberta pelo próprio operador
function monitorarPaginaPausas(configInicial) {
  const BANNER_ID = 'capi-pausa-banner';
  const STYLE_ID = 'capi-pausa-style';

  const expandirLinha = (tr) => {
    const out = [];
    for (const cell of tr.cells) {
      const span = Math.max(1, parseInt(cell.colSpan, 10) || 1);
      const txt = (cell.textContent || '').replace(/\s+/g, ' ').trim();
      for (let k = 0; k < span; k++) out.push(txt);
    }
    return out;
  };

  const extrairHoras = (escopo) => {
    const linhas = [...escopo.querySelectorAll('tr')].map(expandirLinha);
    const horasRaw = linhas.find((l) => l.filter((c) => /\b\d{1,2}:\d{2}\b/.test(c)).length > 5);
    return horasRaw ? horasRaw.map((c) => c.match(/\b(\d{1,2}:\d{2})\b/)?.[1] || '') : null;
  };

  const extrairDaLinha = (tr, horas) => {
    if (!horas) return null;
    const l = expandirLinha(tr);
    if (!l.some((c) => /^P\d$/i.test(c.replace(/\s+/g, '')))) return null;
    const pausas = [];
    l.forEach((c, i) => {
      const tipo = c.replace(/\s+/g, '').toUpperCase();
      const prev = (l[i - 1] || '').replace(/\s+/g, '').toUpperCase();
      if (/^P\d$/.test(tipo) && prev !== tipo && horas[i]) {
        pausas.push({ tipo, hora: horas[i] });
      }
    });
    const nome = (l[0] || '').replace(/Trilha.*$/i, '').trim();
    return nome && pausas.length ? { nome, pausas } : null;
  };

  const lerEscalaLocal = () => {
    const trs = [...document.querySelectorAll('tr')];
    const horas = extrairHoras(document);
    if (!horas) return [];
    const out = [];
    for (const tr of trs) {
      const item = extrairDaLinha(tr, horas);
      if (item) {
        tr.setAttribute('data-capi-pausa', '1');
        out.push(item);
      } else {
        tr.removeAttribute('data-capi-pausa');
      }
    }
    return out;
  };

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      body.capi-pausa-selecionavel tr[data-capi-pausa="1"] { cursor: pointer; }
      body.capi-pausa-selecionavel tr[data-capi-pausa="1"]:hover { outline: 2px solid #2563eb; background: rgba(37, 99, 235, 0.10) !important; }
    `;
    document.head.appendChild(style);
  }

  let modoSelecao = !configInicial?.confirmada;
  let ultimoSig = '';
  let timer = null;

  const atualizarBanner = (cfg) => {
    let banner = document.getElementById(BANNER_ID);
    if (!banner) {
      banner = document.createElement('div');
      banner.id = BANNER_ID;
      banner.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;max-width:92vw;font:13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;border-radius:12px;padding:10px 14px;box-shadow:0 8px 24px rgba(0,0,0,.28);display:flex;align-items:center;gap:10px;flex-wrap:wrap;';
      document.body.appendChild(banner);
    }

    banner.textContent = '';
    const txt = document.createElement('span');

    if (cfg?.confirmada && cfg?.pausas?.length) {
      modoSelecao = false;
      document.body.classList.remove('capi-pausa-selecionavel');
      banner.style.background = '#065f46';
      banner.style.color = '#ecfdf5';
      const resumo = cfg.pausas.map((p) => `${p.tipo} ${p.hora}`).join(', ');
      txt.textContent = `✅ Capi: já marquei os seus horários de pausa (${resumo}) e irei te lembrar quando chegar a hora.`;
      banner.appendChild(txt);

      const trocar = document.createElement('button');
      trocar.textContent = 'Trocar minha linha';
      trocar.style.cssText = 'border:1px solid rgba(255,255,255,.45);background:transparent;color:#fff;border-radius:7px;padding:4px 9px;font-size:12px;cursor:pointer;';
      trocar.onclick = () => atualizarBanner({ confirmada: false });
      banner.appendChild(trocar);
    } else {
      modoSelecao = true;
      document.body.classList.add('capi-pausa-selecionavel');
      banner.style.background = '#1e293b';
      banner.style.color = '#f8fafc';
      txt.textContent = '🦫 Capi: não identifiquei sua pausa automaticamente. Selecione sua equipe e clique na sua linha da tabela.';
      banner.appendChild(txt);
    }

    const fechar = document.createElement('button');
    fechar.textContent = '×';
    fechar.style.cssText = 'border:0;background:transparent;color:inherit;font-size:16px;cursor:pointer;padding:0 4px;line-height:1;';
    fechar.onclick = () => {
      modoSelecao = false;
      document.body.classList.remove('capi-pausa-selecionavel');
      banner.remove();
    };
    banner.appendChild(fechar);
  };

  window.__capiAtualizarBannerPausas = atualizarBanner;

  const enviarEscala = () => {
    const linhas = lerEscalaLocal();
    if (!linhas.length) return;
    const sig = JSON.stringify(linhas);
    if (sig === ultimoSig) return;
    ultimoSig = sig;
    try {
      chrome.runtime.sendMessage({ type: 'CAPI_ESCALA_CAPTURADA', linhas }, (resp) => {
        if (chrome.runtime.lastError || !resp?.ok) return;
        if (resp.encontrada && resp.pausas?.length) {
          atualizarBanner({ confirmada: true, pausas: resp.pausas });
        } else if (!configInicial?.confirmada) {
          atualizarBanner({ confirmada: false });
        }
      });
    } catch (_) {}
  };

  if (window.__capiPausasMonitor) {
    atualizarBanner(configInicial);
    enviarEscala();
    return;
  }
  window.__capiPausasMonitor = true;

  atualizarBanner(configInicial);
  enviarEscala();

  document.addEventListener('click', (e) => {
    if (!modoSelecao) return;
    if (e.target.closest(`#${BANNER_ID}, button, a, input, select`)) return;
    const tr = e.target.closest('tr');
    if (!tr) return;
    const escopo = tr.closest('table') || document;
    const item = extrairDaLinha(tr, extrairHoras(escopo));
    if (!item) return;
    try {
      chrome.runtime.sendMessage({ type: 'CAPI_PAUSA_ESCOLHIDA', nome: item.nome, pausas: item.pausas }, (resp) => {
        if (chrome.runtime.lastError || !resp?.ok) return;
        atualizarBanner({ confirmada: true, pausas: resp.pausas });
      });
    } catch (_) {}
  }, true);

  window.__capiPausasObserver = new MutationObserver((muts) => {
    const banner = document.getElementById(BANNER_ID);
    if (banner && muts.every((m) => banner.contains(m.target))) return;
    clearTimeout(timer);
    timer = setTimeout(enviarEscala, 350);
  });
  window.__capiPausasObserver.observe(document.body, { childList: true, subtree: true });
}

async function injetarMonitorPausas(tabId) {
  const { capi_pausa_estado: estado = {} } = await chrome.storage.local.get('capi_pausa_estado');
  const agora = new Date();
  const confirmada = pausaAindaValidaNoTurno(estado, turnoAtual(agora), agora);
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    func: monitorarPaginaPausas,
    args: [{ confirmada, pausas: confirmada ? estado.pausas : [] }]
  }).catch(() => {});
}

// Quem é o usuário: e-mail do Teams comparado com o cadastro da equipe (cophub/api/_equipe.js).
async function nomeDoUsuario() {
  const eu = (await capiIdentidadeAtual()) || (await capiIdentidadeAtual({ atualizar: true }));
  if (!eu?.email) return eu?.name || '';
  const { capi_equipe_eu: cache } = await chrome.storage.local.get('capi_equipe_eu');
  if (cache?.email === eu.email && cache?.nome && Date.now() - cache.em < 6 * 3600e3) return cache.nome;
  try {
    const r = await fetch(`${CAPI_HUB_URL}/api/equipe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: eu.email }) });
    if (!r.ok) throw new Error(r.status);
    const nome = (await r.json()).nome || eu.name || '';
    if (nome) await chrome.storage.local.set({ capi_equipe_eu: { email: eu.email, nome, em: Date.now() } });
    return nome;
  } catch (_) {
    return eu.name || '';
  }
}

async function registrarPausasConfirmadas(linha, turno, estadoAnterior = {}, { salvarNome = false, notificarSempre = false } = {}) {
  const pausas = (linha?.pausas || []).filter((p) => p?.tipo && /^\d{1,2}:\d{2}$/.test(String(p.hora || '')));
  if (!pausas.length) return null;

  const hash = hashPausas(pausas);
  const mudou =
    estadoAnterior.pausasConfirmadasTurno !== turno ||
    estadoAnterior.pausasHash !== hash ||
    Boolean(estadoAnterior.aguardandoConfirmacao);

  const novoEstado = {
    ...estadoAnterior,
    turno,
    pausasConfirmadasTurno: turno,
    pausasHash: hash,
    nomeConfirmado: linha.nome,
    pausas,
    aguardandoConfirmacao: false,
    marcadoEm: Date.now()
  };

  const salvar = { capi_pausa_estado: novoEstado };
  if (salvarNome && linha.nome) salvar.capi_pausa_nome = linha.nome;
  await chrome.storage.local.set(salvar);

  if (mudou || notificarSempre) {
    await capiToast(
      `Já marquei os seus horários de pausa (${formatarPausas(pausas)}) e irei te lembrar quando chegar a hora.`,
      `pausa-ok-${turno}-${hash}`,
      { id: `capi-pausas:ok:${Date.now()}`, forcar: true, prioridade: 2 }
    );
  }
  return novoEstado;
}

async function avisarSemPausa(turno, estadoAnterior = {}) {
  if (estadoAnterior.avisoSemPausaTurno === turno && estadoAnterior.aguardandoConfirmacao) return estadoAnterior;
  const novoEstado = {
    ...estadoAnterior,
    turno,
    aguardandoConfirmacao: true,
    avisoSemPausaTurno: turno,
    avisoSemPausaEm: Date.now()
  };
  await chrome.storage.local.set({ capi_pausa_estado: novoEstado });
  await capiToast(
    'Acesse o site de pausas para ver seus horários de pausa.',
    `pausa-sem-${turno}`,
    {
      id: `capi-pausas:abrir:${Date.now()}`,
      abrirUrl: PAUSAS_URL,
      forcar: true,
      persistente: true,
      prioridade: 2
    }
  );
  return novoEstado;
}

async function tratarEscalaCapturada(linhas) {
  const validas = (Array.isArray(linhas) ? linhas : []).filter((l) => l?.nome && Array.isArray(l.pausas) && l.pausas.length);
  if (!validas.length) return { ok: true, encontrada: false };

  const agora = new Date();
  const turno = turnoAtual(agora);
  const d = await chrome.storage.local.get(['capi_pausa_nome', 'capi_escala', 'capi_pausa_estado']);
  const estado = d.capi_pausa_estado || {};

  // Faz merge das linhas já capturadas no turno para não apagar outra equipe
  const mapa = new Map();
  if (d.capi_escala?.turno === turno && Array.isArray(d.capi_escala.linhas)) {
    for (const item of d.capi_escala.linhas) mapa.set(limpo(item.nome), item);
  }
  for (const item of validas) mapa.set(limpo(item.nome), item);
  await chrome.storage.local.set({ capi_escala: { turno, em: Date.now(), linhas: [...mapa.values()] } });

  const nome = limpo(d.capi_pausa_nome || (await nomeDoUsuario()));
  const eu = nome ? buscarMinhaLinha(validas, nome) : null;
  if (eu) {
    const novo = await registrarPausasConfirmadas(eu, turno, estado);
    return { ok: true, encontrada: true, nome: eu.nome, pausas: novo?.pausas || eu.pausas };
  }

  // Se já confirmou neste turno, não limpa ao olhar a aba de outra equipe
  if (pausaAindaValidaNoTurno(estado, turno, agora)) {
    return { ok: true, encontrada: true, nome: estado.nomeConfirmado, pausas: estado.pausas, mantida: true };
  }
  return { ok: true, encontrada: false };
}

async function tratarPausaEscolhida(msg) {
  const nome = String(msg?.nome || '').trim();
  const pausas = (Array.isArray(msg?.pausas) ? msg.pausas : []).filter((p) => p?.tipo && /^\d{1,2}:\d{2}$/.test(String(p.hora || '')));
  if (!nome || !pausas.length) return { ok: false, error: 'Linha de pausa inválida.' };

  const turno = turnoAtual(new Date());
  const { capi_pausa_estado: estado = {} } = await chrome.storage.local.get('capi_pausa_estado');
  const novo = await registrarPausasConfirmadas({ nome, pausas }, turno, estado, { salvarNome: true, notificarSempre: true });
  return { ok: true, nome, pausas: novo?.pausas || pausas };
}

let verificandoPausas = false;

async function verificarPausas() {
  if (verificandoPausas) return;
  if ((await prefsCapi()).falar === false) return;
  verificandoPausas = true;
  try {
    const d = await chrome.storage.local.get(['capi_pausa_nome', 'capi_escala', 'capi_pausa_estado']);
    const agora = new Date();
    const turno = turnoAtual(agora);
    let estado = d.capi_pausa_estado || {};

    if (!pausaAindaValidaNoTurno(estado, turno, agora)) {
      const nome = limpo(d.capi_pausa_nome || (await nomeDoUsuario()));
      if (!nome) {
        estado = await avisarSemPausa(turno, estado);
        return;
      }

      let escala = d.capi_escala;
      let eu = escala?.turno === turno ? buscarMinhaLinha(escala.linhas, nome) : null;

      if (escala?.turno !== turno || (!eu && Date.now() - (escala?.em || 0) > 15 * 60e3)) {
        const linhas = await baixarEscala();
        escala = { turno, em: Date.now(), linhas };
        await chrome.storage.local.set({ capi_escala: escala });
        eu = buscarMinhaLinha(linhas, nome);
      }

      if (eu?.pausas?.length) {
        estado = (await registrarPausasConfirmadas(eu, turno, estado)) || estado;
      } else {
        estado = await avisarSemPausa(turno, estado);
        return;
      }
    }

    if (pausaAindaValidaNoTurno(estado, turno, agora)) {
      const refTurno = estado.pausasConfirmadasTurno || turno;
      const min = agora.getHours() * 60 + agora.getMinutes();
      for (const p of estado.pausas || []) {
        const mHora = String(p.hora || '').match(/^(\d{1,2}):(\d{2})$/);
        if (!mHora) continue;
        const falta = (Number(mHora[1]) * 60 + Number(mHora[2]) - min + 1440) % 1440;
        if (falta === 0) {
          await capiToast(`Hora da sua pausa ${p.tipo} (${p.hora}).`, `pausa-${refTurno}-${p.hora}-agora`, {
            id: `capi-pausas:agora:${p.hora}:${Date.now()}`,
            persistente: true,
            prioridade: 2
          });
        } else if (falta === 1 || falta === 2) {
          const txtMin = falta === 1 ? '1 minuto' : '2 minutos';
          await capiToast(`Sua pausa ${p.tipo} começa em ${txtMin} (${p.hora}).`, `pausa-${refTurno}-${p.hora}-aviso`, {
            id: `capi-pausas:aviso:${p.hora}:${Date.now()}`,
            persistente: true,
            prioridade: 2
          });
        }
      }
    }
  } finally {
    verificandoPausas = false;
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || (changeInfo.status === 'complete' ? tab?.url : '');
  if (!url || !/^https?:\/\//i.test(url)) return;

  if (ehUrlDePausas(url)) {
    if (changeInfo.status === 'complete') injetarMonitorPausas(tabId).catch(() => {});
    return;
  }

  if (tab?.active && (changeInfo.url || changeInfo.status === 'complete')) {
    verificarLinkCapi(url).catch((e) => console.warn('[Capi] falas link:', e));
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url || !/^https?:\/\//i.test(tab.url)) return;
  if (ehUrlDePausas(tab.url)) injetarMonitorPausas(tabId).catch(() => {});
  else verificarLinkCapi(tab.url).catch((e) => console.warn('[Capi] falas link:', e));
});

chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith('capi-pausas:abrir')) {
    chrome.tabs.create({ url: PAUSAS_URL, active: true }).catch(() => {});
  }
});

chrome.alarms.get('capi-pausas').then((a) => {
  if (!a) chrome.alarms.create('capi-pausas', { delayInMinutes: 0.5, periodInMinutes: 1 });
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'capi-pausas') verificarPausas().catch(console.warn);
  if (a.name === BADGE_ALARM) limparBadgeFala().catch(console.warn);
});
chrome.runtime.onInstalled.addListener(() => { verificarPausas().catch(console.warn); });
chrome.runtime.onStartup.addListener(() => { verificarPausas().catch(console.warn); });

// ---------- Layout ----------
function urlSegura(u) {
  if (!/^https?:/.test(u || '')) return null;
  const url = new URL(u);
  for (const k of [...url.searchParams.keys()]) if (/token|code|key|sess|auth|senha|password/i.test(k)) url.searchParams.delete(k);
  if (/token=|code=/i.test(url.hash)) url.hash = '';
  return url.href;
}

async function capturarLayout() {
  const janelas = (await chrome.windows.getAll({ populate: true, windowTypes: ['normal', 'popup'] }))
    .filter((w) => !w.incognito)
    .map((w) => ({
      tipo: w.type, estado: w.state, left: w.left, top: w.top, width: w.width, height: w.height,
      abas: w.tabs.map((t) => ({ url: urlSegura(t.url || t.pendingUrl), ativa: t.active, fixa: t.pinned })).filter((t) => t.url)
    }))
    .filter((w) => w.abas.length);
  return { ok: true, janelas, prefs: await chrome.storage.local.get(PREFS_LAYOUT) };
}

async function restaurarLayout({ janelas = [], prefs = {} }) {
  await chrome.storage.local.set(Object.fromEntries(Object.entries(prefs).filter(([k]) => PREFS_LAYOUT.includes(k))));
  for (const j of janelas.slice(0, 12)) {
    const abas = (j.abas || []).filter((a) => urlSegura(a.url));
    if (!abas.length) continue;
    const base = { url: abas.map((a) => a.url), type: j.tipo === 'popup' ? 'popup' : 'normal' };
    const pos = { left: j.left, top: j.top, width: j.width, height: j.height };
    // Posição fora das telas atuais faz o Chrome recusar: abre sem posição.
    const w = await chrome.windows.create({ ...base, ...pos }).catch(() => chrome.windows.create(base));
    for (const [i, a] of abas.entries()) {
      if (w.tabs?.[i] && (a.fixa || a.ativa)) await chrome.tabs.update(w.tabs[i].id, { pinned: !!a.fixa, ...(a.ativa && { active: true }) });
    }
    if (j.estado === 'maximized' || j.estado === 'fullscreen') await chrome.windows.update(w.id, { state: j.estado });
  }
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  if (msg?.type === 'CAPI_FALAR') {
    (async () => {
      const texto = String(msg.texto || '').trim();
      const chave = msg.chave ? String(msg.chave) : texto;
      let chaveExtra;
      if (!msg.chave && sender?.tab?.url) {
        const { capi_falas: falas } = await chrome.storage.local.get('capi_falas');
        const regra = extrairFalaParaUrl(sender.tab.url, falas);
        if (regra) chaveExtra = `site:${regra.dominio}`;
      }
      const ok = await capiToast(texto, chave, {
        forcar: Boolean(msg.forcar),
        cooldownMs: typeof msg.cooldownMs === 'number' ? msg.cooldownMs : undefined,
        chaveExtra,
        abrirUrl: /^https?:\/\//i.test(msg.abrirUrl || '') ? msg.abrirUrl : undefined
      });
      responder({ ok });
    })().catch(() => responder({ ok: false }));
    return true;
  }

  if (msg?.type === 'CAPI_ESCALA_CAPTURADA' && remetenteDePausas(sender)) {
    tratarEscalaCapturada(msg.linhas).then(responder, (e) => responder({ ok: false, error: e.message }));
    return true;
  }

  if (msg?.type === 'CAPI_PAUSA_ESCOLHIDA' && remetenteDePausas(sender)) {
    tratarPausaEscolhida(msg).then(responder, (e) => responder({ ok: false, error: e.message }));
    return true;
  }

  const acoes = { HUB_LAYOUT_CAPTURAR: capturarLayout, HUB_LAYOUT_RESTAURAR: () => restaurarLayout(msg.layout || {}) };
  if (!acoes[msg?.type] || !remetenteDoHub(sender)) return false;
  acoes[msg.type]().then(responder, (e) => responder({ ok: false, error: e.message }));
  return true;
});