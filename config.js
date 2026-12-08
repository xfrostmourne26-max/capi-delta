// Configuração central do capi-delta.
// Compartilhado entre service worker (importScripts), content scripts e side panel.
const DEFAULT_IMPORTANT_TEAMS_URL =
  'https://teams.cloud.microsoft/l/channel/19%3AtTaEriDoSUeTQUYNME9YZZAX-ahkKaDxvCH2g7CMh9o1%40thread.tacv2/Geral?groupId=45f30406-0fe4-4c4f-b9cc-a8bdf1aa720b&tenantId=7808e005-1489-4374-954b-d3b08f193920';

const CAPI_CONFIG = {
  API_URL: 'https://copomplus.vercel.app/api/capi-chat',
  DEFAULT_GEMINI_MODEL: 'gemini-3.5-flash-lite',

  // Allowlist de sites que a capivara pode abrir.
  SITES: {
    copomplus: { label: 'CopomPlus', url: 'https://copomplus.vercel.app/' },
    sade: { label: 'SADE', url: 'https://COLOQUE-AQUI-A-URL-DO-SADE/' },
    teams: { label: 'Microsoft Teams (Importante)', url: DEFAULT_IMPORTANT_TEAMS_URL }
  },

  // Monitoramento do Teams: apenas o canal padrão abaixo e itens marcados como "Importante" geram alertas.
  TEAMS_NEWS: {
    URL: DEFAULT_IMPORTANT_TEAMS_URL,
    DEFAULT_SOURCE: {
      id: 'default-important-geral',
      type: 'channel',
      label: 'Geral — Canal Oficial / Chefia',
      url: DEFAULT_IMPORTANT_TEAMS_URL,
      threadId: '19:tTaEriDoSUeTQUYNME9YZZAX-ahkKaDxvCH2g7CMh9o1@thread.tacv2',
      groupId: '45f30406-0fe4-4c4f-b9cc-a8bdf1aa720b',
      important: true,
      isDefault: true
    },
    AUTO_OPEN: true,
    MESSAGE_SELECTOR:
      '[data-tid="channel-pane-message"], [data-tid="chat-pane-message"], [data-tid="message-pane-list-item"]',
    AUTHOR_SELECTOR: '[data-tid="message-author-name"], [data-tid="author-name"]',
    BODY_SELECTOR: '[data-tid="message-body"], [id^="message-body-"]'
  },

  NEWS_FEEDS: [],
  NEWS_EVERY_MINUTES: 60,

  GITHUB_REPO: 'SEU_USUARIO/capi-delta',
  GITHUB_BRANCH: 'main'
};