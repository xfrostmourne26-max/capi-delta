# 🦫 Capi — extensão do CopHub / COPOM

Assistente (chat + atalhos + colagem) que liga o **SADE**, o **SISCOP**, o **Copycom**, o **SANA** e o **Microsoft Teams**.

## Novidades da v3.12.0

- **SADE e SISCOP**: os dois botões de colar agora se chamam **SADE** (só os dados do sistema) e **COPYCOM**
  (dados + texto do Copycom) e **descobrem sozinhos** qual sistema o operador usa. O primeiro botão mostra o nome
  (SADE ou SISCOP). Usados em outra aba (ex.: no Copycom), o Capi leva até a aba do sistema certo — se houver
  os dois abertos, o último que você usou (ou o escolhido em *Painel lateral › Configurações*) — e cola lá.
  Sem aba aberta: nada acontece e aparece um aviso.
  - Os vínculos de campos são **separados por sistema** (`capi_bindings_v6`); os antigos migram para o SADE.
  - Reconhecimento: pelo endereço/título (`siscop`, `sade`, `harpya`, `syspm`), pelo que o Capi já aprendeu ou pelo
    seletor **"Sistema desta página"** do Painel de vínculos (clique direito no ícone › *Painel de vínculos*).
- **Botões de colar móveis e redimensionáveis**: arraste pela barrinha "⠿ mover" (ou pelo espaço entre os botões);
  **− / +** ou **Ctrl + roda do mouse** mudam o tamanho; **⟲** volta ao padrão. Posição e tamanho ficam salvos.
- **Copycom pela conversa**: *"gera o texto do Copycom: …"* (`copycom_gerar`) — o Capi escolhe a categoria, preenche
  as opções e devolve o texto pronto (e a resposta fica no histórico para um *"cola no SADE"* depois).
  Não mexe numa ocorrência que você já esteja preenchendo no Copycom (abre outra aba).
- **SANA pela conversa**: `list_alinhamentos` (últimos alinhamentos gerais), `search_SANA` e `post_alinhamento`
  (**publicar**: sempre mostra o texto e pede o seu "Sim" no painel lateral; exige estar logado no SANA como
  Supervisor ou superior — as regras do banco continuam valendo).
- **Teams**: `open_teams_chat` abre o chat com o suporte (Luis Murilo Castilho) reaproveitando uma aba do Teams —
  nunca a aba fixada que o Capi vigia para avisar de mensagens importantes.
- **Erro "Cannot access contents of the page…" corrigido** (ver abaixo).
- **Removido tudo do antigo Copomplus** (site fechado).
- Correções: `open_site` não navega mais a aba do SADE/SISCOP (podia apagar um registro em andamento); a IA pedia
  site `"SANA"` e o código só conhecia `"sana"`; detecção de campos não roda mais em todo site da internet.

## Sobre o erro `Falha ao injetar content.js`

O Capi tentava injetar o `content.js` em **toda** aba aberta ao instalar/iniciar — inclusive onde o Chrome não permite
(loja de extensões, abas descartadas, páginas de erro) ou onde a política da empresa / "Acesso ao site: ao clicar"
bloqueia o endereço. Agora só injeta em abas que importam (SADE/SISCOP, hub, Teams), pula o que é proibido, lembra do
que falhou e registra em nível *debug*. Se o **Acesso ao site** da extensão estiver limitado, o Capi avisa por
notificação e no painel lateral: `chrome://extensions › Capi › Detalhes › Acesso ao site › Em todos os sites`.

## Estrutura

```
manifest.json     nome, versão, permissões, scripts
core.js           config (HUB_URL, SITES, SUPORTE, FAQ), atalhos, prompts e cliente de IA
background.js     ações (allowlist), IA, atualização, Teams, escolha da aba SADE/SISCOP, ponte com o hub
content.js        colar no SADE/SISCOP, botões móveis, painel de vínculos, ponte com Copycom/SANA, tema
floating.js       bolinha + mini-chat
hub-bridge.js     só nas páginas do hub: pedidos da página (colar no SADE, abrir Teams, versão do Capi)
sidepanel.html/js painel: Chat, Importantes, Atalhos, IA, Configurações
teams-tab.js, teams-news.js   aba do Teams e vigia de mensagens importantes
```

## Sites (`core.js` → `CAPI_CONFIG.SITES`)

| Chave | Status |
|---|---|
| `hub`, `copycom`, `sana`, `suporte` | ✅ derivados de `CAPI_HUB_URL` |
| `sade`, `teams`, `pausas` | ✅ |
| `siscop` | ⚠️ preencha a URL se quiser que o Capi consiga **abrir** o site (para **colar** não precisa) |
| `adp` | ⚠️ é um `SAMLRequest` (login), costuma expirar |
| `pedir_ferias` | ❌ preencha a URL |

Quem atende suporte/ideias/dúvidas: `CAPI_CONFIG.SUPORTE` em `core.js` (e `shared/config.js` no hub).

## IA

O backend `api/capi-api.js` vive **só no hub** (Vercel; variável `GEMINI_API_KEY`). A extensão apenas chama
`/api/capi-api`. Os textos de sistema (`CAPI_SHARED_PROMPT` e `CAPI_COPYCOM_PROMPT`) existem nos dois lados
(modo "chave própria" na extensão): ao editar um, edite o outro igual.

## Mensagens Importantes do Teams

O `teams-news.js` observa o Teams Web (aba aberta) e avisa quando entra mensagem nova no canal padrão
(`CAPI_CONFIG.TEAMS_NEWS`) ou em qualquer item marcado como Importante.

## Instalação / atualização

Modo desenvolvedor: baixe o .zip (botão "Baixar o Capi" do hub), descompacte, `chrome://extensions › Modo do
desenvolvedor › Carregar sem compactação`. O Capi avisa de versões novas. Depois de atualizar, recarregue (F5) as abas
do SADE/SISCOP/hub.
