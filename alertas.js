// Avisos insistentes: repetem até o usuário ver a mensagem ou fazer o que ela pede.
const CAPI_PABX_URL = '*://pabxip.copom.pmpr.parana/*';
const CAPI_REPETIR_MIN = { pabx: 1, msg: 2, pausas: 5 };

async function capiMarcarLidas(filtro) {
  const { capi_inbox = [] } = await chrome.storage.local.get('capi_inbox');
  await chrome.storage.local.set({ capi_inbox: capi_inbox.map((n) => (filtro(n) ? { ...n, read: true } : n)) });
  await syncImportantBadge();
}

async function capiCobrar() {
  const d = await chrome.storage.local.get(['capi_pabx', 'capi_inbox', 'capi_teams_unread', 'capi_pausa_estado', 'capi_cobrado']);
  const noPabx = (await chrome.tabs.query({ url: CAPI_PABX_URL })).length > 0;
  const pabx = noPabx || d.capi_pabx?.perdida ? d.capi_pabx || {} : {};
  const cobrado = d.capi_cobrado || {};
  const emLigacao = pabx.estado === 'CHAMADA' || pabx.estado === 'ATENDENDO';

  const avisar = async (tipo, id, title, message) => {
    if (Date.now() - (cobrado[tipo] || 0) < CAPI_REPETIR_MIN[tipo] * 60000 - 5000) return;
    cobrado[tipo] = Date.now();
    await chrome.notifications.clear(id);
    await chrome.notifications.create(id, { type: 'basic', iconUrl: capiIconeAtual(128), title, message, requireInteraction: true });
  };

  if (pabx.perdida) await avisar('pabx', 'capi-pabx-perdida', '📵 PABX indisponível', 'Você está INDISPONÍVEL no PABX. Volte a ficar disponível.');
  if (!emLigacao) { // não distrai durante o atendimento
    const fontes = await ensureDefaultImportantSource();
    const ativas = new Set(fontes.filter((f) => f.important !== false).map((f) => f.id));
    const pendente = [...(d.capi_inbox || []).filter((n) => !n.read), ...(d.capi_teams_unread || [])].find((n) => ativas.has(n.sourceId));
    if (pendente) await avisar('msg', `teams:${encodeURIComponent(pendente.sourceId)}:cobranca`, '🦫 Aviso importante não visto', `Abra o Teams: ${pendente.sourceLabel || pendente.nome || 'grupo importante'}.`);
    // Só cobra as pausas de quem está em turno (logado no PABX).
    if (pabx.estado && pabx.estado !== 'LOGIN' && !pausaAindaValida(d.capi_pausa_estado)) {
      await avisar('pausas', 'capi-pausas-abrir', '☕ Marque suas pausas', 'Abra o site de pausas e marque seus horários para eu te lembrar.');
    }
  }
  await chrome.storage.local.set({ capi_cobrado: cobrado });
}

chrome.alarms.get('capi-cobranca').then((a) => a || chrome.alarms.create('capi-cobranca', { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'capi-cobranca') capiCobrar().catch((e) => console.warn('[Capi] cobrança:', e)); });

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'CAPI_PABX' || !/^https?:\/\/pabxip\.copom\.pmpr\.parana[:/]/.test(sender.tab?.url || '')) return false;
  chrome.storage.local.get(['capi_cobrado']).then(async ({ capi_cobrado = {} }) => {
    if (!msg.perdida) await chrome.notifications.clear('capi-pabx-perdida');
    else delete capi_cobrado.pabx; // perdeu agora: avisa na hora
    await chrome.storage.local.set({ capi_pabx: { estado: msg.estado, perdida: msg.perdida, tabId: sender.tab.id }, capi_cobrado });
    await capiCobrar();
    if (!msg.perdida && msg.estado !== 'CHAMADA') return;
    const win = await chrome.windows.get(sender.tab.windowId).catch(() => null);
    if (win?.focused && sender.tab.active) return; // o aviso já aparece na própria tela do PABX
    await capiFocarPabx(sender.tab); // chamada tocando ou perdida: traz o PABX para a frente
    if (msg.estado === 'CHAMADA') await capiToast('📞 Chamada tocando no PABX!', 'pabx-chamada', { forcar: true, salvarNoChat: false });
  });
  return false;
});

async function capiFocarPabx(aba) {
  if (!aba) {
    const abas = await chrome.tabs.query({ url: CAPI_PABX_URL });
    const { capi_pabx } = await chrome.storage.local.get('capi_pabx');
    aba = abas.find((t) => t.id === capi_pabx?.tabId) || abas[0];
  }
  if (!aba) return null;
  await chrome.tabs.update(aba.id, { active: true });
  const win = await chrome.windows.get(aba.windowId);
  await chrome.windows.update(aba.windowId, { focused: true, drawAttention: true, ...(win.state === 'minimized' && { state: 'normal' }) });
  return aba;
}

// Alt+C: lê o número no PABX e escreve no CONTATO do SADE, sem trocar de aba nem de janela.
async function capiLerNumeroPabx() {
  const abas = await chrome.tabs.query({ url: CAPI_PABX_URL });
  if (!abas.length) return { ok: false, error: 'Não encontrei a aba do PABX aberta.' };
  const { capi_pabx } = await chrome.storage.local.get('capi_pabx');
  const aba = abas.find((t) => t.id === capi_pabx?.tabId) || abas[0]; // a que está avisando o estado do operador
  const pedir = () => chrome.tabs.sendMessage(aba.id, { type: 'CAPI_PABX_NUMERO' }, { frameId: 0 }).catch(() => null);
  let r = await pedir();
  if (!r && await ensureContentScriptReady(aba.id)) { // Capi atualizado com o PABX já aberto: religa sem recarregar a página
    await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ['pabx.js'] }).catch(() => {});
    r = await pedir();
  }
  return r || { ok: false, error: 'O PABX não respondeu. Quando não estiver em ligação, recarregue a página dele (F5).' };
}

async function capiAbaDoSade(origemTabId) {
  const { [SISTEMAS_KEY]: aprendidos = {} } = await chrome.storage.local.get(SISTEMAS_KEY);
  // Só o SADE de verdade (endereço ou site já aprendido): "sade" no título não basta, o telefone iria para outro site.
  const lista = (await listarAbasSistema()).filter(({ tab, sistema }) => sistema === 'sade'
    && (/harpya|syspm/i.test(tab.url.split(/[?#]/)[0]) || aprendidos[hostDe(tab.url)] === 'sade'));
  lista.sort((a, b) => (b.tab.id === origemTabId) - (a.tab.id === origemTabId) || b.ts - a.ts);
  return lista[0]?.tab || null;
}

async function capiPabxParaSade(origemTabId, aoLer) {
  let sade = null;
  const levar = async () => {
    const lido = await capiLerNumeroPabx();
    aoLer?.(lido);
    if (!lido.ok) return lido;
    sade = await capiAbaDoSade(origemTabId);
    if (!sade) return { ok: false, error: `Não encontrei a aba do SADE aberta. Número: ${lido.numero}` };
    const r = await ensureContentScriptReady(sade.id)
      && await chrome.tabs.sendMessage(sade.id, { type: 'CAPI_CONTATO', numero: lido.numero }, { frameId: 0 }).catch(() => null);
    return r || { ok: false, error: `A aba do SADE não respondeu. Número: ${lido.numero}` };
  };
  const r = await levar().catch((e) => ({ ok: false, error: `Não consegui enviar o número ao SADE (${e?.message || e}).` }));
  // O aviso sai onde o atalho foi usado e também no SADE (podem estar em telas diferentes).
  aoLer?.(r); // se falhou antes de ler, libera quem está esperando
  for (const id of new Set([origemTabId, sade?.id])) {
    if (typeof id === 'number') chrome.tabs.sendMessage(id, { type: 'CAPI_AVISO', texto: r.ok ? r.note : `⚠ ${r.error}` }, { frameId: 0 }).catch(() => {});
  }
}

async function capiPabxAcao(acao, origemTabId, aoLer) {
  if (acao === 'pabxCopiar') return capiPabxParaSade(origemTabId, aoLer);
  const aba = await capiFocarPabx();
  if (!aba) return capiToast('Não encontrei o PABX aberto neste navegador.', 'pabx-fechado', { forcar: true, salvarNoChat: false });
  const enviar = () => chrome.tabs.sendMessage(aba.id, { type: 'CAPI_PABX_CMD', acao });
  setTimeout(() => enviar().catch(async () => { // PABX aberto antes da atualização do Capi: religa e repete
    if (await ensureContentScriptReady(aba.id)) await enviar().catch(() => {});
  }), 200);
}
chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  if (msg?.type !== 'CAPI_PABX_ACAO') return false;
  if (msg.acao !== 'pabxCopiar') { capiPabxAcao(msg.acao, sender.tab?.id); return false; }
  let respondido = false;
  capiPabxAcao(msg.acao, sender.tab?.id, (r) => { if (!respondido) { respondido = true; responder({ numero: r.numero }); } });
  return true;
});
chrome.commands.onCommand.addListener((cmd, tab) => { if (cmd.startsWith('pabx')) capiPabxAcao(cmd, tab?.id); });

chrome.notifications.onClicked.addListener(async (id) => {
  if (id.startsWith('teams:')) {
    const fonte = decodeURIComponent(id.split(':')[1]);
    await capiMarcarLidas((n) => n.sourceId === fonte);
    const { capi_teams_unread = [] } = await chrome.storage.local.get('capi_teams_unread');
    await chrome.storage.local.set({ capi_teams_unread: capi_teams_unread.filter((p) => p.sourceId !== fonte) });
  }
  if (id === 'capi-pabx-perdida') {
    await capiFocarPabx();
  }
});
