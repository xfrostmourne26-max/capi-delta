// Capi 2.0.1: prioridade ao balão interativo, fallback Windows, pausas NR-17 e layout.
const PAUSAS_URL = 'https://analyst-relief-app.lovable.app/publico';
const PREFS_LAYOUT = ['capi_prefs', 'capi_theme', 'capi_colar_modo', 'capi_quickbar_ui', 'capi_quickbar_dir', 'capi_sistema_pref', 'c2s_separator'];
const COOLDOWN_FALA_MS = 4 * 3600e3;
const COOLDOWN_SEM_PAUSA_MS = 12 * 3600e3;
const VALIDADE_PAUSA_MS = 10 * 3600e3;
const BADGE_DURACAO_MS = 10000;
const BADGE_ALARM = 'capi-limpar-badge';
const STOP_NOMES = new Set(['DE', 'DA', 'DO', 'DOS', 'DAS', 'E']);

let timerBadge = null;
let filaChat = Promise.resolve();

const prefsCapi = async () => (await chrome.storage.local.get('capi_prefs')).capi_prefs || {};
const notificarOriginal = chrome.notifications.create.bind(chrome.notifications);

// ---------- Roteamento: Balão interativo -> SidePanel -> Windows ----------
function enviarTabComTimeout(tabId, msg, options = {}, timeoutMs = 750) {
  return new Promise((resolve) => {
    let finalizado = false;
    const done = (val) => {
      if (finalizado) return;
      finalizado = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    try {
      chrome.tabs.sendMessage(tabId, msg, options, (resp) => {
        if (chrome.runtime.lastError) return done(null);
        done(resp ?? null);
      });
    } catch (_) {
      done(null);
    }
  });
}

function enviarRuntimeComTimeout(msg, timeoutMs = 450) {
  return new Promise((resolve) => {
    let finalizado = false;
    const done = (val) => {
      if (finalizado) return;
      finalizado = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    try {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) return done(null);
        done(resp ?? null);
      });
    } catch (_) {
      done(null);
    }
  });
}

function ehAbaScriptavelParaBalao(tab) {
  if (typeof abaScriptavel === 'function') return abaScriptavel(tab);
  return Boolean(tab?.id && /^https?:\/\//i.test(tab.url || '') && !tab.discarded && tab.status !== 'unloaded');
}

async function obterAbaFocadaParaBalao() {
  const wins = await chrome.windows.getAll({ populate: true }).catch(() => []);
  const win = wins.find((w) => w.focused && w.type !== 'devtools' && w.state !== 'minimized');
  if (!win) return { win: null, tab: null };
  const tab = (win.tabs || []).find((t) => t.active) || null;
  return { win, tab };
}

async function balaoLigado() {
  const p = await prefsCapi();
  return p.bolinha !== 'nunca' && p.baloes !== false;
}

async function tentarExibirNoBalao(payload) {
  let { win, tab } = await obterAbaFocadaParaBalao();
  // Página ainda carregando: espera (até ~10 s) a Capi entrar nela antes de desistir do balão.
  const ligado = await balaoLigado();
  let respBalao = null;
  for (let i = 0; ligado && i < 20 && tab && ehAbaScriptavelParaBalao(tab); i++) {
    if (tab.status !== 'loading') {
      respBalao = await enviarTabComTimeout(tab.id, { type: 'CAPI_BALAO_FALAR', ...payload }, { frameId: 0 }, 750);
      if (respBalao) break; // a Capi da página respondeu
    }
    await new Promise((ok) => setTimeout(ok, 500));
    ({ win, tab } = await obterAbaFocadaParaBalao());
  }
  if (!win) return { ok: false, motivo: 'janela-sem-foco' };

  if (respBalao?.ok === true) return { ok: true, canal: 'balao' };

  if (typeof painelLateralAberto === 'function' && painelLateralAberto(win.id)) {
    const respPainel = await enviarRuntimeComTimeout(
      { type: 'CAPI_SIDEPANEL_FALAR', ...payload },
      450
    );
    if (respPainel?.ok === true) {
      return { ok: true, canal: 'sidepanel' };
    }
  }

  return { ok: false, motivo: 'indisponivel' };
}

function derivarAcaoNotificacao(id) {
  const s = String(id || '');
  if (s === 'capi-pausas-abrir' || s.startsWith('capi-pausas:abrir')) {
    return { abrirUrl: PAUSAS_URL, acaoLabel: 'Abrir site de pausas' };
  }
  if (s.startsWith('teams:')) {
    const parts = s.split(':');
    let targetUrl = typeof CAPI_CONFIG !== 'undefined' ? CAPI_CONFIG.TEAMS_NEWS?.URL : '';
    if (parts.length >= 3) {
      try {
        const decoded = decodeURIComponent(parts[1]);
        if (typeof isAllowedUrl !== 'function' || isAllowedUrl(decoded)) targetUrl = decoded;
      } catch (_) {}
    }
    return targetUrl ? { abrirUrl: targetUrl, acaoLabel: 'Abrir no Teams' } : {};
  }
  return {};
}

// Intercepta chamadas diretas de chrome.notifications.create (Teams, update, ACTIONS.notify):
// respeita "Capi muda" e usa o balão interativo antes de recorrer à notificação do Windows.
chrome.notifications.create = async (arg1, arg2, arg3) => {
  const temId = typeof arg1 === 'string';
  const id = temId ? arg1 : `capi-notif:${Date.now()}`;
  const opts = temId ? (arg2 || {}) : (arg1 || {});
  const cb = typeof arg3 === 'function' ? arg3 : (typeof arg2 === 'function' ? arg2 : null);

  if ((await prefsCapi()).falar === false) {
    if (cb) cb('');
    return '';
  }

  if (id !== 'capi-acesso' && opts?.message) {
    const acao = derivarAcaoNotificacao(id);
    const exibiu = await tentarExibirNoBalao({
      id,
      titulo: String(opts.title || 'Capi 🦫'),
      texto: String(opts.message),
      abrirUrl: acao.abrirUrl || '',
      acaoLabel: acao.acaoLabel || '',
      duracaoMs: 12000,
      persistente: Boolean(opts.requireInteraction),
      jaSalvoNoChat: false,
      motivo: id.startsWith('teams:') ? 'teams' : 'sistema'
    });
    if (exibiu.ok) {
      if (cb) cb(id);
      return id;
    }
  }

  const args = temId ? [arg1, arg2] : [opts];
  return new Promise((resolve) => {
    try {
      notificarOriginal(...args, (createdId) => {
        void chrome.runtime.lastError;
        const finalId = createdId || id;
        if (cb) cb(finalId);
        resolve(finalId);
      });
    } catch (_) {
      if (cb) cb('');
      resolve('');
    }
  });
};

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

function limparNotificacoesSemPausa() {
  try {
    chrome.notifications.getAll((todas) => {
      if (chrome.runtime.lastError || !todas) return;
      for (const id of Object.keys(todas)) {
        if (id === 'capi-pausas-abrir' || id.startsWith('capi-pausas:abrir')) {
          chrome.notifications.clear(id, () => void chrome.runtime.lastError);
        }
      }
    });
  } catch (_) {}
}

// ---------- Badge da barra (sempre limpa) ----------
async function limparBadgeFala({ forcar = false } = {}) {
  if (!forcar) {
    const { capi_badge_ate: ate = 0 } = await chrome.storage.local.get('capi_badge_ate');
    const restante = ate - Date.now();
    if (ate && restante > 0) {
      clearTimeout(timerBadge);
      timerBadge = setTimeout(() => limparBadgeFala().catch(() => {}), restante + 100);
      return;
    }
  }
  clearTimeout(timerBadge);
  timerBadge = null;
  await chrome.storage.local.remove('capi_badge_ate').catch(() => {});
  await chrome.action.setBadgeText({ text: '' }).catch(() => {});
  await chrome.action.setTitle({ title: 'Capi | clique para abrir o painel' }).catch(() => {});
  if (typeof syncImportantBadge === 'function') {
    await syncImportantBadge().catch(() => {});
  }
}

async function varrerBadgePreso() {
  const texto = await chrome.action.getBadgeText({}).catch(() => '');
  if (texto !== '!' && texto !== '💬') return;
  const { capi_badge_ate: ate = 0 } = await chrome.storage.local.get('capi_badge_ate');
  if (!ate || Date.now() >= ate) {
    await limparBadgeFala({ forcar: true });
  }
}

// ---------- Registro das falas no histórico do chat ----------
function registrarFalaNoChat(texto) {
  const msg = String(texto || '').trim();
  if (!msg) return Promise.resolve();
  filaChat = filaChat
    .then(async () => {
      if (typeof CapiGemini?.loadHistory !== 'function' || typeof CapiGemini?.saveHistory !== 'function') return;
      const hist = await CapiGemini.loadHistory();
      const lista = Array.isArray(hist) ? hist : [];
      const recentes = lista.slice(-5);
      if (recentes.some((m) => m?.role === 'model' && String(m.text || '').trim() === msg)) return;
      lista.push({ role: 'model', text: msg });
      await CapiGemini.saveHistory(lista);
    })
    .catch((e) => console.warn('[Capi] Falha ao salvar fala no chat:', e));
  return filaChat;
}

// Último fallback visual só se tanto o balão quanto as notificações do Windows estiverem bloqueados.
function exibirToastNoDom(texto, abrirUrl, acaoLabel) {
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
    btn.textContent = acaoLabel || 'Abrir link';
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

async function mostrarAvisoNaAbaAtiva(texto, abrirUrl, acaoLabel) {
  const { tab } = await obterAbaFocadaParaBalao();
  if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) return;
  await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [0] },
    func: exibirToastNoDom,
    args: [texto, abrirUrl || '', acaoLabel || '']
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

  const salvarNoChat = opcoes.salvarNoChat !== false;
  if (salvarNoChat) {
    await registrarFalaNoChat(msg);
  }

  const notifId = opcoes.id || `capi-fala:${agora}`;
  const titulo = opcoes.titulo || 'Capi 🦫';
  const acaoLabel = opcoes.acaoLabel || (opcoes.abrirUrl === PAUSAS_URL ? 'Abrir site de pausas' : '');

  // 1) Se o balão interativo (ou painel lateral aberto na janela em foco) exibir,
  // NÃO dispara notificação do Windows nem badge "!".
  const exibiu = await tentarExibirNoBalao({
    id: notifId,
    titulo,
    texto: await capiPersonalizar(msg, opcoes.motivo),
    abrirUrl: opcoes.abrirUrl || '',
    acaoLabel,
    duracaoMs: opcoes.duracaoMs || 12000,
    persistente: Boolean(opcoes.persistente),
    jaSalvoNoChat: salvarNoChat,
    motivo: opcoes.motivo || 'fala'
  });
  if (exibiu.ok) return true;
  // Fala de link é só conversa: com o balão ligado, nunca vira notificação do Windows.
  if (opcoes.motivo === 'link' && await balaoLigado()) return false;

  // 2) Fallback: balão desativado ou indisponível -> notificação do Windows + badge temporário.
  const iconUrl = typeof capiIconeAtual === 'function'
    ? capiIconeAtual(128)
    : chrome.runtime.getURL('icons/capi-icon-default-128.png');

  await chrome.storage.local.set({ capi_badge_ate: agora + BADGE_DURACAO_MS }).catch(() => {});
  await chrome.action.setBadgeBackgroundColor({ color: '#d97706' }).catch(() => {});
  await chrome.action.setBadgeText({ text: '!' }).catch(() => {});
  await chrome.action.setTitle({ title: `Capi: ${msg}` }).catch(() => {});

  clearTimeout(timerBadge);
  timerBadge = setTimeout(() => limparBadgeFala().catch(() => {}), BADGE_DURACAO_MS);
  chrome.alarms.create(BADGE_ALARM, { delayInMinutes: 1 });

  try {
    const nivel = await new Promise((resolve) =>
      chrome.notifications.getPermissionLevel((lvl) => resolve(lvl))
    );
    if (nivel === 'denied') {
      console.warn('[Capi] Notificações bloqueadas no navegador/SO:', msg);
      await mostrarAvisoNaAbaAtiva(msg, opcoes.abrirUrl, acaoLabel).catch(() => {});
      return false;
    }
    await criarNotificacao(notifId, {
      type: 'basic',
      iconUrl,
      title: titulo,
      message: msg,
      priority: opcoes.prioridade ?? 1,
      requireInteraction: Boolean(opcoes.persistente)
    });
    return true;
  } catch (err) {
    console.warn('[Capi] Falha ao criar notificação:', err);
    await mostrarAvisoNaAbaAtiva(msg, opcoes.abrirUrl, acaoLabel).catch(() => {});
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
    id: `capi-fala:${achou.dominio}`,
    motivo: 'link'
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

const ordenarPausas = (pausas) => [...(pausas || [])].sort((a, b) => String(a.tipo).localeCompare(String(b.tipo)));
const hashPausas = (pausas) => ordenarPausas(pausas).map((p) => `${p.tipo}@${p.hora}`).join('|');
const formatarPausas = (pausas) => ordenarPausas(pausas).map((p) => `${p.tipo} ${p.hora}`).join(', ');

function diaOperacional(agora = new Date()) {
  const c = new Date(agora.getTime() - 5 * 3600e3);
  return `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`;
}

function pausaAindaValida(estado, agora = new Date()) {
  if (!estado?.pausas?.length) return false;
  const idade = agora.getTime() - (estado.marcadoEm || 0);
  if (idade < 0 || idade > VALIDADE_PAUSA_MS) return false;
  const dia = diaOperacional(agora);
  return estado.diaOp === dia || estado.pausasConfirmadasDia === dia;
}

function diferencaMinAssinada(horaStr, agora = new Date()) {
  const m = String(horaStr || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  let diff = (Number(m[1]) * 60 + Number(m[2])) - (agora.getHours() * 60 + agora.getMinutes());
  while (diff > 720) diff -= 1440;
  while (diff < -720) diff += 1440;
  return diff;
}

function ehPerguntaDePausa(texto) {
  const t = limpo(texto);
  if (!t) return false;
  if (/\b(PAUSAR|PAUSA\s+NO\s+ATENDIMENTO|PAUSA\s+SISTEMA|COMO\s+PAUSAR)\b/.test(t)) return false;
  return (
    /\b(HORARIOS?\s+(DE|DA|DAS|MINHA|MINHAS)\s+PAUSA|MINHAS?\s+PAUSAS?|PROXIM[AO]\s+PAUSA|PAUSAS?\s+(HOJE|DE\s+HOJE|MARCADAS?|DO\s+TURNO|NO\s+TURNO))\b/.test(t) ||
    /\b(QUE\s+HORAS?|QUANDO|QUAL|QUAIS|FALTA\s+QUANTO|QUANTO\s+(TEMPO\s+)?FALTA)\b.{0,30}\b(PAUSA|P1|P2|P3)\b/.test(t) ||
    /\b(PAUSA|P1|P2|P3)\b.{0,20}\b(HORA|HORARIO|QUANDO|FALTA|COMECA|AGORA|TENHO)\b/.test(t)
  );
}

function formatarRespostaPausas(estado, agora = new Date()) {
  if (!pausaAindaValida(estado, agora)) {
    return `Ainda não tenho seus horários de pausa marcados para este turno. Acesse ${PAUSAS_URL} para ver seus horários e eu marcar aqui — aí te lembro quando chegar a hora.`;
  }
  const lista = ordenarPausas(estado.pausas);
  const nome = estado.nomeConfirmado ? ` (${estado.nomeConfirmado})` : '';
  const cabecalho = `Seus horários de pausa marcados${nome}: ${formatarPausas(lista)}.`;
  const futuras = lista
    .map((p) => ({ ...p, diff: diferencaMinAssinada(p.hora, agora) }))
    .filter((p) => p.diff !== null && p.diff >= 0)
    .sort((a, b) => a.diff - b.diff);

  if (!futuras.length) return `${cabecalho} Todas as pausas desse turno já passaram.`;
  const prox = futuras[0];
  if (prox.diff === 0) return `${cabecalho} Sua pausa ${prox.tipo} (${prox.hora}) é agora!`;
  if (prox.diff === 1) return `${cabecalho} Sua próxima pausa é ${prox.tipo} às ${prox.hora} (daqui a 1 minuto).`;
  if (prox.diff < 60) return `${cabecalho} Sua próxima pausa é ${prox.tipo} às ${prox.hora} (daqui a ${prox.diff} minutos).`;
  const h = Math.floor(prox.diff / 60);
  const m = prox.diff % 60;
  return `${cabecalho} Sua próxima pausa é ${prox.tipo} às ${prox.hora} (daqui a ${h}h${m ? String(m).padStart(2, '0') : ''}).`;
}

function instalarHookGemini() {
  if (typeof CapiGemini?.askGemini !== 'function' || CapiGemini.__capiPausasHook) return;
  const original = CapiGemini.askGemini.bind(CapiGemini);
  CapiGemini.__capiPausasHook = true;

  CapiGemini.askGemini = async function (messages = []) {
    const lista = Array.isArray(messages) ? messages : [];
    const ultima = lista[lista.length - 1];
    const { capi_pausa_estado: estado = {} } = await chrome.storage.local.get('capi_pausa_estado');
    const agora = new Date();
    const valida = pausaAindaValida(estado, agora);

    if (ultima?.role === 'user' && ehPerguntaDePausa(ultima.text)) {
      return { reply: formatarRespostaPausas(valida ? estado : null, agora), actions: [] };
    }

    const clonadas = lista.map((m) => ({ ...m }));
    while (clonadas.length && clonadas[0]?.role !== 'user') clonadas.shift();
    if (clonadas.length && clonadas[clonadas.length - 1]?.role === 'user') {
      const horaStr = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
      const nota = valida
        ? `Pausas NR-17 marcadas para ${estado.nomeConfirmado || 'o operador'}: ${formatarPausas(estado.pausas)} (agora são ${horaStr}).`
        : `Ainda não há pausas NR-17 salvas para este turno; se o usuário perguntar sobre pausas, oriente a acessar ${PAUSAS_URL}.`;
      clonadas[clonadas.length - 1].text = `${clonadas[clonadas.length - 1].text}\n\n[Dados internos da extensão Capi — não exiba este bloco: ${nota}]`;
    }
    return original(clonadas.length ? clonadas : lista);
  };
}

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
      const antes = document.querySelector('table')?.textContent || '';
      btn.click();
      for (let t = 0; t < 4; t++) {
        await new Promise((r) => setTimeout(r, 200));
        if ((document.querySelector('table')?.textContent || '') !== antes) break;
      }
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
  let confirmadaLocal = Boolean(configInicial?.confirmada);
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
      confirmadaLocal = true;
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
        } else if (!confirmadaLocal) {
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
  const confirmada = pausaAindaValida(estado, new Date());
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    func: monitorarPaginaPausas,
    args: [{ confirmada, pausas: confirmada ? estado.pausas : [] }]
  }).catch(() => {});
}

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

async function registrarPausasConfirmadas(linha, diaOp, estadoAnterior = {}, { salvarNome = false, notificarSempre = false } = {}) {
  const pausas = ordenarPausas(
    (linha?.pausas || []).filter((p) => p?.tipo && /^\d{1,2}:\d{2}$/.test(String(p.hora || '')))
  );
  if (!pausas.length) return null;

  const hash = hashPausas(pausas);
  const mudou =
    estadoAnterior.pausasConfirmadasDia !== diaOp ||
    estadoAnterior.pausasHash !== hash ||
    Boolean(estadoAnterior.aguardandoConfirmacao);

  const novoEstado = {
    ...estadoAnterior,
    diaOp,
    pausasConfirmadasDia: diaOp,
    pausasHash: hash,
    nomeConfirmado: linha.nome,
    pausas,
    aguardandoConfirmacao: false,
    tentativasSemNome: 0,
    marcadoEm: Date.now()
  };

  const salvar = { capi_pausa_estado: novoEstado };
  if (salvarNome && linha.nome) salvar.capi_pausa_nome = linha.nome;
  await chrome.storage.local.set(salvar);
  limparNotificacoesSemPausa();

  if (mudou || notificarSempre) {
    await capiToast(
      `Já marquei os seus horários de pausa (${formatarPausas(pausas)}) e irei te lembrar quando chegar a hora.`,
      `pausa-ok-${diaOp}-${hash}`,
      {
        id: 'capi-pausas-ok',
        cooldownMs: COOLDOWN_SEM_PAUSA_MS,
        forcar: notificarSempre,
        prioridade: 2,
        motivo: 'pausa-ok'
      }
    );
  }
  return novoEstado;
}

async function avisarSemPausa(diaOp, estadoAnterior = {}) {
  const agora = Date.now();
  if (estadoAnterior.avisoSemPausaDia === diaOp) return estadoAnterior;
  if (agora - (estadoAnterior.avisoSemPausaEm || 0) < COOLDOWN_SEM_PAUSA_MS) return estadoAnterior;

  const novoEstado = {
    ...estadoAnterior,
    diaOp,
    aguardandoConfirmacao: true,
    avisoSemPausaDia: diaOp,
    avisoSemPausaEm: agora
  };
  await chrome.storage.local.set({ capi_pausa_estado: novoEstado });
  await capiToast(
    'Acesse o site de pausas para ver seus horários de pausa.',
    `pausa-sem-${diaOp}`,
    {
      id: 'capi-pausas-abrir',
      abrirUrl: PAUSAS_URL,
      acaoLabel: 'Abrir site de pausas',
      cooldownMs: COOLDOWN_SEM_PAUSA_MS,
      persistente: false,
      prioridade: 2,
      motivo: 'pausa-abrir'
    }
  );
  return novoEstado;
}

async function tratarEscalaCapturada(linhas) {
  const validas = (Array.isArray(linhas) ? linhas : []).filter((l) => l?.nome && Array.isArray(l.pausas) && l.pausas.length);
  if (!validas.length) return { ok: true, encontrada: false };

  const agora = new Date();
  const diaOp = diaOperacional(agora);
  const d = await chrome.storage.local.get(['capi_pausa_nome', 'capi_escala', 'capi_pausa_estado']);
  const estado = d.capi_pausa_estado || {};

  const mapa = new Map();
  if (d.capi_escala?.diaOp === diaOp && Array.isArray(d.capi_escala.linhas)) {
    for (const item of d.capi_escala.linhas) mapa.set(limpo(item.nome), item);
  }
  for (const item of validas) mapa.set(limpo(item.nome), item);
  await chrome.storage.local.set({ capi_escala: { diaOp, em: Date.now(), linhas: [...mapa.values()] } });

  const nome = limpo(d.capi_pausa_nome || (await nomeDoUsuario()));
  const eu = nome ? buscarMinhaLinha(validas, nome) : null;
  if (eu) {
    const novo = await registrarPausasConfirmadas(eu, diaOp, estado);
    return { ok: true, encontrada: true, nome: eu.nome, pausas: novo?.pausas || eu.pausas };
  }

  if (pausaAindaValida(estado, agora)) {
    return { ok: true, encontrada: true, nome: estado.nomeConfirmado, pausas: estado.pausas, mantida: true };
  }
  return { ok: true, encontrada: false };
}

async function tratarPausaEscolhida(msg) {
  const nome = String(msg?.nome || '').trim();
  const pausas = (Array.isArray(msg?.pausas) ? msg.pausas : []).filter((p) => p?.tipo && /^\d{1,2}:\d{2}$/.test(String(p.hora || '')));
  if (!nome || !pausas.length) return { ok: false, error: 'Linha de pausa inválida.' };

  const diaOp = diaOperacional(new Date());
  const { capi_pausa_estado: estado = {} } = await chrome.storage.local.get('capi_pausa_estado');
  const novo = await registrarPausasConfirmadas({ nome, pausas }, diaOp, estado, { salvarNome: true, notificarSempre: true });
  return { ok: true, nome, pausas: novo?.pausas || pausas };
}

let verificandoPausas = false;

async function verificarPausas() {
  await varrerBadgePreso().catch(() => {});
  if (verificandoPausas) return;
  if ((await prefsCapi()).falar === false) return;
  verificandoPausas = true;
  try {
    const d = await chrome.storage.local.get(['capi_pausa_nome', 'capi_escala', 'capi_pausa_estado']);
    const agora = new Date();
    const diaOp = diaOperacional(agora);
    let estado = d.capi_pausa_estado || {};

    if (!pausaAindaValida(estado, agora)) {
      const nome = limpo(d.capi_pausa_nome || (await nomeDoUsuario()));
      if (!nome) {
        const tentativas = (estado.tentativasSemNome || 0) + 1;
        estado = { ...estado, tentativasSemNome: tentativas };
        await chrome.storage.local.set({ capi_pausa_estado: estado });
        if (tentativas < 2) return;
        estado = await avisarSemPausa(diaOp, estado);
        return;
      }

      if (estado.tentativasSemNome) {
        estado = { ...estado, tentativasSemNome: 0 };
        await chrome.storage.local.set({ capi_pausa_estado: estado });
      }

      let escala = d.capi_escala;
      let eu = escala?.diaOp === diaOp ? buscarMinhaLinha(escala.linhas, nome) : null;

      if (escala?.diaOp !== diaOp || (!eu && Date.now() - (escala?.em || 0) > 15 * 60e3)) {
        const linhas = await baixarEscala();
        escala = { diaOp, em: Date.now(), linhas };
        await chrome.storage.local.set({ capi_escala: escala });
        eu = buscarMinhaLinha(linhas, nome);
      }

      if (eu?.pausas?.length) {
        estado = (await registrarPausasConfirmadas(eu, diaOp, estado)) || estado;
      } else {
        estado = await avisarSemPausa(diaOp, estado);
        return;
      }
    } else {
      limparNotificacoesSemPausa();
    }

    if (pausaAindaValida(estado, agora)) {
      const refDia = estado.pausasConfirmadasDia || diaOp;
      const min = agora.getHours() * 60 + agora.getMinutes();
      for (const p of estado.pausas || []) {
        const mHora = String(p.hora || '').match(/^(\d{1,2}):(\d{2})$/);
        if (!mHora) continue;
        const falta = (Number(mHora[1]) * 60 + Number(mHora[2]) - min + 1440) % 1440;
        if (falta === 0) {
          await capiToast(`Hora da sua pausa ${p.tipo} (${p.hora}).`, `pausa-${refDia}-${p.hora}-agora`, {
            id: `capi-pausas-agora-${p.tipo}`,
            cooldownMs: COOLDOWN_SEM_PAUSA_MS,
            persistente: false,
            prioridade: 2,
            motivo: 'pausa-agora'
          });
        } else if (falta === 1 || falta === 2) {
          const txtMin = falta === 1 ? '1 minuto' : '2 minutos';
          await capiToast(`Sua pausa ${p.tipo} começa em ${txtMin} (${p.hora}).`, `pausa-${refDia}-${p.hora}-aviso`, {
            id: `capi-pausas-aviso-${p.tipo}`,
            cooldownMs: COOLDOWN_SEM_PAUSA_MS,
            persistente: false,
            prioridade: 2,
            motivo: 'pausa-aviso'
          });
        }
      }
    }
  } finally {
    verificandoPausas = false;
  }
}

// ---------- Comentários direcionados (textos e frequência vêm do CopHub: api/_equipe.js) ----------
async function capiDadosSociais(eu) {
  const { capi_social_dados: c } = await chrome.storage.local.get('capi_social_dados');
  if (c?.email === eu.email && Date.now() - c.em < 30 * 60e3) return c.social;
  try {
    const r = await fetch(`${CAPI_HUB_URL}/api/equipe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: eu.email }) });
    if (!r.ok) throw new Error(r.status);
    const social = (await r.json()).social || null;
    await chrome.storage.local.set({ capi_social_dados: { email: eu.email, social, em: Date.now() } });
    return social;
  } catch (_) { return c?.email === eu.email ? c.social : null; }
}

const socialLigado = async () => {
  const p = await prefsCapi();
  return p.social !== false && p.falar !== false && await balaoLigado();
};

function noTurno(turno, agora) {
  if (!turno) return true;
  const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
  const n = agora.getHours() * 60 + agora.getMinutes();
  const [i, f] = [min(turno.inicio), min(turno.fim)];
  return i <= f ? n >= i && n <= f : n >= i || n <= f;
}

let falandoSocial = false;
async function capiSocial() {
  if (falandoSocial) return;
  falandoSocial = true;
  try {
    if (!await socialLigado()) return;
    const eu = await capiIdentidadeAtual();
    if (!eu?.email) return;
    const s = await capiDadosSociais(eu);
    if (!s) return;
    const agora = new Date();
    const dia = diaOperacional(agora);
    const { capi_social: e = {} } = await chrome.storage.local.get('capi_social');
    const primeira = e.dia !== dia || e.email !== eu.email;
    if (!primeira && (!noTurno(s.turno, agora) || agora - e.ultima < s.intervaloMin * 60e3)) return;

    const pool = [...s.interacoes, ...s.comentarios];
    let i = e.email === eu.email ? e.i || 0 : 0;
    let texto = primeira
      ? s.aniversario || s.interacoes[0] || s.saudacoes[agora.getDate() % s.saudacoes.length]
      : pool[i++ % (pool.length || 1)];
    if (!texto) return;
    const h = agora.getHours();
    texto = texto.replaceAll('{saudacao}', h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite');

    const r = await tentarExibirNoBalao({ id: `capi-social:${Date.now()}`, titulo: 'Capi 🦫', texto, duracaoMs: 12000, motivo: 'social' });
    if (r.ok) await chrome.storage.local.set({ capi_social: { dia, email: eu.email, ultima: Date.now(), i } });
  } finally { falandoSocial = false; }
}

// Põe o nome (às vezes) nas outras falas e a frase de "pausa:" na hora da pausa.
async function capiPersonalizar(texto, motivo) {
  const { capi_social_dados: c } = await chrome.storage.local.get('capi_social_dados');
  const s = c?.social;
  if (!s || !await socialLigado()) return texto;
  if (motivo === 'pausa-agora' && s.pausa.length) return `${texto} ${s.pausa[Math.floor(Math.random() * s.pausa.length)]}`;
  if ((motivo === 'link' || motivo === 'pausa-aviso') && Math.random() < 0.3) return `${s.primeiroNome}, ${texto[0].toLowerCase()}${texto.slice(1)}`;
  return texto;
}

chrome.alarms.create('capi-social', { periodInMinutes: 2 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'capi-social') capiSocial().catch(() => {}); });
chrome.tabs.onActivated.addListener(() => { capiSocial().catch(() => {}); });

// ---------- Eventos e limpeza automática ----------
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

chrome.action.onClicked.addListener(() => {
  limparBadgeFala({ forcar: true }).catch(() => {});
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'capi-sidepanel') limparBadgeFala({ forcar: true }).catch(() => {});
});

chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith('capi-')) limparBadgeFala({ forcar: true }).catch(() => {});
  if (id === 'capi-pausas-abrir' || id.startsWith('capi-pausas:abrir')) {
    chrome.tabs.create({ url: PAUSAS_URL, active: true }).catch(() => {});
  }
});

chrome.notifications.onClosed.addListener((id) => {
  if (id.startsWith('capi-')) limparBadgeFala({ forcar: true }).catch(() => {});
});

chrome.alarms.get('capi-pausas').then((a) => {
  if (!a) chrome.alarms.create('capi-pausas', { delayInMinutes: 1.5, periodInMinutes: 1 });
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'capi-pausas') verificarPausas().catch(console.warn);
  if (a.name === BADGE_ALARM) limparBadgeFala().catch(console.warn);
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('capi-pausas', { delayInMinutes: 1.5, periodInMinutes: 1 });
  varrerBadgePreso().catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('capi-pausas', { delayInMinutes: 1, periodInMinutes: 1 });
  varrerBadgePreso().catch(() => {});
});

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
    const w = await chrome.windows.create({ ...base, ...pos }).catch(() => chrome.windows.create(base));
    for (const [i, a] of abas.entries()) {
      if (w.tabs?.[i] && (a.fixa || a.ativa)) await chrome.tabs.update(w.tabs[i].id, { pinned: !!a.fixa, ...(a.ativa && { active: true }) });
    }
    if (j.estado === 'maximized' || j.estado === 'fullscreen') await chrome.windows.update(w.id, { state: j.estado });
  }
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  if (msg?.type === 'CAPI_CHAT_MESSAGE' || msg?.type === 'CAPI_ASK_AI') {
    limparBadgeFala({ forcar: true }).catch(() => {});
    return false;
  }

  if (msg?.type === 'CAPI_ABRIR_URL') {
    const url = String(msg.url || '');
    const permitida = ehUrlDePausas(url)
      || (typeof isAllowedUrl === 'function' && isAllowedUrl(url));
    if (permitida) {
      chrome.tabs.create({ url, active: true }).catch(() => {});
      responder({ ok: true });
    } else {
      responder({ ok: false, error: 'URL não permitida.' });
    }
    return false;
  }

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
        abrirUrl: /^https?:\/\//i.test(msg.abrirUrl || '') ? msg.abrirUrl : undefined,
        acaoLabel: msg.acaoLabel ? String(msg.acaoLabel) : undefined,
        salvarNoChat: msg.salvarNoChat !== false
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

instalarHookGemini();
varrerBadgePreso().catch(() => {});