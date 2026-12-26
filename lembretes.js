// Lembretes personalizados ("me avise sobre X daqui Y"). Usam chrome.alarms: sobrevivem a fechar a aba.
const CAPI_LEMB = 'capi-lembrete:';

chrome.runtime.onMessage.addListener((msg, _s, responder) => {
  if (!String(msg?.type).startsWith('CAPI_LEMBRETE_')) return;
  (async () => {
    const { capi_lembretes: lista = {} } = await chrome.storage.local.get('capi_lembretes');
    if (msg.type === 'CAPI_LEMBRETE_CRIAR') {
      const min = Number(msg.min);
      const texto = String(msg.texto || '').trim().slice(0, 200);
      if (!texto || !(min >= 0.5 && min <= 10080)) return responder({ ok: false, error: 'Use um tempo entre 1 minuto e 7 dias.' });
      const id = `${Date.now()}`;
      lista[id] = { texto, quando: Date.now() + min * 60000 };
      await chrome.alarms.create(CAPI_LEMB + id, { when: lista[id].quando });
    }
    if (msg.type === 'CAPI_LEMBRETE_APAGAR') {
      delete lista[msg.id];
      await chrome.alarms.clear(CAPI_LEMB + msg.id);
    }
    await chrome.storage.local.set({ capi_lembretes: lista });
    responder({ ok: true, lista });
  })();
  return true;
});

chrome.alarms.onAlarm.addListener(async (a) => {
  if (!a.name.startsWith(CAPI_LEMB)) return;
  const id = a.name.slice(CAPI_LEMB.length);
  const { capi_lembretes: lista = {} } = await chrome.storage.local.get('capi_lembretes');
  const item = lista[id];
  if (!item) return;
  delete lista[id];
  await chrome.storage.local.set({ capi_lembretes: lista });
  const { tab } = await obterAbaFocadaParaBalao();
  if (tab && ehAbaScriptavelParaBalao(tab) && await balaoLigado()) {
    const r = await enviarTabComTimeout(tab.id, { type: 'CAPI_BALAO_FALAR', texto: `⏰ ${item.texto}`, persistente: true }, { frameId: 0 }, 750).catch(() => null);
    if (r?.ok) return;
  }
  // Notificação fixa: um lembrete pedido pela pessoa não pode sumir sozinho.
  chrome.notifications.create(a.name, { type: 'basic', iconUrl: capiIconeAtual(128), title: '⏰ Lembrete da Capi', message: item.texto, requireInteraction: true });
});
