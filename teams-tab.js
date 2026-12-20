// =====================================================================
// Capi — UMA única aba do Teams. Reaproveita a aba fixa (ou qualquer aba
// do Teams já aberta) e só cria outra se não existir nenhuma.
// =====================================================================
const CAPI_TEAMS_HOSTS = ['teams.cloud.microsoft', 'teams.microsoft.com', 'teams.live.com'];
const CAPI_TEAMS_TAB_KEY = 'capi_teams_tab_id';
let capiTeamsFila = Promise.resolve();

const capiHost = (url) => { try { return new URL(url).hostname; } catch (_) { return ''; } };
const capiTabUrl = (tab) => tab?.pendingUrl || tab?.url || '';
const capiIsTeams = (url) => CAPI_TEAMS_HOSTS.includes(capiHost(url));
const capiIsLogin = (url) => capiHost(url) === 'login.microsoftonline.com';

async function capiFindTeamsTab() {
  const { [CAPI_TEAMS_TAB_KEY]: id } = await chrome.storage.session.get(CAPI_TEAMS_TAB_KEY);
  if (id) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    // a própria aba do Teams pode estar parada na tela de login da Microsoft
    if (tab && (capiIsTeams(capiTabUrl(tab)) || capiIsLogin(capiTabUrl(tab)))) return tab;
  }
  const tabs = await chrome.tabs.query({});
  const teams = tabs.filter((t) => capiIsTeams(capiTabUrl(t)));
  return (
    teams.find((t) => t.pinned) ||
    teams[0] ||
    tabs.find((t) => t.pinned && capiIsLogin(capiTabUrl(t)) && /teams|5e3ce6c0/i.test(capiTabUrl(t))) ||
    null
  );
}

// Em fila: onInstalled, onStartup e um clique ao mesmo tempo não criam duas abas.
function capiTeamsTab({ url, activate = true, navigate = false } = {}) {
  const run = capiTeamsFila.then(async () => {
    let tab = await capiFindTeamsTab();
    const reused = Boolean(tab);
    if (!tab) {
      tab = await chrome.tabs.create({ url: url || 'https://teams.cloud.microsoft/', pinned: true, active: activate });
    } else if (navigate && url && capiTabUrl(tab) !== url) {
      await chrome.tabs.update(tab.id, { url }); // mesmo link, mesma aba
    }
    await chrome.storage.session.set({ [CAPI_TEAMS_TAB_KEY]: tab.id });
    if (activate) {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    return { ok: true, reused };
  });
  capiTeamsFila = run.catch(() => {});
  return run;
}

async function capiOpenOnce(url) {
  const tabs = await chrome.tabs.query({});
  const tab = tabs.find((t) => capiTabUrl(t).startsWith(url.replace(/\/latest$/, '')));
  if (!tab) return chrome.tabs.create({ url });
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}


// =====================================================================
// Chat do Teams (pedido do CopHub: "Pedir suporte", "Tenho uma ideia"...).
// Reaproveita uma aba do Teams que o USUÁRIO já usa. A aba fixada é a que o Capi vigia para avisar de mensagens
// importantes (teams-news.js) — navegar com ela para um chat pararia esse monitoramento, então ela é poupada:
// se for a única aba do Teams, abre uma segunda (normal) e passa a reaproveitá-la nas próximas vezes.
// =====================================================================
const CAPI_TEAMS_CHAT_KEY = 'capi_teams_chat_tab_id';

function capiTeamsChatTab(url) {
  const run = capiTeamsFila.then(async () => {
    const sess = await chrome.storage.session.get([CAPI_TEAMS_TAB_KEY, CAPI_TEAMS_CHAT_KEY]);
    const monitorId = sess[CAPI_TEAMS_TAB_KEY];
    const chatId = sess[CAPI_TEAMS_CHAT_KEY];
    const teams = (await chrome.tabs.query({})).filter((t) => capiIsTeams(capiTabUrl(t)) || capiIsLogin(capiTabUrl(t)));
    let tab = teams.find((t) => t.id === chatId) || teams.find((t) => !t.pinned && t.id !== monitorId && capiIsTeams(capiTabUrl(t)));
    const reaproveitou = Boolean(tab);
    if (tab) await chrome.tabs.update(tab.id, { url, active: true });
    else tab = await chrome.tabs.create({ url, active: true });
    await chrome.storage.session.set({ [CAPI_TEAMS_CHAT_KEY]: tab.id });
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    return { ok: true, reaproveitou };
  });
  capiTeamsFila = run.catch(() => {});
  return run;
}

// Só links de conversa do Teams (https://<teams>/l/chat/...) — nada de URL arbitrária vinda de página.
function capiUrlChatTeamsValida(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && CAPI_TEAMS_HOSTS.includes(u.hostname) && u.pathname.startsWith('/l/chat/');
  } catch (_) { return false; }
}

function capiUrlChatSuporte(tipo, texto = '') {
  const S = CAPI_CONFIG.SUPORTE;
  const base = S.MENSAGENS[tipo] || S.MENSAGENS.suporte;
  return `${S.TEAMS_BASE}/l/chat/0/0?users=${S.EMAIL}&message=${encodeURIComponent(base + String(texto || '').trim())}`;
}
