// Capi 3.14: falas (balão/toast), pausas NR-17 e salvar/restaurar layout.
const PAUSAS_URL = 'https://analyst-relief-app.lovable.app/publico';
const PREFS_LAYOUT = ['capi_prefs', 'capi_theme', 'capi_colar_modo', 'capi_quickbar_ui', 'capi_quickbar_dir', 'capi_sistema_pref', 'c2s_separator'];

const prefsCapi = async () => (await chrome.storage.local.get('capi_prefs')).capi_prefs || {};

// "Capi muda": nenhuma notificação sai quando a preferência está desligada.
const notificarOriginal = chrome.notifications.create.bind(chrome.notifications);
chrome.notifications.create = async (...args) => ((await prefsCapi()).falar === false ? '' : notificarOriginal(...args));

// Sem balão na tela: toast do sistema + selo no ícone da extensão.
async function capiToast(texto, chave = texto) {
  if ((await prefsCapi()).falar === false) return;
  const { capi_ditas: ditas = {} } = await chrome.storage.local.get('capi_ditas');
  const agora = Date.now();
  if (agora - (ditas[chave] || 0) < 4 * 3600e3) return;
  for (const k in ditas) if (agora - ditas[k] > 864e5) delete ditas[k];
  ditas[chave] = agora;
  await chrome.storage.local.set({ capi_ditas: ditas });
  await chrome.action.setBadgeText({ text: '💬' });
  await chrome.action.setTitle({ title: `Capi: ${texto}` });
  await chrome.notifications.create(`capi-fala:${agora}`, { type: 'basic', iconUrl: 'icons/capi-icon-default-128.png', title: 'Capi 🦫', message: texto });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 20000);
}

// ---------- Pausas ----------
const limpo = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

function lerEscala() { // roda dentro da página de pausas
  const linhas = [...document.querySelectorAll('tr')].map((tr) => [...tr.cells].map((c) => c.textContent.trim()));
  const horas = linhas.find((l) => l.filter((c) => /^\d\d:\d\d$/.test(c)).length > 5);
  if (!horas) return null;
  return linhas.filter((l) => l.some((c) => /^P\d$/.test(c))).map((l) => {
    const pausas = [];
    l.forEach((c, i) => { if (/^P\d$/.test(c) && l[i - 1] !== c) pausas.push({ tipo: c, hora: horas[i] }); });
    return { nome: l[0].replace(/Trilha.*$/i, '').trim(), pausas };
  });
}

async function baixarEscala() {
  const tab = await chrome.tabs.create({ url: PAUSAS_URL, active: false });
  try {
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: lerEscala }).catch(() => [null]);
      if (res?.result?.length) return res.result;
    }
    return null;
  } finally { chrome.tabs.remove(tab.id).catch(() => {}); }
}

// Quem é o usuário: e-mail do Teams comparado com o cadastro da equipe (cophub/api/_equipe.js).
async function nomeDoUsuario() {
  const eu = (await capiIdentidadeAtual()) || (await capiIdentidadeAtual({ atualizar: true }));
  if (!eu?.email) return eu?.name || '';
  const { capi_equipe_eu: cache } = await chrome.storage.local.get('capi_equipe_eu');
  if (cache?.email === eu.email && Date.now() - cache.em < 6 * 3600e3) return cache.nome;
  try {
    const r = await fetch(`${CAPI_HUB_URL}/api/equipe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: eu.email }) });
    if (!r.ok) throw new Error(r.status);
    const nome = (await r.json()).nome || eu.name || '';
    await chrome.storage.local.set({ capi_equipe_eu: { email: eu.email, nome, em: Date.now() } });
    return nome;
  } catch (_) { return eu.name || ''; }
}

async function verificarPausas() {
  if ((await prefsCapi()).falar === false) return;
  const d = await chrome.storage.local.get(['capi_pausa_nome', 'capi_escala']);
  const nome = limpo(d.capi_pausa_nome || (await nomeDoUsuario()));
  if (!nome) return;
  const agora = new Date();
  const turno = `${agora.toDateString()}-${Math.floor(agora.getHours() / 6)}`;
  let escala = d.capi_escala;
  if (escala?.turno !== turno || (!escala.linhas && Date.now() - escala.em > 15 * 60e3)) {
    escala = { turno, em: Date.now(), linhas: await baixarEscala() };
    await chrome.storage.local.set({ capi_escala: escala });
  }
  const meus = nome.split(/\s+/);
  const eu = escala.linhas?.find((l) => limpo(l.nome).split(/\s+/).every((p) => meus.includes(p)));
  const min = agora.getHours() * 60 + agora.getMinutes();
  for (const p of eu?.pausas || []) {
    const [h, m] = p.hora.split(':').map(Number);
    const falta = (h * 60 + m - min + 1440) % 1440;
    if (falta === 0 || falta === 2) {
      const texto = falta ? `Sua pausa ${p.tipo} começa em 2 minutos (${p.hora}).` : `Hora da sua pausa ${p.tipo} (${p.hora}).`;
      await capiToast(texto, `${turno}-${p.hora}-${falta}`);
    }
  }
}
chrome.alarms.get('capi-pausas').then((a) => a || chrome.alarms.create('capi-pausas', { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'capi-pausas') verificarPausas().catch(console.warn); });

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
  const acoes = { HUB_LAYOUT_CAPTURAR: capturarLayout, HUB_LAYOUT_RESTAURAR: () => restaurarLayout(msg.layout || {}) };
  if (msg?.type === 'CAPI_FALAR') { capiToast(String(msg.texto || '')); return false; }
  if (!acoes[msg?.type] || !remetenteDoHub(sender)) return false;
  acoes[msg.type]().then(responder, (e) => responder({ ok: false, error: e.message }));
  return true;
});
