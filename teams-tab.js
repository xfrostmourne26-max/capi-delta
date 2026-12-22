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
// Ordem de decisão — sempre a mais leve primeiro:
//   1) já existe uma aba do Teams  -> leva o usuário para ELA (sem abrir outra);
//   2) não existe                  -> abre o Teams no NAVEGADOR (web), que dá para detectar e reaproveitar;
//   3) por último                  -> app desktop do Teams (protocolo msteams://).
// O Chrome NÃO consegue saber se o app desktop está aberto, então o passo 3 só acontece quando o usuário
// escolhe "Preferir o app do Teams" nas Configurações (capi_teams_modo = 'app') ou quando a web falha.
// A aba fixada é a que o Capi vigia (teams-news.js): só é usada se for a ÚNICA aba do Teams.
// =====================================================================
const CAPI_TEAMS_CHAT_KEY = 'capi_teams_chat_tab_id';
const CAPI_TEAMS_MODO_KEY = 'capi_teams_modo'; // 'web' (padrão) | 'app'

const capiUrlWeb = (url) => (/[?&]webjoin=/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}webjoin=true`); // pula "Abrir no app?"
const capiUrlApp = (url) => { try { const u = new URL(url); return `msteams://teams.microsoft.com${u.pathname}${u.search}`; } catch (_) { return url; } };

async function capiAbrirNoApp(url) {
  const tab = await chrome.tabs.create({ url: capiUrlApp(url), active: false }).catch(() => null);
  if (tab?.id) setTimeout(() => chrome.tabs.remove(tab.id).catch(() => {}), 2500); // sobra uma aba vazia do protocolo
  return { ok: Boolean(tab), via: 'app' };
}

function capiTeamsChatTab(url) {
  const run = capiTeamsFila.then(async () => {
    const sess = await chrome.storage.session.get([CAPI_TEAMS_TAB_KEY, CAPI_TEAMS_CHAT_KEY]);
    const { [CAPI_TEAMS_MODO_KEY]: modo } = await chrome.storage.local.get(CAPI_TEAMS_MODO_KEY);
    const monitorId = sess[CAPI_TEAMS_TAB_KEY];
    const chatId = sess[CAPI_TEAMS_CHAT_KEY];
    const teams = (await chrome.tabs.query({})).filter((t) => capiIsTeams(capiTabUrl(t)) || capiIsLogin(capiTabUrl(t)));

    // 1) aba existente: a do chat > qualquer aba comum > (por último) a fixada que o Capi vigia
    const tab = teams.find((t) => t.id === chatId) ||
      teams.find((t) => !t.pinned && t.id !== monitorId && capiIsTeams(capiTabUrl(t))) ||
      teams.find((t) => capiIsTeams(capiTabUrl(t)));
    if (tab) {
      await chrome.tabs.update(tab.id, { url: capiUrlWeb(url), active: true });
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      await chrome.storage.session.set({ [CAPI_TEAMS_CHAT_KEY]: tab.id });
      return { ok: true, via: 'aba-existente', reaproveitou: true };
    }

    // 3) o usuário pediu o app desktop (não dá para detectar se está aberto)
    if (modo === 'app') return capiAbrirNoApp(url);

    // 2) padrão: Teams no navegador
    const nova = await chrome.tabs.create({ url: capiUrlWeb(url), active: true }).catch(() => null);
    if (nova) {
      await chrome.storage.session.set({ [CAPI_TEAMS_CHAT_KEY]: nova.id });
      await chrome.windows.update(nova.windowId, { focused: true }).catch(() => {});
      return { ok: true, via: 'web', reaproveitou: false };
    }
    return capiAbrirNoApp(url); // a web não abriu (política da empresa?): último recurso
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
