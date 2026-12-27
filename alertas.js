// Avisos insistentes: repetem até o usuário ver a mensagem ou fazer o que ela pede.
const CAPI_PABX_URL = 'https://pabxip.copom.pmpr.parana/*';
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
  if (msg?.type !== 'CAPI_PABX' || !sender.tab?.url?.startsWith(CAPI_PABX_URL.slice(0, -1))) return false;
  chrome.storage.local.get(['capi_cobrado']).then(async ({ capi_cobrado = {} }) => {
    if (!msg.perdida) await chrome.notifications.clear('capi-pabx-perdida');
    else delete capi_cobrado.pabx; // perdeu agora: avisa na hora
    await chrome.storage.local.set({ capi_pabx: { estado: msg.estado, perdida: msg.perdida, tabId: sender.tab.id }, capi_cobrado });
    await capiCobrar();
    const win = await chrome.windows.get(sender.tab.windowId).catch(() => null);
    if (win?.focused && sender.tab.active) return; // o aviso já aparece na própria tela do PABX
    if (msg.perdida) await chrome.windows.update(sender.tab.windowId, { drawAttention: true });
    else if (msg.estado === 'CHAMADA') await capiToast('📞 Chamada tocando no PABX!', 'pabx-chamada', { forcar: true, salvarNoChat: false });
  });
  return false;
});

async function capiPabxAcao(acao) {
  const [aba] = await chrome.tabs.query({ url: CAPI_PABX_URL });
  if (!aba) return;
  const win = await chrome.windows.get(aba.windowId);
  await chrome.windows.update(aba.windowId, win.state === 'minimized' ? { focused: true, state: 'normal' } : { focused: true });
  await chrome.tabs.update(aba.id, { active: true });
  setTimeout(() => chrome.tabs.sendMessage(aba.id, { type: 'CAPI_PABX_CMD', acao }).catch(() => {}), 250);
}
chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === 'CAPI_PABX_ACAO') capiPabxAcao(msg.acao); return false; });
chrome.commands.onCommand.addListener((cmd) => { if (cmd.startsWith('pabx')) capiPabxAcao(cmd); });

chrome.notifications.onClicked.addListener(async (id) => {
  if (id.startsWith('teams:')) {
    const fonte = decodeURIComponent(id.split(':')[1]);
    await capiMarcarLidas((n) => n.sourceId === fonte);
    const { capi_teams_unread = [] } = await chrome.storage.local.get('capi_teams_unread');
    await chrome.storage.local.set({ capi_teams_unread: capi_teams_unread.filter((p) => p.sourceId !== fonte) });
  }
  if (id === 'capi-pabx-perdida') {
    const [aba] = await chrome.tabs.query({ url: CAPI_PABX_URL });
    if (aba) { await chrome.windows.update(aba.windowId, { focused: true }); await chrome.tabs.update(aba.id, { active: true }); }
  }
});
