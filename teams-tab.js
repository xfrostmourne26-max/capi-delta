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
