// =====================================================================
// Capi — atualizador GRÁTIS (sem loja): baixa os arquivos do GitHub e grava NA PASTA da extensão
// descompactada (File System Access API; o usuário escolhe a pasta uma única vez), depois recarrega.
// Usado por update.html. Funções puras recebem fetch/handles por parâmetro (testáveis).
// =====================================================================
const CapiUpdater = (() => {
  const DB = 'capi_updater';
  const IGNORE = [/(^|\/)\./, /^README/i, /^LICENSE/i, /^docs\//i, /^scripts\//i, /^site\//i, /^server\//i, /\.md$/i];

  function idb() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('h');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function saveHandle(handle) {
    const db = await idb();
    return new Promise((res, rej) => {
      const tx = db.transaction('h', 'readwrite');
      tx.objectStore('h').put(handle, 'dir');
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  }
  async function loadHandle() {
    const db = await idb();
    return new Promise((res, rej) => {
      const q = db.transaction('h').objectStore('h').get('dir');
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => rej(q.error);
    });
  }

  const prefix = (cfg) => (cfg.GITHUB_SUBDIR ? cfg.GITHUB_SUBDIR.replace(/^\/+|\/+$/g, '') + '/' : '');

  /** Lista os arquivos da extensão no GitHub (caminho relativo à pasta da extensão). */
  async function listRemoteFiles(cfg, fetchFn = fetch) {
    const r = await fetchFn(`https://api.github.com/repos/${cfg.GITHUB_REPO}/git/trees/${cfg.GITHUB_BRANCH}?recursive=1`, {
      headers: { Accept: 'application/vnd.github+json' }
    });
    if (!r.ok) throw new Error(`GitHub respondeu ${r.status} (limite de consultas ou repositório privado?)`);
    const j = await r.json();
    const pre = prefix(cfg);
    const files = (j.tree || [])
      .filter((n) => n.type === 'blob' && n.path.startsWith(pre))
      .map((n) => ({ path: n.path, rel: n.path.slice(pre.length) }))
      .filter((f) => f.rel && !IGNORE.some((rx) => rx.test(f.rel)));
    if (!files.some((f) => f.rel === 'manifest.json')) throw new Error('manifest.json não encontrado no repositório (confira GITHUB_SUBDIR em core.js).');
    return files;
  }

  async function downloadAll(files, cfg, fetchFn = fetch, onProgress = () => {}) {
    const out = [];
    let i = 0;
    for (const f of files) {
      const r = await fetchFn(`https://raw.githubusercontent.com/${cfg.GITHUB_REPO}/${cfg.GITHUB_BRANCH}/${f.path}?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`Falha ao baixar ${f.rel} (HTTP ${r.status})`);
      out.push({ rel: f.rel, data: await r.arrayBuffer() });
      onProgress(++i, files.length, f.rel);
    }
    return out;
  }

  async function dirFor(root, rel) {
    const parts = rel.split('/').slice(0, -1);
    let d = root;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
    return d;
  }

  /** Grava tudo (manifest.json por último, para nunca ficar com manifest novo e arquivos velhos). */
  async function writeAll(root, items) {
    const ordered = [...items.filter((x) => x.rel !== 'manifest.json'), ...items.filter((x) => x.rel === 'manifest.json')];
    for (const it of ordered) {
      const dir = await dirFor(root, it.rel);
      const fh = await dir.getFileHandle(it.rel.split('/').pop(), { create: true });
      const w = await fh.createWritable();
      await w.write(it.data);
      await w.close();
    }
  }

  /** Confere que a pasta escolhida é mesmo a da extensão Capi. */
  async function verifyFolder(root) {
    try {
      const fh = await root.getFileHandle('manifest.json');
      const m = JSON.parse(await (await fh.getFile()).text());
      return m?.name === 'Capi' ? m : null;
    } catch (_) {
      return null;
    }
  }

  async function ensurePermission(handle) {
    const opts = { mode: 'readwrite' };
    if ((await handle.queryPermission(opts)) === 'granted') return true;
    return (await handle.requestPermission(opts)) === 'granted';
  }

  async function updateNow(root, cfg, { fetchFn = fetch, onProgress = () => {} } = {}) {
    const files = await listRemoteFiles(cfg, fetchFn);
    const items = await downloadAll(files, cfg, fetchFn, onProgress);
    const remote = JSON.parse(new TextDecoder().decode(items.find((x) => x.rel === 'manifest.json').data));
    await writeAll(root, items);
    return { version: remote.version, files: items.length };
  }

  return { saveHandle, loadHandle, listRemoteFiles, downloadAll, writeAll, verifyFolder, ensurePermission, updateNow, IGNORE };
})();
if (typeof module !== 'undefined') module.exports = CapiUpdater;
