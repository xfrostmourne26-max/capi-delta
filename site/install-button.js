// Cole no site do CopomPlus. Um único botão: instala (1ª vez) ou atualiza (se já instalada).
// 1) Troque EXTENSION_ID pelo ID da extensão (fixo depois de publicada na loja).
// 2) Troque os links das lojas pelos seus.
const CAPI = {
  EXTENSION_ID: 'kjedfeekicilimiennackbacephaibbh',
  CHROME_STORE: 'https://chromewebstore.google.com/detail/capidelta/kjedfeekicilimiennackbacephaibbh',
  EDGE_STORE: 'https://microsoftedge.microsoft.com/addons/detail/capidelta/kjedfeekicilimiennackbacephaibbh',
  GITHUB_FALLBACK: 'https://github.com/SEU_USUARIO/capi-delta/releases/latest'
};

function capiSend(msg) {
  return new Promise((resolve) => {
    try {
      if (!window.chrome?.runtime?.sendMessage) return resolve(null);
      chrome.runtime.sendMessage(CAPI.EXTENSION_ID, msg, (res) => {
        void chrome.runtime.lastError; // evita erro no console quando não instalada
        resolve(res || null);
      });
    } catch (_) { resolve(null); }
  });
}

function capiStoreUrl() {
  return /Edg\//.test(navigator.userAgent) ? CAPI.EDGE_STORE : CAPI.CHROME_STORE;
}

async function capiInstallOrUpdate(button) {
  const setText = (t) => { if (button) button.textContent = t; };
  const ping = await capiSend({ type: 'PING_EXTENSION' });

  if (!ping?.installed) {               // não instalada -> loja (1 clique em "Adicionar")
    window.open(capiStoreUrl(), '_blank', 'noopener');
    return;
  }

  setText('Verificando…');              // instalada -> atualiza
  const r = await capiSend({ type: 'UPDATE_NOW' });
  if (r?.updating) setText('Atualizando… 🦫');
  else if (r?.updateAvailable) { setText('Nova versão — baixar'); window.open(r.releaseUrl || CAPI.GITHUB_FALLBACK, '_blank', 'noopener'); }
  else setText(`capi-delta v${ping.version} ✓ atualizada`);
}

// Exemplo: troca o texto do botão conforme o estado.
(async () => {
  const btn = document.getElementById('capi-install-btn');
  if (!btn) return;
  const ping = await capiSend({ type: 'PING_EXTENSION' });
  btn.textContent = ping?.installed ? `Atualizar capi-delta (v${ping.version})` : 'Instalar capi-delta 🦫';
  btn.addEventListener('click', () => capiInstallOrUpdate(btn));
})();
