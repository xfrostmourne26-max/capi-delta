/* Tema: segue o hub (capi_theme, gravado pelas páginas do CopHub); o botão 🌓 também alterna. */
(function initTheme() {
  const apply = (t) => document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');
  chrome.storage.local.get('capi_theme', (r) => apply(r.capi_theme));
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.capi_theme) apply(ch.capi_theme.newValue); });
  document.getElementById('btn-tema')?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    chrome.storage.local.set({ capi_theme: next });
  });
})();

/* Ícone comemorativo no cabeçalho do painel (sincronizado com seasons.js via capi_icon). */
(function initSeasonalLogo() {
  const logo = document.getElementById('capi-logo') || document.querySelector('header .brand img');
  if (!logo) return;
  const resolveIcon = (val) => {
    const src = val || 'icons/capi-icon-default.svg';
    return /^(data:|https?:|chrome-extension:)/i.test(src) ? src : chrome.runtime.getURL(src);
  };
  logo.addEventListener('error', () => {
    const fallback = chrome.runtime.getURL('icons/capi-icon-default-128.png');
    if (logo.src !== fallback) logo.src = fallback;
  });
  chrome.storage.local.get('capi_icon', ({ capi_icon }) => { logo.src = resolveIcon(capi_icon); });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'local' && ch.capi_icon) logo.src = resolveIcon(ch.capi_icon.newValue);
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

let capiWindowId = null;
let bgPort = null;
// O background (service worker) é desligado pelo Chrome quando fica ocioso e, ao acordar, esquece quais painéis estão
// abertos: sem reconectar, o atalho nunca mais conseguia FECHAR o painel (só tentava abrir de novo). Por isso a porta
// é refeita sempre que cai.
function capiConectarBackground() {
  try {
    bgPort = chrome.runtime.connect({ name: 'capi-sidepanel' });
  } catch (_) {
    setTimeout(capiConectarBackground, 1000);
    return;
  }
  if (capiWindowId !== null) bgPort.postMessage({ type: 'SIDEPANEL_READY', windowId: capiWindowId });
  bgPort.onMessage.addListener((msg) => {
    if (msg?.type === 'CLOSE_SIDEPANEL') window.close();
  });
  bgPort.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    bgPort = null;
    setTimeout(capiConectarBackground, 300);
  });
}
// Esta mesma página também é a "página de opções" (abre numa aba): aí NÃO é o painel lateral e não pode ser
// registrada/fechada pelo atalho. Em painel lateral, chrome.tabs.getCurrent() devolve undefined.
chrome.tabs.getCurrent((tab) => {
  void chrome.runtime.lastError;
  if (tab) return;
  chrome.windows.getCurrent((win) => {
    if (!win?.id) return;
    capiWindowId = win.id;
    capiConectarBackground();
  });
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

// Ações que alteram dados de verdade pedem um "Sim" aqui antes (o background também exige o `confirmado`).
const NEEDS_CONFIRM = new Set(['post_alinhamento', 'open_teams_chat']);

const URL_RE = /https?:\/\/[^\s<>"]+/g;

// Transforma links (ex.: um resultado do SANA) em algo clicável, sem usar innerHTML.
function renderBotText(el, text) {
  el.replaceChildren();
  let ultimo = 0;
  for (const m of text.matchAll(URL_RE)) {
    el.append(text.slice(ultimo, m.index));
    const a = document.createElement('a');
    a.href = m[0];
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = m[0];
    a.style.color = 'inherit';
    el.append(a);
    ultimo = m.index + m[0].length;
  }
  el.append(text.slice(ultimo));
}

function add(text, cls) {
  const d = document.createElement('div');
  d.className = `msg ${cls}`;
  if (cls === 'bot') renderBotText(d, text);
  else d.textContent = text;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}

function run(name, args) {
  return chrome.runtime.sendMessage({ type: 'CAPI_RUN_ACTION', name, args });
}

// Modo ocorrência: tudo que for digitado vira a descrição no padrão do COPOM (SOLICITANTE INFORMA...).
let modoOcorrencia = false;
let relato = [];
let descricao = '';
let gerando = false;
const btnOcorrencia = document.getElementById('btn-ocorrencia');

function novaOcorrencia() { relato = []; descricao = ''; }

function alternarOcorrencia() {
  modoOcorrencia = !modoOcorrencia;
  novaOcorrencia();
  btnOcorrencia.setAttribute('aria-pressed', String(modoOcorrencia));
  btnOcorrencia.textContent = modoOcorrencia ? '✓ Ocorrência' : '📝 Ocorrência';
  btnOcorrencia.title = modoOcorrencia ? 'Modo ocorrência LIGADO. Clique para sair.' : 'Modo ocorrência desligado. Clique para ligar.';
  document.getElementById('faixa-ocorrencia').hidden = !modoOcorrencia;
  const form = document.getElementById('f');
  form.classList.toggle('ocorrencia', modoOcorrencia);
  form.querySelector('[type="submit"]').textContent = modoOcorrencia ? 'Gerar' : 'Enviar';
  const q = document.getElementById('q');
  q.placeholder = modoOcorrencia ? 'Descreva o que o solicitante contou…' : 'Peça algo ao Capi…';
  q.focus();
}
btnOcorrencia.addEventListener('click', alternarOcorrencia);
document.getElementById('btn-nova-ocorrencia').addEventListener('click', () => {
  novaOcorrencia();
  add('Nova ocorrência. Pode contar.', 'bot');
  document.getElementById('q').focus();
});

function acoesDaDescricao(texto) {
  const box = document.createElement('div');
  box.className = 'act';
  const botao = (nome, fn) => box.append(Object.assign(document.createElement('button'), { type: 'button', textContent: nome, onclick: fn }));
  const colar = (somenteTexto) => run('colar_texto_capi', { texto, somenteTexto })
    .then((r) => add(window.CapiUpdate.formatActionResult('colar_texto_capi', r), 'bot'));
  botao('Copiar', () => navigator.clipboard.writeText(texto).then(() => add('✓ Descrição copiada.', 'bot')));
  botao('Colar (SADE + descrição)', () => colar(false));
  botao('Colar só a descrição', () => colar(true));
  log.appendChild(box);
  log.scrollTop = log.scrollHeight;
}

async function gerarDescricao(texto) {
  add(texto, 'me');
  if (descricao && /^(colar?|cole|manda)\b.*(sade|siscop)/i.test(texto)) return acoesDaDescricao(descricao);
  gerando = true;
  relato.push(texto);
  const status = add('📝 Gerando descrição da ocorrência…', 'bot');
  try {
    const pedido = `REDIJA agora a descrição da ocorrência seguindo à risca as regras de descrição. Não use ações. RELATO DO OPERADOR:\n${relato.join('\n')}`;
    const data = await Gemini.askGemini(pedido.match(/[\s\S]{1,1500}/g).slice(-12).map((text) => ({ role: 'user', text })));
    if (!data.reply) throw new Error('resposta vazia');
    renderBotText(status, data.reply);
    // Se a IA só fez uma pergunta, não oferece colar.
    if (/SOLICITANTE/.test(data.reply)) { descricao = data.reply; acoesDaDescricao(descricao); }
  } catch (err) {
    relato.pop();
    status.textContent = `Não consegui gerar a descrição (${err.message}). Tente de novo.`;
    document.getElementById('q').value = texto;
  } finally {
    gerando = false;
  }
}

function addAction(a) {
  if (!NEEDS_CONFIRM.has(a.name)) {
    run(a.name, a.args).then((r) => add(window.CapiUpdate.formatActionResult(a.name, r), 'bot'));
    return;
  }
  const box = document.createElement('div');
  box.className = 'act';
  const label = document.createElement('span');
  if (a.name === 'post_alinhamento') {
    // mostra exatamente o que vai ser publicado
    const t = a.args || {};
    label.style.whiteSpace = 'pre-wrap';
    label.textContent = `Publicar este alinhamento geral no SANA${t.fixado ? ' (fixado)' : ''}?\n\n📌 ${t.titulo || '(sem título)'}\n\n${t.texto || '(sem texto)'}\n\n`;
  } else if (a.name === 'open_teams_chat') {
    label.style.whiteSpace = 'pre-wrap';
    label.textContent = `Quer que eu te leve para o chat de suporte no Teams?${a.args?.mensagem ? `\n\nVou deixar escrito: "${a.args.mensagem}"` : ''}\n\n`;
  } else {
    label.innerHTML = `Posso executar <code></code>?`;
    label.querySelector('code').textContent = `${a.name}${a.args ? ' ' + JSON.stringify(a.args) : ''}`;
  }
  const ok = document.createElement('button');
  ok.textContent = 'Sim';
  const no = document.createElement('button');
  no.textContent = 'Não';
  no.className = 'sec';
  ok.onclick = async () => {
    box.remove();
    const r = await run(a.name, { ...(a.args || {}), confirmado: true });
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
    renderBotText(thinking, data.reply || '…');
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
  if (!t || gerando) return;
  input.value = '';
  if (modoOcorrencia) gerarDescricao(t);
  else send(t);
});
document.querySelectorAll('#quick button').forEach((b) => {
  b.addEventListener('click', () => {
    if (b.dataset.action) {
      addAction({ name: b.dataset.action, args: b.dataset.site ? { site: b.dataset.site } : {} });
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

  if (keyEl) keyEl.value = s.apiKey || '';
  if (modelEl) modelEl.value = s.model || 'gemini-3.5-flash-lite';
  if (urlEl) urlEl.value = s.serverUrl || CAPI_CONFIG.API_URL;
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
  const { capi_teams_unread = [] } = await chrome.storage.local.get('capi_teams_unread');
  capi_teams_unread.filter((p) => activeMap.has(p.sourceId)).forEach((p) => add(`📌 Há alinhamentos para ver em “${p.nome}”.`, 'bot'));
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
      'Oi! Sou o Capi 🦫 Posso abrir o SADE, o Copycom e o SANA, acompanhar o canal importante do Teams e colar dados no SADE. O que você precisa?',
      'bot'
    );
  } else {
    hist.slice(-10).forEach((m) => add(m.text, m.role === 'user' ? 'me' : 'bot'));
  }
  await showInbox();
})();

// Liga/desliga os painéis flutuantes — funciona na última aba usada, não importa qual
// janela está em foco agora (o background cuida disso sozinho).
document.querySelectorAll('[data-painel]').forEach((b) => b.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_PANEL_FROM_WEB', mode: b.dataset.painel });
}));

// Preferências da indicação (bolinha) — valem em qualquer site, até fechar o navegador.
// Some com a extensão desligada por padrão (uma instalação nova só liga aqui, de propósito).
const prefBolinha = document.getElementById('pref-bolinha');
const prefBaloes = document.getElementById('pref-baloes');
chrome.storage.local.get('capi_prefs', ({ capi_prefs }) => {
  prefBolinha.value = capi_prefs?.bolinha || 'sempre';
  prefBaloes.checked = capi_prefs?.baloes !== false;
  document.getElementById('pref-falar').checked = capi_prefs?.falar !== false;
});
function salvarPrefsCapi() {
  chrome.storage.local.set({ capi_prefs: { bolinha: prefBolinha.value, baloes: prefBaloes.checked, falar: document.getElementById('pref-falar').checked } });
}
prefBolinha.addEventListener('change', salvarPrefsCapi);
prefBaloes.addEventListener('change', salvarPrefsCapi);

// Orientação do painel de colar (vertical/horizontal) — o painel em si não tem mais esse botão,
// mora aqui agora, pra sobrar mais tela livre pro operador ver a página por trás.
const prefQuickbarDir = document.getElementById('pref-quickbar-dir');
chrome.storage.local.get('capi_quickbar_dir', ({ capi_quickbar_dir }) => {
  prefQuickbarDir.value = capi_quickbar_dir === 'horizontal' ? 'horizontal' : 'vertical';
});
prefQuickbarDir.addEventListener('change', () => {
  chrome.storage.local.set({ capi_quickbar_dir: prefQuickbarDir.value });
});

// Tamanho dos botões de colar + sistema preferido + aviso de acesso aos sites.
const prefEscala = document.getElementById('pref-quickbar-escala');
const prefSistema = document.getElementById('pref-sistema');
function mostrarAcesso(limitado) {
  document.getElementById('aviso-acesso').hidden = !limitado;
  document.getElementById('acesso-ok').hidden = Boolean(limitado);
}
chrome.storage.local.get(['capi_quickbar_ui', 'capi_sistema_pref', 'capi_acesso_limitado'], (r) => {
  prefEscala.value = Math.round((r.capi_quickbar_ui?.scale || 1) * 100);
  prefSistema.value = r.capi_sistema_pref || 'auto';
  mostrarAcesso(Boolean(r.capi_acesso_limitado));
});
prefEscala.addEventListener('input', () => {
  chrome.storage.local.get('capi_quickbar_ui', ({ capi_quickbar_ui }) => {
    chrome.storage.local.set({ capi_quickbar_ui: { x: null, y: null, ...(capi_quickbar_ui || {}), scale: Number(prefEscala.value) / 100 } });
  });
});
prefSistema.addEventListener('change', () => chrome.storage.local.set({ capi_sistema_pref: prefSistema.value }));

// Teams: sem aba aberta, abre no navegador (padrão) ou no app desktop.
const prefTeamsModo = document.getElementById('pref-teams-modo');
chrome.storage.local.get('capi_teams_modo', ({ capi_teams_modo }) => { prefTeamsModo.value = capi_teams_modo === 'app' ? 'app' : 'web'; });
prefTeamsModo.addEventListener('change', () => chrome.storage.local.set({ capi_teams_modo: prefTeamsModo.value }));

// Quem sou eu: o Capi lê a conta do Teams Web; se não conseguir, vale o e-mail digitado aqui.
const prefMeuEmail = document.getElementById('pref-meu-email');
const infoEmail = document.getElementById('meu-email-info');
function mostrarIdentidade(r) {
  prefMeuEmail.value = r.capi_identidade_manual?.email || '';
  infoEmail.textContent = r.capi_identidade?.email
    ? `Reconhecido pelo Teams: ${r.capi_identidade.name || ''} <${r.capi_identidade.email}>`
    : 'Ainda não reconheci sua conta: abra o Microsoft Teams (web) numa aba ou digite o e-mail acima.';
}
chrome.storage.local.get(['capi_identidade', 'capi_identidade_manual'], mostrarIdentidade);
prefMeuEmail.addEventListener('change', () => {
  const email = prefMeuEmail.value.trim().toLowerCase();
  if (!email) { chrome.storage.local.remove('capi_identidade_manual'); return; }
  chrome.storage.local.get('capi_identidade', ({ capi_identidade }) => {
    const nome = capi_identidade?.email === email ? capi_identidade.name : email.split('@')[0];
    chrome.storage.local.set({ capi_identidade_manual: { email, name: nome } });
  });
});

// O aviso só aparece se o Chrome REALMENTE limitar o acesso (checa http/https; '<all_urls>' incluiria file:// e erraria).
const avisoAcesso = document.getElementById('aviso-acesso');
function checarAcesso() {
  chrome.permissions.contains({ origins: ['http://*/*', 'https://*/*'] }, (ok) => {
    void chrome.runtime.lastError;
    mostrarAcesso(!ok);
    chrome.storage.local.set({ capi_acesso_limitado: !ok });
  });
}
checarAcesso();
chrome.permissions.onAdded.addListener(checarAcesso);
chrome.permissions.onRemoved.addListener(checarAcesso);

// Libera "Em todos os sites" com UM clique (o Chrome mostra a confirmação dele; precisa ser clique do usuário).
document.getElementById('btn-liberar-acesso').addEventListener('click', async () => {
  const erro = document.getElementById('aviso-acesso-erro');
  let ok = false;
  try { ok = await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] }); } catch (_) {}
  erro.hidden = ok;
  if (ok) {
    chrome.storage.local.set({ capi_acesso_limitado: false });
    chrome.runtime.sendMessage({ type: 'CAPI_REINJETAR' }, () => void chrome.runtime.lastError);
  }
});
document.getElementById('btn-quickbar-reset').addEventListener('click', () => {
  chrome.storage.local.set({ capi_quickbar_ui: { x: null, y: null, scale: 1 } });
  prefEscala.value = 100;
});
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (ch.capi_acesso_limitado) mostrarAcesso(Boolean(ch.capi_acesso_limitado.newValue));
  if (ch.capi_quickbar_ui) prefEscala.value = Math.round((ch.capi_quickbar_ui.newValue?.scale || 1) * 100);
});

// "Limpar chat": some com a conversa na tela E com o histórico salvo (chrome.storage) — não é
// só visual, senão a próxima vez que o painel abrir ela volta a aparecer.
document.getElementById('btn-limpar-chat').addEventListener('click', async () => {
  if (!confirm('Limpar esta conversa? O histórico salvo também será apagado.')) return;
  log.replaceChildren();
  if (Gemini) await Gemini.saveHistory([]);
});
const prefFalar = document.getElementById('pref-falar');
prefFalar.addEventListener('change', () => chrome.storage.local.set({ capi_prefs: { bolinha: prefBolinha.value, baloes: prefBaloes.checked, falar: prefFalar.checked } }));
const prefPausa = document.getElementById('pref-pausa-nome');
chrome.storage.local.get('capi_pausa_nome', (d) => { prefPausa.value = d.capi_pausa_nome || ''; });
prefPausa.addEventListener('change', () => chrome.storage.local.set({ capi_pausa_nome: prefPausa.value.trim(), capi_escala: null }));

/* ------------------------------------------------------------------ */
/* Recebe falas/avisos da Capi direto no painel lateral                */
/* ------------------------------------------------------------------ */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'CAPI_SIDEPANEL_FALAR') return false;

  // Ignora quando sidepanel.html está aberto como aba de Opções ou estiver oculto.
  if (capiWindowId === null || document.visibilityState !== 'visible') {
    sendResponse({ ok: false });
    return false;
  }

  const texto = String(msg.texto || '').trim();
  if (!texto) {
    sendResponse({ ok: false });
    return false;
  }

  // Evita duplicar se já for a última mensagem exibida no chat.
  const ultimaMsg = log.lastElementChild;
  const jaNaTela = ultimaMsg?.classList.contains('bot') && ultimaMsg.textContent.trim() === texto;
  if (!jaNaTela) {
    add(texto, 'bot');
  }

  if (msg.abrirUrl) {
    const box = document.createElement('div');
    box.className = 'act';
    const btn = document.createElement('button');
    btn.textContent = msg.acaoLabel || 'Abrir';
    btn.onclick = () => {
      chrome.runtime.sendMessage({ type: 'CAPI_ABRIR_URL', url: msg.abrirUrl });
      box.remove();
    };
    const fechar = document.createElement('button');
    fechar.textContent = 'Fechar';
    fechar.className = 'sec';
    fechar.onclick = () => box.remove();
    box.append(btn, fechar);
    log.appendChild(box);
    log.scrollTop = log.scrollHeight;
  }

  // Salva no histórico se o extras.js ainda não tiver gravado (ex.: aviso vindo do Teams/sistema).
  if (!msg.jaSalvoNoChat && Gemini) {
    Gemini.loadHistory()
      .then((hist) => {
        const lista = Array.isArray(hist) ? hist : [];
        if (lista.slice(-5).some((m) => m?.role === 'model' && String(m.text || '').trim() === texto)) return;
        lista.push({ role: 'model', text: texto });
        return Gemini.saveHistory(lista);
      })
      .catch(() => {});
  }

  sendResponse({ ok: true });
  return false;
});

// Abriu o painel: já cai no campo de chat (o Chrome pode demorar a entregar o foco ao painel).
const focarChat = () => { if ([null, document.body].includes(document.activeElement)) document.getElementById('q')?.focus(); };
window.focus();
[0, 150, 500].forEach((ms) => setTimeout(focarChat, ms));
window.addEventListener('focus', focarChat);
