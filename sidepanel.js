/* Tema: segue o hub (capi_theme, gravado pelas páginas do COPOM+); o botão 🌓 também alterna. */
(function initTheme() {
  const apply = (t) => document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');
  chrome.storage.local.get('capi_theme', (r) => apply(r.capi_theme));
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.capi_theme) apply(ch.capi_theme.newValue); });
  document.getElementById('btn-tema')?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    chrome.storage.local.set({ capi_theme: next });
  });
})();

const log = document.getElementById('log');
const form = document.getElementById('f');
const input = document.getElementById('q');
const IMPORTANT_SOURCES_KEY = 'capi_important_sources';
const Shortcuts = window.CapiShortcuts;
const Gemini = window.CapiGemini;

let shortcutsMap = Shortcuts ? Shortcuts.getDefaultMap() : {};
let recordingShortcutId = null;

document.getElementById('ver').textContent = `v${chrome.runtime.getManifest().version} • assistente do COPOM`;

/* ------------------------------------------------------------------ */
/* Conexão com o background para permitir abrir/fechar via atalho      */
/* ------------------------------------------------------------------ */

const bgPort = chrome.runtime.connect({ name: 'capi-sidepanel' });
chrome.windows.getCurrent((win) => {
  if (win?.id) bgPort.postMessage({ type: 'SIDEPANEL_READY', windowId: win.id });
});
bgPort.onMessage.addListener((msg) => {
  if (msg?.type === 'CLOSE_SIDEPANEL') window.close();
});

/* ------------------------------------------------------------------ */
/* Navegação por Abas                                                  */
/* ------------------------------------------------------------------ */

document.querySelectorAll('nav.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${target}`));
  });
});

/* ------------------------------------------------------------------ */
/* Chat da Capivara (sincronizado com Gemini)                          */
/* ------------------------------------------------------------------ */

const NEEDS_CONFIRM = window.CAPI_CONFIRM_ACTIONS || new Set(['open_site', 'paste_to_sade']);

function add(text, cls) {
  const d = document.createElement('div');
  d.className = `msg ${cls}`;
  d.textContent = text;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}

function run(name, args) {
  return chrome.runtime.sendMessage({ type: 'CAPI_RUN_ACTION', name, args });
}

function addAction(a, fromUser = false) {
  // clique do próprio usuário nos atalhos abre direto; ação sugerida pela IA continua pedindo confirmação
  const userSafe = fromUser && ['open_site', 'paste_to_sade'].includes(a.name);
  if (!NEEDS_CONFIRM.has(a.name) || userSafe) {
    run(a.name, a.args).then((r) => add(window.CapiUpdate.formatActionResult(a.name, r), 'bot'));
    return;
  }
  const box = document.createElement('div');
  box.className = 'act';
  const label = document.createElement('span');
  label.innerHTML = `Posso executar <code style="white-space:pre-wrap"></code>?`;
  label.querySelector('code').textContent = window.capiDescribeAction ? window.capiDescribeAction(a) : a.name;
  const ok = document.createElement('button');
  ok.textContent = 'Sim';
  const no = document.createElement('button');
  no.textContent = 'Não';
  no.className = 'sec';
  ok.onclick = async () => {
    box.remove();
    const r = await run(a.name, a.args);
    add(window.CapiUpdate.formatActionResult(a.name, r), 'bot');
  };
  no.onclick = () => box.remove();
  box.append(label, ok, no);
  log.appendChild(box);
  log.scrollTop = log.scrollHeight;
}

async function send(text) {
  add(text, 'me');
  const hist = Gemini ? await Gemini.loadHistory() : [];
  hist.push({ role: 'user', text });
  if (Gemini) await Gemini.saveHistory(hist);

  // 1) Resposta rápida e grátis por palavra-chave (sem IA), antes de gastar Gemini.
  const faqHit = window.CapiFAQ ? window.CapiFAQ.match(text) : null;
  if (faqHit) {
    add(faqHit.answer, 'bot');
    hist.push({ role: 'model', text: faqHit.answer });
    if (Gemini) await Gemini.saveHistory(hist);
    if (faqHit.siteKey) addAction({ name: 'open_site', args: { site: faqHit.siteKey } });
    if (faqHit.action) addAction(faqHit.action);
    return;
  }

  // 2) Sem palavra-chave reconhecida: pergunta para a IA (Gemini, grátis).
  const thinking = add('🦫 …', 'bot');
  try {
    const data = await Gemini.askGemini(hist);
    thinking.textContent = data.reply || '…';
    hist.push({ role: 'model', text: data.reply || '' });
    if (Gemini) await Gemini.saveHistory(hist);
    (data.actions || []).slice(0, 3).forEach(addAction);
  } catch (err) {
    thinking.textContent = `Não consegui falar com a IA (${err.message}). Abra a aba "IA" acima para configurar sua chave API.`;
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const t = input.value.trim();
  if (!t) return;
  input.value = '';
  send(t);
});
document.querySelectorAll('#quick button').forEach((b) => {
  b.addEventListener('click', () => {
    if (b.dataset.action) {
      addAction({ name: b.dataset.action, args: b.dataset.site ? { site: b.dataset.site } : {} }, true);
    } else if (b.dataset.q) {
      send(b.dataset.q);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Aba Gemini (Configuração e Teste de Conexão)                        */
/* ------------------------------------------------------------------ */

async function syncGeminiTab() {
  if (!Gemini) return;
  const s = await Gemini.loadSettings();
  const keyEl = document.getElementById('gem-key');
  const modelEl = document.getElementById('gem-model');
  const urlEl = document.getElementById('gem-url');
  const pill = document.getElementById('gemini-pill');

  if (keyEl) keyEl.value = s.apiKey || '';
  if (modelEl) modelEl.value = s.model || 'gemini-3.5-flash-lite';
  if (urlEl) urlEl.value = s.serverUrl || CAPI_CONFIG.API_URL;

  if (pill) {
    if (s.apiKey) {
      pill.textContent = `IA • ${s.model}`;
      pill.classList.add('ok');
    } else {
      pill.textContent = '⚠️ Sem chave';
      pill.classList.remove('ok');
    }
  }
}

document.getElementById('gem-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!Gemini) return;
  const statusEl = document.getElementById('gem-status');
  const apiKey = document.getElementById('gem-key').value.trim();
  const model = document.getElementById('gem-model').value;
  const serverUrl = document.getElementById('gem-url').value.trim();

  await Gemini.saveSettings({ apiKey, model, serverUrl });
  await syncGeminiTab();

  if (statusEl) statusEl.textContent = 'Testando conexão com a IA…';
  try {
    const test = await Gemini.askGemini([{ role: 'user', text: 'Responda apenas: OK' }]);
    if (statusEl) statusEl.textContent = `✓ Conectado! Resposta: ${test.reply || 'OK'}`;
  } catch (err) {
    if (statusEl) statusEl.textContent = `⚠️ Falha na conexão: ${err.message}`;
  }
});

document.getElementById('gem-clear')?.addEventListener('click', async () => {
  if (!Gemini) return;
  await Gemini.saveSettings({ apiKey: '' });
  await syncGeminiTab();
  const statusEl = document.getElementById('gem-status');
  if (statusEl) statusEl.textContent = 'Chave removida. Usando servidor fallback.';
});

/* ------------------------------------------------------------------ */
/* Gerenciamento de Fontes Importantes do Teams (filtro estrito)       */
/* ------------------------------------------------------------------ */

async function getImportantSources() {
  const def = CAPI_CONFIG.TEAMS_NEWS.DEFAULT_SOURCE;
  const { [IMPORTANT_SOURCES_KEY]: stored = [] } = await chrome.storage.local.get(IMPORTANT_SOURCES_KEY);
  const list = Array.isArray(stored) ? stored : [];
  if (!list.some((s) => s.id === def.id)) {
    const next = [{ ...def }, ...list];
    await chrome.storage.local.set({ [IMPORTANT_SOURCES_KEY]: next });
    return next;
  }
  return list;
}

async function saveImportantSources(list) {
  await chrome.storage.local.set({ [IMPORTANT_SOURCES_KEY]: list });
  await renderImportantSources();
}

const TYPE_LABELS = {
  channel: 'Canal / Grupo',
  chat: 'Chat',
  contact: 'Contato / Membro',
  link: 'Link'
};

async function renderImportantSources() {
  const container = document.getElementById('imp-list');
  if (!container) return;
  const sources = await getImportantSources();
  container.innerHTML = '';

  for (const src of sources) {
    const row = document.createElement('div');
    row.className = 'item-row';

    const meta = document.createElement('div');
    meta.className = 'item-meta';

    const title = document.createElement('b');
    title.textContent = src.label;
    title.title = src.label;

    const sub = document.createElement('small');
    sub.textContent = `${TYPE_LABELS[src.type] || 'Importante'}${src.url ? ' • ' + src.url : ''}`;
    sub.title = src.url || src.label;

    const badgeWrap = document.createElement('div');
    const badge = document.createElement('span');
    badge.className = `badge${src.isDefault ? ' default' : ''}`;
    badge.textContent = src.isDefault ? 'Padrão • Importante' : 'Importante';
    badgeWrap.appendChild(badge);

    meta.append(badgeWrap, title, sub);

    const btns = document.createElement('div');
    btns.className = 'item-btns';

    if (src.url) {
      const openBtn = document.createElement('button');
      openBtn.className = 'sm';
      openBtn.textContent = 'Abrir';
      openBtn.onclick = () => run('open_site', { url: src.url });
      btns.appendChild(openBtn);
    }

    if (!src.isDefault) {
      const delBtn = document.createElement('button');
      delBtn.className = 'sec sm';
      delBtn.textContent = 'Remover';
      delBtn.onclick = async () => {
        const current = await getImportantSources();
        await saveImportantSources(current.filter((item) => item.id !== src.id));
      };
      btns.appendChild(delBtn);
    }

    row.append(meta, btns);
    container.appendChild(row);
  }
}

document.getElementById('imp-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const typeEl = document.getElementById('imp-type');
  const labelEl = document.getElementById('imp-label');
  const urlEl = document.getElementById('imp-url');

  const type = typeEl.value;
  const label = labelEl.value.trim();
  const url = urlEl.value.trim();

  if (!label) return;
  if (type === 'link' && !url) {
    urlEl.focus();
    return;
  }

  const current = await getImportantSources();
  current.push({
    id: `imp-${Date.now()}`,
    type,
    label,
    matchText: label,
    url: url || '',
    important: true,
    isDefault: false
  });

  await saveImportantSources(current);
  labelEl.value = '';
  urlEl.value = '';
});

async function showInbox() {
  const sources = await getImportantSources();
  const activeMap = new Map(sources.filter((s) => s.important !== false).map((s) => [s.id, s]));
  const { capi_inbox = [] } = await chrome.storage.local.get('capi_inbox');

  const unread = capi_inbox.filter((n) => !n.read && activeMap.has(n.sourceId));
  if (!unread.length) return;

  add(`📣 Você tem ${unread.length} mensagem(ns) importante(s):`, 'bot');
  unread.slice(0, 5).forEach((n) => {
    const tag = n.sourceLabel ? `[${n.sourceLabel}] ` : '';
    add(`${tag}${n.author ? n.author + ': ' : ''}${n.text}`, 'bot');
  });

  const open = document.createElement('div');
  open.className = 'act';
  const b1 = document.createElement('button');
  b1.textContent = 'Abrir canal importante';
  b1.onclick = () => run('open_site', { url: unread[0].sourceUrl || CAPI_CONFIG.TEAMS_NEWS.URL });
  const b2 = document.createElement('button');
  b2.textContent = 'Marcar como lidas';
  b2.className = 'sec';
  b2.onclick = () => {
    chrome.runtime.sendMessage({ type: 'CAPI_MARK_READ' });
    open.remove();
  };
  open.append(b1, b2);
  log.appendChild(open);
}

/* ------------------------------------------------------------------ */
/* Gerenciamento de Atalhos na Aba Atalhos                             */
/* ------------------------------------------------------------------ */

function renderShortcutsTab() {
  const list = document.getElementById('sc-list');
  if (!list || !Shortcuts) return;
  list.innerHTML = '';

  for (const def of Shortcuts.DEFINITIONS) {
    const current = shortcutsMap[def.id] || def.defaultBinding;
    const defText = Shortcuts.formatShortcut(def.defaultBinding);
    const curText = Shortcuts.formatShortcut(current);
    const isModified = !Shortcuts.isSameBinding(current, def.defaultBinding);
    const isRec = recordingShortcutId === def.id;

    const row = document.createElement('div');
    row.className = 'item-row';

    const meta = document.createElement('div');
    meta.className = 'item-meta';
    meta.style.whiteSpace = 'normal';

    const title = document.createElement('b');
    title.textContent = def.label;
    title.style.whiteSpace = 'normal';

    const desc = document.createElement('small');
    desc.textContent = `${def.description} (Padrão: ${defText})`;
    desc.style.whiteSpace = 'normal';

    meta.append(title, desc);

    const btns = document.createElement('div');
    btns.className = 'item-btns';

    const kbdBtn = document.createElement('button');
    kbdBtn.className = `kbd${isRec ? ' recording' : ''}`;
    kbdBtn.textContent = isRec ? 'Pressione teclas…' : curText;
    kbdBtn.onclick = () => {
      recordingShortcutId = isRec ? null : def.id;
      renderShortcutsTab();
    };
    btns.appendChild(kbdBtn);

    if (isModified) {
      const rstBtn = document.createElement('button');
      rstBtn.className = 'sec sm';
      rstBtn.textContent = 'Padrão';
      rstBtn.title = `Restaurar ${defText}`;
      rstBtn.onclick = async () => {
        recordingShortcutId = null;
        shortcutsMap = await Shortcuts.resetSingleShortcut(def.id);
        renderShortcutsTab();
      };
      btns.appendChild(rstBtn);
    }

    row.append(meta, btns);
    list.appendChild(row);
  }
}

document.getElementById('sc-reset-all')?.addEventListener('click', async () => {
  if (!Shortcuts) return;
  recordingShortcutId = null;
  shortcutsMap = await Shortcuts.resetAllShortcuts();
  renderShortcutsTab();
});

document.addEventListener(
  'keydown',
  async (e) => {
    if (!Shortcuts) return;

    if (recordingShortcutId) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        recordingShortcutId = null;
        renderShortcutsTab();
        return;
      }
      const captured = Shortcuts.captureEventBinding(e);
      if (!captured || captured.error) return;

      const dup = Shortcuts.DEFINITIONS.find(
        (d) => d.id !== recordingShortcutId && Shortcuts.isSameBinding(shortcutsMap[d.id], captured.binding)
      );
      if (dup) return;

      const targetId = recordingShortcutId;
      recordingShortcutId = null;
      shortcutsMap[targetId] = captured.binding;
      shortcutsMap = await Shortcuts.saveShortcuts(shortcutsMap);
      renderShortcutsTab();
      return;
    }

    if (Shortcuts.matchesEvent(e, shortcutsMap.toggleAssistant)) {
      e.preventDefault();
      window.close();
    }
  },
  true
);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (Shortcuts && changes[Shortcuts.STORAGE_KEY]) {
    shortcutsMap = Shortcuts.resolveShortcuts(changes[Shortcuts.STORAGE_KEY].newValue);
    renderShortcutsTab();
  }
  if (changes[IMPORTANT_SOURCES_KEY]) {
    renderImportantSources();
  }
  if (Gemini && changes[Gemini.GEMINI_SETTINGS_KEY]) {
    syncGeminiTab();
  }
});

(async () => {
  if (Shortcuts) {
    shortcutsMap = await Shortcuts.loadShortcuts();
    renderShortcutsTab();
  }
  await syncGeminiTab();
  await renderImportantSources();

  const hist = Gemini ? await Gemini.loadHistory() : [];
  if (!hist.length) {
    add(
      'Oi! Sou o Capi 🦫 Posso abrir o SADE, o Copycom e o SIDA, acompanhar o canal importante do Teams e colar dados no SADE. O que você precisa?',
      'bot'
    );
  } else {
    hist.slice(-10).forEach((m) => add(m.text, m.role === 'user' ? 'me' : 'bot'));
  }
  await showInbox();
})();

/* ================================================================== */
/* v3.3 — Avisos, Regras, Conta Microsoft, Teams, Versão               */
/* ================================================================== */
const bg = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);
const EDIT_ROLES = ['dono', 'supervisor', 'qualidade', 'suporte', 'coordenador', 'gerente'];
let me = null;

function fmtWhen(iso) { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); } catch (_) { return ''; } }

/* ---------- Banner de atualização ---------- */
async function refreshUpdateBanner() {
  const { capi_update_info: u } = await chrome.storage.local.get('capi_update_info');
  const cur = chrome.runtime.getManifest().version;
  const need = u?.latest && u.latest !== cur;
  document.getElementById('upd-banner').style.display = need ? 'flex' : 'none';
  if (need) document.getElementById('upd-text').textContent = `🆕 Capi v${u.latest} disponível (você tem v${cur})`;
  const info = document.getElementById('ver-info');
  if (info) info.textContent = `Instalada: v${cur}${need ? ` • Disponível: v${u.latest}` : ' • atualizada'}${chrome.runtime.getManifest().update_url ? ' • instalada pela loja (atualiza sozinha)' : ' • instalação manual (atualiza em 1 clique)'}`;
}
document.getElementById('upd-btn').addEventListener('click', () => run('check_update', {}));
document.getElementById('ver-check').addEventListener('click', async () => {
  const r = await run('check_update', {});
  add(window.CapiUpdate.formatActionResult('check_update', r), 'bot');
  refreshUpdateBanner();
});

/* ---------- Avisos ---------- */
async function renderAvisos() {
  const { capi_avisos = [], capi_avisos_read = 0 } = await chrome.storage.local.get(['capi_avisos', 'capi_avisos_read']);
  const box = document.getElementById('aviso-list');
  box.innerHTML = '';
  document.getElementById('aviso-hint').textContent = capi_avisos.length ? '' : 'Nenhum aviso ainda. (Conecte sua conta na aba “Conta” para receber.)';
  for (const a of capi_avisos) {
    const d = document.createElement('div');
    d.className = `aviso${a.id > capi_avisos_read ? ' novo' : ''}`;
    const t = document.createElement('div');
    t.style.whiteSpace = 'pre-wrap';
    t.textContent = `${a.tipo === 'alinhamento' ? '📌 ' : '📣 '}${a.texto}`;
    const s = document.createElement('small');
    s.textContent = `${a.autor_nome ? a.autor_nome + ' • ' : ''}${fmtWhen(a.created_at)}`;
    d.append(t, s);
    if (me?.podeAvisar) {
      const del = document.createElement('button');
      del.className = 'sec sm';
      del.textContent = 'Apagar';
      del.style.alignSelf = 'flex-start';
      del.onclick = async () => {
        const r = await bg({ type: 'CAPI_AVISO_DELETE', id: a.id });
        if (r?.ok) {
          const cur = (await chrome.storage.local.get('capi_avisos')).capi_avisos || [];
          await chrome.storage.local.set({ capi_avisos: cur.filter((x) => x.id !== a.id) });
        }
      };
      d.append(del);
    }
    box.append(d);
  }
  document.getElementById('dot-avisos').style.display = capi_avisos.some((a) => a.id > capi_avisos_read) ? 'block' : 'none';
}

async function loadMe() {
  ({ capi_me: me = null } = await chrome.storage.local.get('capi_me'));
  document.getElementById('aviso-compose').style.display = me?.podeAvisar ? 'flex' : 'none';
  document.getElementById('tab-regras').style.display = me && EDIT_ROLES.includes(me.papel) ? '' : 'none';
}

document.getElementById('aviso-refresh').addEventListener('click', async () => { await bg({ type: 'CAPI_AVISOS_POLL' }); await loadMe(); renderAvisos(); });
document.querySelector('nav.tabs button[data-tab="avisos"]').addEventListener('click', async () => {
  await bg({ type: 'CAPI_AVISOS_POLL' });
  await loadMe();
  await renderAvisos();
  await bg({ type: 'CAPI_AVISOS_READ' });
  setTimeout(renderAvisos, 400);
});
document.getElementById('aviso-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const el = document.getElementById('aviso-text');
  const st = document.getElementById('aviso-status');
  if (!confirm('Enviar este aviso para TODOS os usuários do Capi?')) return;
  st.textContent = 'Enviando…';
  const r = await bg({ type: 'CAPI_AVISO_SEND', texto: el.value.trim() });
  st.textContent = r?.ok ? '✓ Aviso enviado. Chega para todos em até 1 minuto.' : `⚠️ ${r?.error || 'Falha ao enviar.'}`;
  if (r?.ok) { el.value = ''; bg({ type: 'CAPI_AVISOS_POLL' }).then(renderAvisos); }
});

/* Aviso novo chegando com o painel aberto: mostra no chat também */
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (ch.capi_avisos) {
    const oldMax = Math.max(0, ...(ch.capi_avisos.oldValue || []).map((a) => a.id));
    (ch.capi_avisos.newValue || []).filter((a) => a.id > oldMax && oldMax > 0).reverse().forEach((a) => add(`${a.tipo === 'alinhamento' ? '📌 Alinhamento' : '📣 AVISO'}${a.autor_nome ? ' de ' + a.autor_nome : ''}: ${a.texto}`, 'bot'));
    renderAvisos();
  }
  if (ch.capi_avisos_read) renderAvisos();
  if (ch.capi_me) loadMe();
  if (ch.capi_update_info) refreshUpdateBanner();
});

/* ---------- Regras (supervisores) ---------- */
let regraEditId = null;
async function renderRegras() {
  const r = await bg({ type: 'CAPI_REGRAS_LIST' });
  const box = document.getElementById('regra-list');
  box.innerHTML = '';
  if (!r?.ok) { box.textContent = `⚠️ ${r?.error || 'Não consegui carregar.'}`; return; }
  if (!r.regras.length) box.textContent = 'Nenhuma regra cadastrada ainda.';
  for (const g of r.regras) {
    const row = document.createElement('div');
    row.className = 'aviso';
    const t = document.createElement('b');
    t.textContent = `${g.ativo ? '✅' : '⏸️'} ${g.titulo}`;
    const p = document.createElement('div');
    p.style.cssText = 'white-space:pre-wrap;font-size:12px;';
    p.textContent = g.instrucoes;
    const bt = document.createElement('div');
    bt.className = 'item-btns';
    const ed = document.createElement('button'); ed.className = 'sm'; ed.textContent = 'Editar';
    ed.onclick = () => { regraEditId = g.id; document.getElementById('regra-titulo').value = g.titulo; document.getElementById('regra-instr').value = g.instrucoes; document.getElementById('regra-ativo').checked = g.ativo; };
    const dl = document.createElement('button'); dl.className = 'sec sm'; dl.textContent = 'Apagar';
    dl.onclick = async () => { if (confirm(`Apagar a regra “${g.titulo}”?`)) { await bg({ type: 'CAPI_REGRA_DELETE', id: g.id }); renderRegras(); } };
    bt.append(ed, dl);
    row.append(t, p, bt);
    box.append(row);
  }
}
function clearRegraForm() { regraEditId = null; ['regra-titulo', 'regra-instr'].forEach((i) => (document.getElementById(i).value = '')); document.getElementById('regra-ativo').checked = true; }
document.getElementById('regra-cancel').addEventListener('click', clearRegraForm);
document.getElementById('regra-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = document.getElementById('regra-status');
  const r = await bg({ type: 'CAPI_REGRA_SAVE', regra: { id: regraEditId, titulo: document.getElementById('regra-titulo').value, instrucoes: document.getElementById('regra-instr').value, ativo: document.getElementById('regra-ativo').checked } });
  st.textContent = r?.ok ? '✓ Regra salva. O Capi já passa a usá-la.' : `⚠️ ${r?.error || 'Falha ao salvar.'}`;
  if (r?.ok) { clearRegraForm(); renderRegras(); }
});
document.getElementById('tab-regras').addEventListener('click', renderRegras);

/* ---------- Conta Microsoft + preferências do Teams ---------- */
async function renderConta() {
  const s = await bg({ type: 'CAPI_GRAPH_STATUS' });
  const el = document.getElementById('conta-status');
  if (!s?.configured) el.textContent = '⚠️ Login Microsoft ainda não configurado por quem administra o Capi (CAPI_CONFIG.GRAPH.CLIENT_ID em core.js — veja o README).';
  else if (!s.connected) el.textContent = 'Não conectado.';
  else el.textContent = `✓ Conectado como ${s.account?.name || s.account?.email}${s.account?.email ? ` (${s.account.email})` : ''}${s.canSend ? ' • pode enviar no Teams' : ' • envio no Teams ainda não autorizado'}`;
  document.getElementById('conta-logout').style.display = s?.connected ? '' : 'none';
  document.getElementById('conta-login').style.display = s?.connected ? 'none' : '';
  document.getElementById('conta-send').style.display = s?.connected && !s.canSend ? '' : 'none';
}
async function doLogin(withSend) {
  const m = document.getElementById('conta-msg');
  m.textContent = 'Abrindo o login da Microsoft…';
  const r = await bg({ type: 'CAPI_GRAPH_LOGIN', withSend });
  m.textContent = r?.error ? `⚠️ ${r.error}` : '✓ Pronto!';
  await renderConta();
  if (!r?.error) { await bg({ type: 'CAPI_AVISOS_POLL' }); loadMe(); }
}
document.getElementById('conta-login').addEventListener('click', () => doLogin(false));
document.getElementById('conta-send').addEventListener('click', () => doLogin(true));
document.getElementById('conta-logout').addEventListener('click', async () => { await bg({ type: 'CAPI_GRAPH_LOGOUT' }); await chrome.storage.local.remove(['capi_me']); renderConta(); loadMe(); });

(async () => {
  const p = await chrome.storage.local.get(['capi_teams_auto_open', 'capi_teams_prefer_desktop']);
  const a = document.getElementById('pref-autoopen'), d = document.getElementById('pref-desktop');
  a.checked = p.capi_teams_auto_open !== false;
  d.checked = p.capi_teams_prefer_desktop === true;
  a.onchange = () => chrome.storage.local.set({ capi_teams_auto_open: a.checked });
  d.onchange = () => chrome.storage.local.set({ capi_teams_prefer_desktop: d.checked });
  await loadMe();
  await renderAvisos();
  await renderConta();
  await refreshUpdateBanner();
})();
