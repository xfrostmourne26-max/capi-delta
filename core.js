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
    //PROPRIO
    hub: { label: 'CopHub (início)', url: `${CAPI_HUB_URL}/` },
    copycom: { label: 'Copycom', url: `${CAPI_HUB_URL}/copycom/` },
    sana: { label: 'SANA (Naturezas e Monitorias)', url: `${CAPI_HUB_URL}/sana/` },
    suporte: { label: 'Suporte do CopHub (dúvidas frequentes)', url: `${CAPI_HUB_URL}/suporte/` },
    //INDRA
    indra: {label: 'INDRA', url:'https://login.indraweb.net/logon/LogonPoint/tmindex.html'},
    adp: {label: 'ADP', url:'https://apps.indraweb.net/prelogon.jsp?app=RECNOADP'},
    openUniversity: {label: 'OPEN UNIVERSITY', url:'https://openuniversity.csod.com/LMS/catalog/Welcome.aspx?tab_page_id=-67&tab_id=-1'},
    udemy: {label: 'UDEMY', url:'https://indra.udemy.com/organization/home/'},
    //PMPR
    sade: { label: 'SADE', url: 'https://harpya.pm.pr.gov.br/syspm-web/public/home' },
    siscop: { label: 'SISCOP', url: 'http://siscop03.pmpr.parana/siscopweb/' },
    pabx: { label: 'PABX', url: 'https://pabxip.copom.pmpr.parana/callcenter/login.php' },
    //OUTROS
    teams: { label: 'Microsoft Teams (Importante)', url: DEFAULT_IMPORTANT_TEAMS_URL },
    pausas: { label: 'Pausas / Alívio', url: 'https://analyst-relief-app.lovable.app' },
    pedir_ferias: { label: 'Pedir Férias', url: '' }
  },

  // Quem atende suporte/ideias/dúvidas no Teams (ação "open_teams_chat" e FAQ de suporte).
  SUPORTE: {
    NOME: 'Luis Murilo Castilho',
    EMAIL: 'lcastilhom@minsait.com',
    TEAMS_BASE: 'https://teams.cloud.microsoft',
    MENSAGENS: {
      suporte: 'Olá, Luis! Preciso de suporte no CopHub/Capi: ',
      ideia: 'Olá, Luis! Tenho uma ideia para o CopHub/Capi: ',
      duvida: 'Olá, Luis! Tenho uma dúvida: '
    }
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
      answer: 'Posso te levar ao chat do Teams com o suporte (Luis Murilo Castilho). Se for dúvida simples, olhe antes as dúvidas frequentes em cophub.vercel.app/suporte 🦫',
      action: { name: 'open_teams_chat', args: { tipo: 'suporte' } }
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
      keywords: ['colar no sade', 'colar sade', 'colar no siscop', 'colar siscop', 'copiar para o sade'],
      answer: 'Abrindo o painel de colagem rápida (SADE / SISCOP).',
      action: { name: 'paste_to_sade' }
    }
  ]
};

// Base de informações publicada no CopHub (cophub/capi-conhecimento.json); o background a mantém no storage.
let capiBase = [];
chrome.storage.local.get('capi_conhecimento', (d) => { capiBase = d.capi_conhecimento || []; });
chrome.storage.onChanged.addListener((c) => { if (c.capi_conhecimento) capiBase = c.capi_conhecimento.newValue || []; });

const capiNormBase = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const capiLinha = (i) => `${i.titulo}${i.numero ? ` (${i.numero})` : ''}: ${i.texto || ''}`;

// Responde sem IA só a perguntas curtas; pedidos como "gera a ocorrência..." seguem para a IA.
function capiMatchBase(rawText) {
  const t = ` ${capiNormBase(rawText)} `;
  const palavras = t.trim().split(' ').length;
  if (/ (gera|gerar|cria|criar|cola|colar|escreve|abre|abrir|copia|posta) /.test(t)) return null;
  if (palavras > 5 && !(palavras <= 14 && / (numero|ramal|transfiro|transferir|qual|quais|tem|como|onde) /.test(t))) return null;
  let achados = capiBase.filter((i) => (i.palavras || []).some((p) => t.includes(` ${capiNormBase(p)} `)));
  // Assunto específico (ex.: gravação do 190) vence os ramais que casariam só por citar "190" ou "PM".
  if (achados.some((i) => i.exclusivo)) achados = achados.filter((i) => i.exclusivo);
  if (!achados.length && / (numeros|ramais) /.test(t)) achados = capiBase.filter((i) => i.numero);
  return achados.length ? { answer: achados.map(capiLinha).join('\n') } : null;
}

function capiMatchFAQ(rawText) {
  const daBase = capiMatchBase(rawText);
  if (daBase) return daBase;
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

// Telefone no formato que o SADE espera: (41) 99999-0000 ou (41) 3333-0000, sem o zero de discagem nem o +55.
// O que não for DDD + número (sem DDD, 0800, ramal) volta só com os dígitos, como veio: o Capi não inventa DDD.
function capiFormatarTelefone(numero) {
  const original = String(numero || '').replace(/\D/g, '');
  if (/^0[3589]00/.test(original)) return original;
  let d = original.replace(/^0+/, '');
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2); // só com 12+ dígitos: 55 também é DDD
  const m = d.match(/^([1-9]{2})(9\d{4}|[2-9]\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : original;
}

/* ------------------------------------------------------------------ */
/* Atalhos / Keybindings                                               */
/* ------------------------------------------------------------------ */

const CAPI_SHORTCUT_STORAGE_KEY = 'capi_shortcuts_v1';

const CAPI_SHORTCUT_DEFINITIONS = [
  { id: 'pabxDisponivel', label: '☎️ PABX · Ficar disponível / voltar a logar', description: 'Funciona em qualquer aba; o Capi foca a janela do PABX.', defaultBinding: { alt: true, shift: false, ctrl: false, meta: false, code: 'KeyL', key: 'L' } },
  { id: 'pabxCopiar', label: '☎️ PABX · Enviar número para o CONTATO do SADE', description: 'Funciona em qualquer aba, sem sair de onde você está.', defaultBinding: { alt: true, shift: false, ctrl: false, meta: false, code: 'KeyC', key: 'C' } },
  { id: 'pabxCampo', label: '☎️ PABX · Ir ao campo de transferência', description: 'Funciona em qualquer aba; o Capi foca a janela do PABX.', defaultBinding: { alt: true, shift: false, ctrl: false, meta: false, code: 'KeyT', key: 'T' } },
  { id: 'pabxTransferir', label: '☎️ PABX · Transferir (com número no campo)', description: 'Funciona em qualquer aba; o Capi foca a janela do PABX.', defaultBinding: { alt: true, shift: false, ctrl: false, meta: false, code: 'Enter', key: 'Enter' } },
  { id: 'pabxDesligar', label: '☎️ PABX · Desligar (apertar 2 vezes)', description: 'Funciona em qualquer aba; o Capi foca a janela do PABX.', defaultBinding: { alt: true, shift: false, ctrl: false, meta: false, code: 'KeyX', key: 'X' } },
  {
    id: 'toggleQuickBar',
    label: 'Painel Colar (SADE ou SISCOP)',
    description: 'Abre ou fecha os botões rápidos de colagem (SADE / COPYCOM).',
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
    label: 'Colar SADE (só os dados)',
    description: 'Cola apenas os dados do sistema (SADE ou SISCOP) antes do texto já existente na Descrição.',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit1', key: '1' }
  },
  {
    id: 'pasteSadeCp',
    label: 'Colar COPYCOM (dados + texto)',
    description: 'Cola os dados do sistema (SADE ou SISCOP) junto com o texto do Copycom na Descrição.',
    defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit2', key: '2' }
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
- open_site {site}: site é uma chave de "sites" (ex.: "sade", "copycom", "teams", "sana", "adp", "pausas", "suporte", "pedir_ferias").
- paste_to_sade {}: abre o painel rápido de colar (botões SADE e COPYCOM) — funciona no SADE e no SISCOP, o Capi descobre sozinho qual o operador usa.
- open_bind_panel {}: abre o painel de vincular campos e atalhos.
- hub_ir {caminho}: leva o operador a qualquer página do CopHub: "/", "/copycom/", "/sana/", "/sana/#natureza-<id>", "/suporte/?q=<dúvida>", "/privacidade/".
- hub_ler {}: lê a tela do CopHub aberta (texto e campos). Use quando perguntarem sobre "esta página/tela" ou antes de preencher algo nela.
- hub_preencher {campos}: {"id do campo": valor}, só com ids vistos em CAMPOS. Nunca envia nem salva: peça para o operador conferir.
- check_update {}: verifica/instala atualização da extensão.
- search_SANA {query}: procura por naturezas no SANA — a enciclopédia interna da polícia (abre a aba sozinho se precisar). Use esta ação SEMPRE que o operador fizer uma pergunta de procedimento, dúvida sobre uma natureza ou "como proceder em X", mesmo sem ele dizer a palavra "pesquisar". Monte o {query} combinando TODO o assunto da conversa até aqui, não só a última frase curta do operador — se ele disse "uniformes" e depois só "orientações", busque "orientações uniforme", não "orientações" sozinho. Se a primeira busca não achar nada, tente de novo com outras palavras-chave do mesmo assunto antes de desistir. O resultado da busca, com os links clicáveis, aparece sozinho logo abaixo da sua resposta: NÃO repita links, NÃO chame open_site junto e responda só com uma frase curta (ex.: "Procurando no SANA...").
- search_copycom {query}: procura no Copycom categorias E opções dentro das categorias (ex.: "colisão").
- open_copycom {categoria}: abre o Copycom já na categoria pedida.
- open_teams_chat {para, mensagem}: quando o operador pedir para mandar mensagem a um colega, use {para} = nome da pessoa e {mensagem} = o texto pedido (fica pré-escrito; quem envia é o operador).
- open_teams_chat {tipo, mensagem}: abre o chat do Teams com o responsável pelo suporte (Luis Murilo Castilho). tipo: "suporte" (algo não funciona), "ideia" (sugestão de melhoria) ou "duvida" (dúvida que você não consegue resolver). {mensagem} é opcional e fica pré-escrita no chat. USE esta ação quando o operador pedir ajuda ou suporte humano, ou quando você tentou e não consegue resolver (erro, algo que você não sabe responder): diga em uma frase que pode chamar o suporte (o painel pergunta ao operador se ele quer ir antes de abrir o Teams) e coloque em {mensagem} um resumo curto do problema.
- copycom_gerar {situacao}: o Capi escolhe a categoria no Copycom, preenche as opções e devolve o texto padronizado da ocorrência. Use quando o operador pedir para gerar/montar o texto "do Copycom" (ou "pelo Copycom"). {situacao} = TODO o relato do operador até aqui. Não confunda com a descrição livre escrita por você (regras mais abaixo): só use copycom_gerar quando ele falar em Copycom/categoria padronizada.
- fechar_capi {}: fecha o chat lateral, o mini-chat da bolinha e o painel de botões de colar (NUNCA fecha abas ou janelas do navegador em si). Use quando o operador pedir pra fechar "essa janela", "o painel", "o chat" etc. — nesse contexto ele quer dizer as janelas do próprio Capi.
- colar_texto_capi {texto}: cola a descrição no SADE. Você só manda o {texto} pronto; na sua resposta, diga só "vou colar a descrição". Só chame quando o operador pedir explicitamente para colar/mandar/enviar pro SADE; nunca cole sem ele pedir.
- notify {title, message}.
Se não precisar de ação, retorne "actions": []. Nunca invente sites ou links. Nunca peça nem repita senhas ou dados pessoais de ocorrências.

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

// Preenchimento do Copycom (ação copycom_gerar). Mesmo texto do backend api/capi-api.js (SYSTEM_COPYCOM).
const CAPI_COPYCOM_PROMPT = `Você preenche o formulário do COPYCOM (gerador de textos de ocorrências do COPOM/190) a partir do relato de um operador.
Responda SOMENTE em JSON, sem texto fora dele. Regras gerais:
- NUNCA invente dado que o relato não trouxe (nomes, placas, quantidades, horários). Se não há informação para um campo, não o inclua.
- Use exatamente os "id" dos campos e, nos campos com "opcoes", exatamente o "valor" da opção escolhida.
- Tipos: texto/area -> string; numero -> número; data -> "AAAA-MM-DD"; hora -> "HH:MM"; checkbox -> true/false; lista/radio -> "valor" da opção; multi -> lista de "valor".
Etapa "categoria": receberá {"relato": string, "categorias": [{"id","nome","descricao"}]} e deve responder {"categoria": "<id da categoria que melhor combina>"} (ou {"categoria": null} se nenhuma servir).
Etapa "campos": receberá {"relato": string, "categoria": string, "campos": [{"id","tipo","rotulo","obrigatorio","valor","opcoes"}]} e deve responder {"campos": {"<id>": <valor>}} só com os campos que o relato permite preencher.`;

const CAPI_ALLOWED_ACTIONS = new Set([
  'open_site',
  'open_teams_chat',
  'copycom_gerar',
  'notify',
  'paste_to_sade',
  'open_bind_panel',
  'toggle_bolinha',
  'check_update',
  'hub_ir',
  'hub_ler',
  'hub_preencher',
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
    parts: [{ text: String(m.text || '').slice(0, 6000) }]
  }));

  const modelName = String(settings.model || CAPI_DEFAULT_MODEL).trim() || CAPI_DEFAULT_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;

  const base = capiBase.length ? `\nBASE DE INFORMAÇÕES DO COPOM (não invente números nem cidades fora dela):\n${capiBase.map(capiLinha).join('\n')}` : '';
  const payload = JSON.stringify({
    systemInstruction: {
      parts: [
        {
          text: `${CAPI_SYSTEM_PROMPT}\nsites: ${JSON.stringify(sites)}\nhasCopycomText: ${Boolean(hasCopycomText)}${base}`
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

/* ------------------------------------------------------------------ */
/* Conta do Teams Web (quem está logado) — melhor esforço              */
/* ------------------------------------------------------------------ */
// AUTO-CONTIDA de propósito: o background a injeta nas abas do Teams com chrome.scripting.executeScript({ func }),
// que serializa só o corpo da função (nada de variáveis externas aqui dentro).
// Lê o cache de login do próprio Teams (local e session storage). Não é validado pela Microsoft.
function capiLerIdentidadeTeams() {
  const dec = (jwt) => {
    try {
      const b = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4)))));
    } catch (_) { return null; }
  };
  const ehEmail = (s) => /^[^@\s#]+@[^@\s]+\.[^@\s]+$/.test(s);
  const candidatos = [];
  const add = (email, name, peso, exp) => {
    email = String(email || '').trim().toLowerCase();
    if (!ehEmail(email)) return;
    candidatos.push({ email, name: String(name || '').trim(), peso, exp: Number(exp) || 0 });
  };
  const daClaims = (c, peso) => {
    if (!c || typeof c !== 'object') return;
    add(c.preferred_username || c.upn || c.email || c.unique_name, c.name, peso, c.exp);
  };
  const reJwt = /eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g;

  for (const store of [globalThis.localStorage, globalThis.sessionStorage]) {
    if (!store) continue;
    let n = 0;
    try { n = store.length; } catch (_) { continue; }
    for (let i = 0; i < n; i++) {
      let k, raw;
      try { k = store.key(i); raw = store.getItem(k); } catch (_) { continue; }
      if (!k || !raw || raw.length > 400000) continue;

      // 1) Entradas do MSAL em JSON (id token / conta). Se o Teams criptografar, "secret"/"username" não existem: cai no 2.
      if (raw[0] === '{') {
        let v = null;
        try { v = JSON.parse(raw); } catch (_) {}
        if (v && typeof v === 'object') {
          if (typeof v.secret === 'string' && v.secret.startsWith('eyJ') && /idtoken/i.test(String(v.credentialType || k))) daClaims(dec(v.secret), 3);
          else if (typeof v.username === 'string' && (v.homeAccountId || v.localAccountId || v.environment)) add(v.username, v.name, 1);
        }
      }
      // 2) Qualquer JWT guardado (tokens do Teams/Graph trazem upn / preferred_username / unique_name).
      if (raw.includes('eyJ')) {
        const achados = raw.match(reJwt);
        if (achados) for (const j of achados.slice(0, 4)) daClaims(dec(j), 2);
      }
    }
  }
  if (!candidatos.length) return null;
  candidatos.sort((a, b) => b.peso - a.peso || b.exp - a.exp);
  const m = candidatos[0];
  return { email: m.email, name: (m.name || m.email.split('@')[0]).slice(0, 120), ts: Date.now() };
}

// Repete a chamada (até 3 vezes) em falha de rede, limite ou erro do servidor.
async function capiFetchInsistente(url, opcoes) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      const res = await fetch(url, opcoes);
      if (tentativa >= 3 || (res.status !== 429 && res.status < 500)) return res;
    } catch (e) {
      if (tentativa >= 3) throw e;
    }
    await capiSleep(800 * tentativa);
  }
}

async function capiCallServerGemini(settings, messages, sites, hasCopycomText) {
  const serverUrl = settings.serverUrl || CAPI_DEFAULT_SERVER_URL;
  // Quem está falando (conta do Teams): o servidor usa isso, com o cadastro da equipe, para personalizar a resposta.
  const { capi_identidade: auto, capi_identidade_manual: manual } = await chrome.storage.local.get(['capi_identidade', 'capi_identidade_manual']);
  const eu = manual?.email ? manual : auto?.email ? auto : null;
  let res;
  try {
    res = await capiFetchInsistente(serverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: messages.slice(-12),
        sites,
        hasCopycomText: Boolean(hasCopycomText),
        usuario: eu ? { email: eu.email, name: eu.name } : undefined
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

// Chamada "estruturada" usada pela ação copycom_gerar (só no background): devolve o JSON da etapa.
async function capiAskCopycomLocal(payload) {
  const settings = await capiLoadGeminiSettings();
  const texto = JSON.stringify(payload).slice(0, 24000);
  if (settings.apiKey) {
    const model = String(settings.model || CAPI_DEFAULT_MODEL).trim() || CAPI_DEFAULT_MODEL;
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: CAPI_COPYCOM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: texto }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );
    if (!res.ok) throw new Error(`Gemini API: HTTP ${res.status}`);
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const raw = parts.find((p) => p?.text && !p.thought)?.text || parts.find((p) => p?.text)?.text || '{}';
    try { return JSON.parse(raw); } catch (_) { return {}; }
  }
  const res = await fetch(settings.serverUrl || CAPI_DEFAULT_SERVER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'copycom', payload })
  }).catch(() => null);
  if (!res || !res.ok) throw new Error(`O servidor de IA não respondeu${res ? ` (HTTP ${res.status})` : ''}. Tente de novo ou use sua própria chave na aba Configurações.`);
  return res.json();
}

async function capiAskGeminiLocal(messages) {
  const settings = await capiLoadGeminiSettings();
  const cfg = capiGetConfig();
  const { copycomPayload } = await chrome.storage.local.get('copycomPayload');
  const sites = Object.fromEntries(
    Object.entries(cfg.SITES || {}).map(([k, v]) => [k, v?.label || k])
  );
  const hasCopycomText = Boolean(copycomPayload?.text);

  // O cadastro da equipe só existe no servidor: perguntas sobre pessoas vão para lá mesmo com chave própria.
  const ultima = String(messages.at(-1)?.text || '');
  if (settings.apiKey && /quem (é|e|eh)\b|curiosidade|anivers|equipe|supervisor/i.test(ultima)) {
    const doServidor = await capiCallServerGemini(settings, messages, sites, hasCopycomText).catch(() => null);
    if (doServidor) return doServidor;
  }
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
  askGemini: capiAskGemini,
  askCopycom: capiAskCopycomLocal   // só no background (service worker)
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
    if (r.status === 'throttled') return '⏳ O Chrome limitou a checagem. Tente de novo mais tarde.';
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

/* Comparação de fontes do Teams: usada pelo background e pelo teams-news.js */
function capiNorm(v) {
  return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function capiTeamsTokens(rawUrl) {
  const tokens = new Set();
  if (!rawUrl) return tokens;
  let url = String(rawUrl);
  try { url = decodeURIComponent(url); } catch (_) {}
  const thread = url.match(/19:[^/?&#\s]+@thread\.[a-z0-9._-]+/i);
  if (thread) tokens.add(thread[0].toLowerCase());
  try {
    const grupo = new URL(url).searchParams.get('groupId');
    if (grupo) tokens.add(grupo.toLowerCase());
  } catch (_) {}
  return tokens;
}

function capiTokensDaFonte(src) {
  const tokens = capiTeamsTokens(src.url);
  for (const k of [src.threadId, src.groupId]) if (k) tokens.add(String(k).toLowerCase());
  return tokens;
}
