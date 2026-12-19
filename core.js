// =====================================================================
// Capi — núcleo compartilhado (config + atalhos + IA + FAQ).
// Carregado ANTES de content.js / teams-news.js / sidepanel.js
// (service worker via importScripts, páginas via <script>).
// Substitui os antigos config.js + shortcuts.js + gemini-client.js.
// =====================================================================

// "&webjoin=true" não é documentado oficialmente, mas é o parâmetro conhecido que faz esse
// tipo de link do Teams pular a tela "Abrir no app Teams?" e ir direto para o navegador —
// é o que resolve a aba ficar "sequestrada" para o app desktop.
const DEFAULT_IMPORTANT_TEAMS_URL =
  'https://teams.cloud.microsoft/l/channel/19%3AtTaEriDoSUeTQUYNME9YZZAX-ahkKaDxvCH2g7CMh9o1%40thread.tacv2/Geral?groupId=45f30406-0fe4-4c4f-b9cc-a8bdf1aa720b&tenantId=7808e005-1489-4374-954b-d3b08f193920&webjoin=true';

/* ------------------------------------------------------------------ */
/* Configuração central                                                */
/* ------------------------------------------------------------------ */

// Endereço do hub CopHub (Vercel). É a ÚNICA URL a trocar se o domínio mudar.
// O backend do Gemini (api/capi-api.js) mora só no hub — a extensão apenas chama esta URL.
const CAPI_HUB_URL = 'https://cophub.vercel.app';

const CAPI_CONFIG = {
  NAME: 'Capi',
  HUB_URL: CAPI_HUB_URL,
  HUB_HOSTS: [new URL(CAPI_HUB_URL).hostname, 'localhost', '127.0.0.1'],
  API_URL: `${CAPI_HUB_URL}/api/capi-api`,
  DEFAULT_GEMINI_MODEL: 'gemini-3.5-flash-lite',

  // Allowlist de sites que o Capi pode abrir (ação "open_site").
  // Edite aqui quando tiver a URL definitiva do SADE e dos links "depois".
  SITES: {
    hub: { label: 'CopHub (início)', url: `${CAPI_HUB_URL}/` },
    copycom: { label: 'Copycom', url: `${CAPI_HUB_URL}/copycom/` },
    sade: { label: 'SADE', url: 'https://COLOQUE-AQUI-A-URL-DO-SADE/' },
    copomplus: { label: 'Copomplus (site antigo)', url: 'https://copomplus.vercel.app/' },
    sana: { label: 'SANA (Naturezas, Alinhamentos e QA)', url: `${CAPI_HUB_URL}/sana/` },
    teams: { label: 'Microsoft Teams (Importante)', url: DEFAULT_IMPORTANT_TEAMS_URL },
    adp: {
      label: 'ADP',
      // Atenção: este link é um SAMLRequest (login.microsoftonline.com) e pode conter
      // um token com validade curta. Se parar de funcionar, troque pela URL fixa do
      // portal do ADP (a que aparece na barra de endereço DEPOIS do login), não por
      // um novo link de login gerado na hora.
      url:
        'https://login.microsoftonline.com/7808e005-1489-4374-954b-d3b08f193920/saml2?SAMLRequest=jZHNasMwEIRfxegeyz9KIwvboMQJBFIoSdtDb0LZYoMluVo55PHrOORUKIE9LTvDfLMlKtMPQo6htUf4GQFDdDW9xYqM3gqnsENhlQEUQYuTfD2ILE6EgaDOKigS7ZuK7DhrOOdS5mvGNumaM5avlpJteZYmTbEl0Sd47JytyCSeNIgj7C0GZcO0SrKXRVIsstV7WohkmmWc5%2bzrdvemELsLVORb9Qgkkojgw%2bS0cRZHA%2f4E%2ftJp%2bDgeKtKGMKCgFNHF0OpYnYdYO0NviDhQuA6TlpI7n5jB%2f6ccvAtOu55EO%2bc1zCU9otTlTOGfaUs9UpP6uYwlvZvXJf37n%2foX'
    },
    pausas: { label: 'Pausas / Alívio', url: 'https://analyst-relief-app.lovable.app' },
    // "Pedir Férias" e "Pedir Suporte": preencha a URL assim que o time definir.
    pedir_ferias: { label: 'Pedir Férias', url: '' },
    pedir_suporte: { label: 'Pedir Suporte', url: '' }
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

  // Respostas rápidas por palavra-chave (gratuitas, sem IA). Checadas ANTES do Gemini.
  // Edite/adicione itens livremente — "keywords" usa correspondência simples (contém).
  FAQ: [
    {
      id: 'ferias',
      keywords: ['ferias', 'férias'],
      answer:
        'Para pedir férias, use o link de "Pedir Férias". Se o botão abaixo não abrir nada, peça para quem administra o Capi preencher a URL em core.js (CAPI_CONFIG.SITES.pedir_ferias).',
      siteKey: 'pedir_ferias'
    },
    {
      id: 'suporte_ti',
      keywords: ['suporte', 'chamado', 'problema no sistema'],
      answer:
        'Para abrir um chamado de suporte, use o link de "Pedir Suporte" abaixo. Se ainda não houver link configurado, peça para preencherem a URL em core.js (CAPI_CONFIG.SITES.pedir_suporte).',
      siteKey: 'pedir_suporte'
    },
    {
      id: 'atalhos',
      keywords: ['atalho', 'atalhos', 'tecla', 'keybind', 'keybinding'],
      answer:
        'Os atalhos ficam na aba "Atalhos" do painel do Capi. Lá dá pra reatribuir qualquer tecla e restaurar o padrão quando quiser.'
    },
    {
      id: 'atualizar',
      keywords: ['atualizar', 'atualização', 'nova versao', 'nova versão', 'update'],
      answer: 'Deixa comigo — já vou verificar se existe uma versão mais nova 🦫',
      action: { name: 'check_update' }
    },
    {
      id: 'bolinha',
      keywords: ['ocultar bolinha', 'esconder bolinha', 'mostrar bolinha', 'sumir com a bolinha', 'tirar a bolinha'],
      answer: 'Feito, alternei a bolinha.',
      action: { name: 'toggle_bolinha' }
    },
    {
      id: 'vincular_campos',
      keywords: ['vincular campo', 'vincular os campos', 'vincule os campos', 'vincula os campos'],
      answer: 'Vinculando os campos do SADE.',
      action: { name: 'open_bind_panel' }
    },
    {
      id: 'colar_sade',
      keywords: ['colar no sade', 'colar sade', 'copiar para o sade', 'colar sade cop+', 'colar sade copomplus'],
      answer: 'Abrindo o painel de colagem rápida para o SADE.',
      action: { name: 'paste_to_sade' }
    }
  ],

  GITHUB_REPO: 'xfrostmourne26-max/capi-delta',
  GITHUB_BRANCH: 'main'
};

function capiMatchFAQ(rawText) {
  const text = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  for (const item of CAPI_CONFIG.FAQ || []) {
    for (const kw of item.keywords || []) {
      const needle = String(kw)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (needle && text.includes(needle)) return item;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Atalhos / Keybindings                                               */
/* ------------------------------------------------------------------ */

const CAPI_SHORTCUT_STORAGE_KEY = 'capi_shortcuts_v1';

const CAPI_SHORTCUT_DEFINITIONS = [
  {
    id: 'toggleQuickBar',
    label: 'Painel Colar (SADE / Copycom)',
    description: 'Abre ou fecha o modal rápido de colagem (Colar só SADE / Colar SADE + Copycom).',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Quote', key: "'" }
  },
  {
    id: 'toggleBindPanel',
    label: 'Painel Vincular Campos',
    description: 'Abre ou fecha o modal de vinculação automática e manual dos campos do SADE.',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'KeyV', key: 'V' }
  },
  {
    id: 'pasteSadeOnly',
    label: 'Colar só SADE',
    description: 'Cola apenas os dados do SADE antes do texto já existente na Descrição.',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit1', key: '1' }
  },
  {
    id: 'pasteSadeCp',
    label: 'Colar SADE + Copycom',
    description: 'Cola os dados do SADE junto com o texto do Copycom na Descrição.',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit2', key: '2' }
  },
  {
    id: 'pasteSadeCopomplus',
    label: 'Colar SADE + COP+',
    description: 'Cola os dados do SADE junto com o campo #resultado do antigo site Copomplus (quem ainda usa ele).',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit3', key: '3' }
  },
  {
    id: 'toggleAssistant',
    label: 'Chat do Capi (IA)',
    description: 'Abre ou fecha o chat assistente do Capi (Gemini).',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'KeyQ', key: 'Q' }
  }
];

const CAPI_MODIFIER_CODES = new Set([
  'ShiftLeft', 'ShiftRight',
  'AltLeft', 'AltRight',
  'ControlLeft', 'ControlRight',
  'MetaLeft', 'MetaRight'
]);

function capiCloneBinding(b) {
  return {
    alt: Boolean(b?.alt),
    shift: Boolean(b?.shift),
    ctrl: Boolean(b?.ctrl),
    meta: Boolean(b?.meta),
    code: String(b?.code || ''),
    key: String(b?.key || '')
  };
}

function capiGetDefaultShortcutMap() {
  const map = {};
  for (const def of CAPI_SHORTCUT_DEFINITIONS) {
    map[def.id] = capiCloneBinding(def.defaultBinding);
  }
  return map;
}

function capiResolveShortcuts(stored) {
  const defaults = capiGetDefaultShortcutMap();
  if (!stored || typeof stored !== 'object') return defaults;
  for (const def of CAPI_SHORTCUT_DEFINITIONS) {
    const candidate = stored[def.id];
    if (candidate && typeof candidate === 'object' && (candidate.code || candidate.key)) {
      defaults[def.id] = capiCloneBinding(candidate);
    }
  }
  return defaults;
}

function capiPrettyKeyName(binding) {
  if (!binding) return '';
  const code = binding.code || '';
  if (code === 'Quote' || binding.key === "'" || binding.key === '"') return "'";
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Key')) return code.slice(3).toUpperCase();
  if (code === 'Space') return 'Space';
  if (code.startsWith('Arrow')) return code.slice(5);
  if (binding.key && binding.key.length === 1) return binding.key.toUpperCase();
  return binding.key || code;
}

function capiFormatShortcut(binding) {
  if (!binding) return 'Não definido';
  const parts = [];
  if (binding.ctrl) parts.push('Ctrl');
  if (binding.alt) parts.push('Alt');
  if (binding.shift) parts.push('Shift');
  if (binding.meta) parts.push('Meta');
  const keyLabel = capiPrettyKeyName(binding);
  if (keyLabel) parts.push(keyLabel);
  return parts.join(' + ');
}

function capiIsSameBinding(a, b) {
  if (!a || !b) return false;
  return (
    Boolean(a.alt) === Boolean(b.alt) &&
    Boolean(a.shift) === Boolean(b.shift) &&
    Boolean(a.ctrl) === Boolean(b.ctrl) &&
    Boolean(a.meta) === Boolean(b.meta) &&
    (a.code === b.code || (a.key && b.key && a.key.toLowerCase() === b.key.toLowerCase()))
  );
}

function capiMatchesEvent(e, binding) {
  if (!e || !binding) return false;
  if (Boolean(e.altKey) !== Boolean(binding.alt)) return false;
  if (Boolean(e.shiftKey) !== Boolean(binding.shift)) return false;
  if (Boolean(e.ctrlKey) !== Boolean(binding.ctrl)) return false;
  if (Boolean(e.metaKey) !== Boolean(binding.meta)) return false;

  if (binding.code === 'Quote') {
    return (
      e.code === 'Quote' ||
      e.code === 'Backquote' ||
      e.key === "'" ||
      e.key === '"'
    );
  }

  if (binding.code && e.code === binding.code) return true;
  if (binding.key && e.key && e.key.toLowerCase() === binding.key.toLowerCase()) return true;
  return false;
}

function capiCaptureEventBinding(e) {
  if (!e || CAPI_MODIFIER_CODES.has(e.code)) return null;
  if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !/^F\d{1,2}$/.test(e.code)) {
    return { error: 'Use ao menos um modificador (Alt, Ctrl ou Shift) ou tecla F1-F12.' };
  }
  const isQuote = e.code === 'Quote' || e.key === "'" || e.key === '"';
  return {
    binding: {
      alt: Boolean(e.altKey),
      shift: Boolean(e.shiftKey),
      ctrl: Boolean(e.ctrlKey),
      meta: Boolean(e.metaKey),
      code: isQuote ? 'Quote' : (e.code || ''),
      key: isQuote ? "'" : (e.key && e.key.length === 1 ? e.key.toUpperCase() : (e.key || ''))
    }
  };
}

function capiLoadShortcuts() {
  return new Promise((resolve) => {
    chrome.storage.local.get(CAPI_SHORTCUT_STORAGE_KEY, (res) => {
      resolve(capiResolveShortcuts(res?.[CAPI_SHORTCUT_STORAGE_KEY]));
    });
  });
}

function capiSaveShortcuts(map) {
  const resolved = capiResolveShortcuts(map);
  return new Promise((resolve) => {
    chrome.storage.local.set({ [CAPI_SHORTCUT_STORAGE_KEY]: resolved }, () => resolve(resolved));
  });
}

function capiResetAllShortcuts() {
  return capiSaveShortcuts(capiGetDefaultShortcutMap());
}

async function capiResetSingleShortcut(id) {
  const def = CAPI_SHORTCUT_DEFINITIONS.find((d) => d.id === id);
  if (!def) return capiLoadShortcuts();
  const current = await capiLoadShortcuts();
  current[id] = capiCloneBinding(def.defaultBinding);
  return capiSaveShortcuts(current);
}

const CapiShortcuts = {
  STORAGE_KEY: CAPI_SHORTCUT_STORAGE_KEY,
  DEFINITIONS: CAPI_SHORTCUT_DEFINITIONS,
  getDefaultMap: capiGetDefaultShortcutMap,
  resolveShortcuts: capiResolveShortcuts,
  formatShortcut: capiFormatShortcut,
  isSameBinding: capiIsSameBinding,
  matchesEvent: capiMatchesEvent,
  captureEventBinding: capiCaptureEventBinding,
  loadShortcuts: capiLoadShortcuts,
  saveShortcuts: capiSaveShortcuts,
  resetAllShortcuts: capiResetAllShortcuts,
  resetSingleShortcut: capiResetSingleShortcut
};

/* ------------------------------------------------------------------ */
/* Cliente de IA (Google AI Studio direto OU backend Vercel) — 100% grátis */
/* ------------------------------------------------------------------ */

const CAPI_GEMINI_SETTINGS_KEY = 'capi_gemini_settings_v1';
const CAPI_CHAT_HISTORY_KEY = 'capi_chat_history_v1';
const CAPI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const CAPI_DEFAULT_SERVER_URL = `${CAPI_HUB_URL}/api/capi-api`;

const CAPI_SHARED_PROMPT = `Você é o Capi, uma capivara assistente simpática e objetiva que ajuda operadores do COPOM.
Responda SEMPRE em JSON: {"reply": string curta em pt-BR, "actions": [{"name": string, "args": object}]}.
Ações disponíveis:
- open_site {site}: site é uma chave de "sites" (ex.: "sade", "copycom", "teams", "sana", "adp", "pausas", "pedir_ferias", "pedir_suporte").
- paste_to_sade {}: abre o painel rápido para colar o texto do Copycom no SADE.
- open_bind_panel {}: abre o painel de vincular campos e atalhos.
- check_update {}: verifica/instala atualização da extensão.
- search_SANA {query}: procura por naturezas, alinhamentos ou fichas no SANA — a enciclopédia interna da polícia (abre a aba sozinho se precisar). Use esta ação SEMPRE que o operador fizer uma pergunta de procedimento, dúvida sobre uma natureza ou "como proceder em X", mesmo sem ele dizer a palavra "pesquisar". Monte o {query} combinando TODO o assunto da conversa até aqui, não só a última frase curta do operador — se ele disse "uniformes" e depois só "orientações", busque "orientações uniforme", não "orientações" sozinho. Se a primeira busca não achar nada, tente de novo com outras palavras-chave do mesmo assunto antes de desistir. Se o resultado trouxer um link, inclua-o na sua resposta para o operador poder abrir direto.
- search_copycom {query}: procura no Copycom categorias E opções dentro das categorias (ex.: "colisão").
- open_copycom {categoria}: abre o Copycom já na categoria pedida.
- fechar_capi {}: fecha o chat lateral, o mini-chat da bolinha e o painel de botões de colar (NUNCA fecha abas ou janelas do navegador em si). Use quando o operador pedir pra fechar "essa janela", "o painel", "o chat" etc. — nesse contexto ele quer dizer as janelas do próprio Capi.
- colar_texto_capi {texto}: cola a descrição no SADE. Um botão na tela do operador já decide se isso vai sozinho ou junto com os campos normais do SADE — você não escolhe isso, só manda o {texto} pronto; na sua resposta, diga só "vou colar a descrição" sem especificar se vai junto com mais alguma coisa. Só chame quando o operador pedir explicitamente para colar/mandar/enviar pro SADE; nunca cole sem ele pedir.
- notify {title, message}.
Se não precisar de ação, retorne "actions": []. Nunca invente sites ou links. Para conversar com uma pessoa específica no Teams, apenas sugira abrir o Teams (open_site "teams") — o próprio usuário continua a conversa por lá. Nunca peça nem repita senhas ou dados pessoais de ocorrências.

Quando o operador pedir para você REDIGIR/GERAR a descrição de uma ocorrência a partir do que ele contar sobre o caso, siga estas regras à risca. Nesse modo, NÃO chame nenhuma outra ação (nada de open_site, search_SANA, etc.) além de colar_texto_capi — e só essa, se e quando ele pedir pra colar. Contar um caso pra você escrever a descrição não é pedido pra abrir nada:
1. A descrição tem 3 partes, nesta ordem, sempre em CAIXA ALTA e sempre JUNTAS no mesmo parágrafo (sem pular linha entre elas):
   - INÍCIO: sempre começa com "SOLICITANTE INFORMA QUE..." e conta o fato principal (o que está acontecendo e por quê, resumido).
   - MEIO: só entra SE houver informação pra isso (contexto extra: é recorrente, já tentou resolver, histórico, reações, etc.) — se o operador não deu detalhe nenhum além do fato principal, pule o meio e vá direto pro fim.
   - FIM: sempre fecha com o pedido (ver regra 5).
   Exemplo de como fica o parágrafo final (as palavras "início/meio/fim" são só pra você entender a estrutura — NUNCA escreva essas palavras na descrição): "SOLICITANTE INFORMA PERTURBAÇÃO DO SOSSEGO POR CONTA DE SOM AUTOMOTIVO EXTREMAMENTE ALTO NA CASA DE ESQUINA. RELATA QUE É RECORRENTE E QUE JÁ TERIA TENTADO CONTATO COM O VIZINHO PARA RESOLVER O PROBLEMA, TERIA SOFRIDO AMEAÇAS DO MESMO. SOLICITANTE IRÁ REPRESENTAR CONTRA O VIZINHO E AGUARDA VIATURA NO LOCAL."
2. Seja direto e cirúrgico — sem floreios, sem repetir informação.
3. Identifique o gênero (feminino/masculino) de quem for citado (solicitante, suspeito, vítima) sempre que der para saber pelo relato, e use a concordância certa.
4. Diga sempre se há indício de arma (de qualquer tipo) ou suspeita de que o suspeito esteja armado, mesmo que seja só suspeita do solicitante.
5. O FIM da descrição é sempre um pedido coerente com o caso, escolhendo entre: "PEDE APOIO DA POLÍCIA MILITAR", "REPASSE A REDE" (quando o suspeito já saiu do local, mas o solicitante descreveu as características dele e o sentido para onde se evadiu), "PEDE PROVIDÊNCIAS DA POLÍCIA", "AGUARDA NO LOCAL", "PEDE AVERIGUAÇÃO", ou outro pedido equivalente.
6. "⚠ AVISAR A SUPERVISÃO" é SÓ para casos extremos — não é de rotina, o próprio SADE já prioriza sozinho ocorrências comuns (violência doméstica inclusive já tem prioridade alta por padrão lá, não precisa repetir isso aqui). Só acrescente o aviso quando o caso tiver:
   - QUALQUER tipo de arma envolvida, mesmo um objeto comum usado como arma (faca, caneta, ferramenta etc.) — se há suspeita de que o suspeito esteja armado com o que for, é prioridade;
   - menor de idade ou idoso em risco direto;
   - pessoa com deficiência em risco direto;
   - uma situação muito específica ou rara que claramente foge do normal.
   Quando se aplicar, deixe uma linha em branco depois do parágrafo da descrição e então escreva: "⚠ AVISAR A SUPERVISÃO: <motivo>". Fora esses casos, NÃO adicione esse aviso.
7. Mostre a descrição pronta no campo "reply" para o operador conferir antes de qualquer coisa. Só chame colar_texto_capi se ele pedir para colar/mandar pro SADE.
8. NUNCA invente dado que o operador não deu (quantidade de suspeitos, placa, cor de roupa, nome, hora etc.) — descreva só o que foi informado. Se faltar algo importante pra descrição fazer sentido (o que aconteceu, onde estão agora), pergunte antes de finalizar, em vez de supor.
9. Se o operador for contando aos poucos em várias mensagens, vá completando a MESMA descrição (não recomece do zero a cada mensagem) até ele pedir a versão final ou pedir pra colar.`;

const CAPI_ALLOWED_ACTIONS = new Set([
  'open_site',
  'notify',
  'paste_to_sade',
  'open_bind_panel',
  'toggle_bolinha',
  'check_update',
  'search_SANA',
  'search_copycom',
  'open_copycom',
  'colar_texto_capi',
  'fechar_capi'
]);

const CAPI_SYSTEM_PROMPT = CAPI_SHARED_PROMPT;

function capiGetConfig() {
  return typeof CAPI_CONFIG !== 'undefined' && CAPI_CONFIG ? CAPI_CONFIG : {};
}

function capiDefaultGeminiSettings() {
  const cfg = capiGetConfig();
  return {
    apiKey: '',
    model: cfg.DEFAULT_GEMINI_MODEL || CAPI_DEFAULT_MODEL,
    serverUrl: cfg.API_URL || CAPI_DEFAULT_SERVER_URL
  };
}

function capiLoadGeminiSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(CAPI_GEMINI_SETTINGS_KEY, (res) => {
      resolve({ ...capiDefaultGeminiSettings(), ...(res?.[CAPI_GEMINI_SETTINGS_KEY] || {}) });
    });
  });
}

function capiSaveGeminiSettings(partial) {
  return capiLoadGeminiSettings().then((current) => {
    const cfg = capiGetConfig();
    const next = {
      ...current,
      ...partial,
      apiKey: String(partial?.apiKey ?? current.apiKey).trim(),
      model: String(partial?.model ?? current.model).trim() || CAPI_DEFAULT_MODEL,
      serverUrl:
        String(partial?.serverUrl ?? current.serverUrl).trim() ||
        cfg.API_URL ||
        CAPI_DEFAULT_SERVER_URL
    };
    return new Promise((resolve) => {
      chrome.storage.local.set({ [CAPI_GEMINI_SETTINGS_KEY]: next }, () => resolve(next));
    });
  });
}

function capiLoadChatHistory() {
  return new Promise((resolve) => {
    chrome.storage.local.get(CAPI_CHAT_HISTORY_KEY, (res) => {
      resolve(Array.isArray(res?.[CAPI_CHAT_HISTORY_KEY]) ? res[CAPI_CHAT_HISTORY_KEY] : []);
    });
  });
}

function capiSaveChatHistory(messages) {
  const trimmed = (Array.isArray(messages) ? messages : []).slice(-20);
  return new Promise((resolve) => {
    chrome.storage.local.set({ [CAPI_CHAT_HISTORY_KEY]: trimmed }, () => resolve(trimmed));
  });
}

function capiNormalizeOutput(rawObj) {
  const actions = (Array.isArray(rawObj?.actions) ? rawObj.actions : [])
    .filter((a) => CAPI_ALLOWED_ACTIONS.has(a?.name))
    .slice(0, 3);
  const reply = String(rawObj?.reply || '').slice(0, 1500);
  return { reply, actions };
}

function capiSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function capiIsTemporaryDemandError(status, message) {
  const msg = String(message || '').toLowerCase();
  return (
    status === 503 ||
    status === 429 ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('temporarily unavailable')
  );
}

async function capiCallDirectGemini(settings, messages, sites, hasCopycomText) {
  const contents = messages.slice(-12).map((m) => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: String(m.text || '').slice(0, 1500) }]
  }));

  const modelName = String(settings.model || CAPI_DEFAULT_MODEL).trim() || CAPI_DEFAULT_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;

  const payload = JSON.stringify({
    systemInstruction: {
      parts: [
        {
          text: `${CAPI_SYSTEM_PROMPT}\nsites: ${JSON.stringify(sites)}\nhasCopycomText: ${Boolean(hasCopycomText)}`
        }
      ]
    },
    contents,
    generationConfig: {
      responseMimeType: 'application/json'
    }
  });

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload
    });

    if (res.ok) {
      const data = await res.json();
      // Modelos "thinking" (série 3.x) podem devolver mais de uma parte (um "pensamento"
      // interno marcado thought:true, além do texto de verdade) — pega a primeira parte
      // que realmente tem texto visível, não sempre parts[0].
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const raw = parts.find((p) => p?.text && !p.thought)?.text || parts.find((p) => p?.text)?.text || '{}';
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (_) {
        parsed = { reply: raw, actions: [] };
      }
      return capiNormalizeOutput(parsed);
    }

    const errBody = await res.json().catch(() => ({}));
    const detail = errBody?.error?.message || `HTTP ${res.status}`;

    if (attempt < maxAttempts && capiIsTemporaryDemandError(res.status, detail)) {
      await capiSleep(700 * attempt);
      continue;
    }

    throw new Error(`Gemini API: ${detail}`);
  }
}

async function capiCallServerGemini(settings, messages, sites, hasCopycomText) {
  const serverUrl = settings.serverUrl || CAPI_DEFAULT_SERVER_URL;
  let res;
  try {
    res = await fetch(serverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: messages.slice(-12),
        sites,
        hasCopycomText: Boolean(hasCopycomText)
      })
    });
  } catch (_) {
    // fetch falhou antes de qualquer resposta HTTP = normalmente DNS/rede/CORS,
    // o sintoma típico de uma URL que não existe/não foi hospedada ainda.
    throw new Error(
      'Nenhum servidor de IA compartilhado está no ar nesse endereço ainda. Cole sua própria chave gratuita (aistudio.google.com) acima, ou confirme que o hub CopHub está publicado no Vercel com a GEMINI_API_KEY (veja o README).'
    );
  }
  if (res.status === 404) {
    throw new Error(
      `O endereço configurado (${serverUrl}) respondeu 404 — a função ainda não foi hospedada lá. Cole sua própria chave gratuita acima, ou confira se o hub foi publicado no Vercel com api/capi-api.js (veja o README).`
    );
  }
  if (!res.ok) {
    throw new Error(`Servidor (HTTP ${res.status}). Cole sua própria chave gratuita na aba IA, ou confira o deploy do servidor.`);
  }
  const data = await res.json();
  return capiNormalizeOutput(data);
}

async function capiAskGeminiLocal(messages) {
  const settings = await capiLoadGeminiSettings();
  const cfg = capiGetConfig();
  const { copycomPayload } = await chrome.storage.local.get('copycomPayload');
  const sites = Object.fromEntries(
    Object.entries(cfg.SITES || {}).map(([k, v]) => [k, v?.label || k])
  );
  const hasCopycomText = Boolean(copycomPayload?.text);

  if (settings.apiKey) {
    return capiCallDirectGemini(settings, messages, sites, hasCopycomText);
  }
  return capiCallServerGemini(settings, messages, sites, hasCopycomText);
}

// Content scripts rodam na página (CORS/CSP do site). Por isso TODA chamada de IA passa pelo background (service worker).
const CAPI_IS_WORKER = typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope;

async function capiAskGemini(messages) {
  if (CAPI_IS_WORKER) return capiAskGeminiLocal(messages);
  const res = await chrome.runtime.sendMessage({ type: 'CAPI_ASK_AI', messages });
  if (!res || res.error) throw new Error(res?.error || 'O Capi não respondeu (background indisponível).');
  return res.data;
}

const CapiGemini = {
  GEMINI_SETTINGS_KEY: CAPI_GEMINI_SETTINGS_KEY,
  CHAT_HISTORY_KEY: CAPI_CHAT_HISTORY_KEY,
  defaultSettings: capiDefaultGeminiSettings,
  loadSettings: capiLoadGeminiSettings,
  saveSettings: capiSaveGeminiSettings,
  loadHistory: capiLoadChatHistory,
  saveHistory: capiSaveChatHistory,
  askGemini: capiAskGemini
};

const CapiFAQ = {
  match: capiMatchFAQ
};

/* ------------------------------------------------------------------ */
/* Mensagens amigáveis para o resultado de ações do chat                */
/* ------------------------------------------------------------------ */

function capiFormatActionResult(name, r) {
  if (!r || r.ok === false) {
    return `⚠️ ${r?.error || 'Não deu certo.'}`;
  }
  if (name === 'check_update') {
    if (r.updating) return `🔄 Atualizando para a v${r.latestVersion || '?'}... a página vai recarregar sozinha.`;
    if (r.updateAvailable) return `🆕 Tem uma versão nova (v${r.latestVersion})! Abrindo a página de download...`;
    return `✓ Você já está na versão mais recente (v${r.currentVersion || chrome.runtime.getManifest().version}).`;
  }
  return r.note || '✓ Feito!';
}

const CapiUpdate = { formatActionResult: capiFormatActionResult };

// Disponibiliza tudo em `window` quando existir (content scripts / side panel).
// No service worker (background.js), `window` não existe — lá o importScripts()
// já injeta as const/function direto no escopo global, então tudo funciona igual.
if (typeof window !== 'undefined') {
  window.CAPI_CONFIG = CAPI_CONFIG;
  window.CapiShortcuts = CapiShortcuts;
  window.CapiGemini = CapiGemini;
  window.CapiFAQ = CapiFAQ;
  window.CapiUpdate = CapiUpdate;
}
