// Ponte entre as páginas do CopHub e o Capi (roda só nos hosts do hub — ver content_scripts no manifest.json).
//   página -> window.postMessage({ source:'cophub', id, type, ... })
//   Capi   -> window.postMessage({ source:'capi-bridge', id, ok, ... })   (ver shared/capi-bridge.js do hub)
// Tipos aceitos: 'ping' (versão + sistema em uso), 'identidade' (conta do Teams), 'abrir-teams', 'abrir-teams-chat' ({url}), 'colar-sistema' ({texto, fonte}).
// O background revalida tudo (remetente = página do hub, link do Teams = /l/chat/...), então esta ponte só repassa.
(() => {
  if (window !== window.top || window.__capiHubBridge) return;
  window.__capiHubBridge = true;

  // A página usa isto para saber se o Capi está instalado e qual versão (botão "Baixar/Atualizar o Capi").
  document.documentElement.dataset.capiId = chrome.runtime.id;
  document.documentElement.dataset.capiVersion = chrome.runtime.getManifest().version;

  const PEDIDOS = {
    'layout-capturar': () => ({ type: 'HUB_LAYOUT_CAPTURAR' }),
    'layout-restaurar': (m) => ({ type: 'HUB_LAYOUT_RESTAURAR', layout: m.layout }),
    ping: () => ({ type: 'HUB_PING' }),
    identidade: () => ({ type: 'HUB_IDENTIDADE' }),
    'abrir-teams': () => ({ type: 'HUB_ABRIR_TEAMS' }),
    'abrir-teams-chat': (m) => ({ type: 'HUB_TEAMS_CHAT', url: String(m.url || '') }),
    'colar-sistema': (m) => ({ type: 'HUB_COLAR', texto: String(m.texto || ''), fonte: m.fonte === 'capi' ? 'capi' : 'copycom' })
  };

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window || !m || m.source !== 'cophub' || !m.id || typeof m.type !== 'string' || !PEDIDOS[m.type]) return;
    const responder = (r) => window.postMessage({ source: 'capi-bridge', id: m.id, ...(r || { ok: false, error: 'Sem resposta do Capi.' }) }, location.origin);
    try {
      chrome.runtime.sendMessage(PEDIDOS[m.type](m), (r) => {
        if (chrome.runtime.lastError) responder({ ok: false, error: 'O Capi foi atualizado: recarregue esta página (F5).' });
        else responder(r);
      });
    } catch (_) {
      responder({ ok: false, error: 'O Capi foi atualizado: recarregue esta página (F5).' });
    }
  });
})();
