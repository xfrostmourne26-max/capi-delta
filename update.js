(() => {
  const $ = (id) => document.getElementById(id);
  const cfg = CAPI_CONFIG;
  const cur = chrome.runtime.getManifest().version;
  let dirHandle = null;
  let latest = null;

  chrome.storage.local.get('capi_theme', (r) => document.documentElement.setAttribute('data-theme', r.capi_theme === 'dark' ? 'dark' : 'light'));
  $('btn-zip').href = `https://github.com/${cfg.GITHUB_REPO}/archive/refs/heads/${cfg.GITHUB_BRANCH}.zip`;

  const say = (t, cls = '') => { $('msg').textContent = t; $('msg').className = cls; };
  const refreshButtons = () => { $('btn-go').disabled = !dirHandle; };

  async function init() {
    const isStore = Boolean(chrome.runtime.getManifest().update_url);
    const info = await chrome.runtime.sendMessage({ type: 'CAPI_UPDATE_NOW', checkOnly: true }).catch(() => null);
    latest = info?.latestVersion || null;
    $('ver').textContent = latest && latest !== cur
      ? `Versão instalada: v${cur} → nova versão disponível: v${latest}`
      : `Versão instalada: v${cur}${latest ? ' (já é a mais recente)' : ''}`;
    if (isStore) { say('Esta cópia foi instalada pela loja: ela se atualiza sozinha. Nada a fazer aqui.', 'ok'); return; }

    dirHandle = await CapiUpdater.loadHandle().catch(() => null);
    $('folder').textContent = dirHandle ? `Pasta escolhida: ${dirHandle.name}` : 'Nenhuma pasta escolhida ainda.';
    refreshButtons();
  }

  $('btn-pick').addEventListener('click', async () => {
    try {
      const h = await window.showDirectoryPicker({ id: 'capi-ext', mode: 'readwrite' });
      const m = await CapiUpdater.verifyFolder(h);
      if (!m) return say('Essa pasta não é a do Capi (não achei o manifest.json do “Capi” nela).', 'err');
      await CapiUpdater.saveHandle(h);
      dirHandle = h;
      $('folder').textContent = `Pasta escolhida: ${h.name} (v${m.version})`;
      say('Pasta ok. Agora clique em “Atualizar agora”.', 'ok');
      refreshButtons();
    } catch (err) {
      if (err?.name !== 'AbortError') say(`Não consegui abrir a pasta: ${err.message}`, 'err');
    }
  });

  $('btn-go').addEventListener('click', async () => {
    if (!dirHandle) return;
    $('btn-go').disabled = true;
    try {
      if (!(await CapiUpdater.ensurePermission(dirHandle))) throw new Error('Permissão de escrita negada na pasta.');
      say('Baixando arquivos do GitHub…');
      const res = await CapiUpdater.updateNow(dirHandle, cfg, {
        onProgress: (i, n, name) => { $('bar').style.width = `${Math.round((i / n) * 100)}%`; say(`Baixando ${i}/${n}: ${name}`); }
      });
      say(`✓ Atualizado para a v${res.version} (${res.files} arquivos). Recarregando o Capi…`, 'ok');
      await chrome.storage.local.remove('capi_update_info');
      setTimeout(() => chrome.runtime.reload(), 900);
    } catch (err) {
      say(`⚠️ ${err.message}\nSe persistir, use “Baixar .zip (manual)” e substitua os arquivos.`, 'err');
      $('btn-go').disabled = false;
    }
  });

  init();
})();
