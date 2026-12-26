# 🦫 Capi — extensão do CopHub / COPOM

Assistente (chat + atalhos + colagem) que liga o **SADE**, o **SISCOP**, o **Copycom**, o **SANA** e o **Microsoft Teams**.

## Novidades da v2.0.1

- Distribuição pela **Chrome Web Store**, com atualização automática; a checagem pelo GitHub foi removida.

- **Alt+Shift+Q** volta a abrir *e fechar* o painel lateral: o painel reconecta ao background sempre que ele "dorme" (antes o Capi esquecia que o painel estava aberto e só tentava abrir de novo), o atalho age só na janela atual e a página de opções (aberta numa aba) não é mais confundida com o painel.
- **Chat limpo**: o aviso de acesso aos sites e o botão *Liberar acesso aos sites* saíram do chat e foram para *Configurações › Acesso aos sites*.
- **Quem é você (login do CopHub)**: a conta do Teams agora é lida de local/session storage, de tokens e do cache do MSAL, e o Capi consulta as abas do Teams já abertas na hora do pedido (não depende mais de a aba ter sido aberta depois de instalar o Capi). O CopHub mostra o motivo real quando falha (Capi ausente, Teams fechado, domínio não autorizado).

- **Bolinha segue o usuário**: aparece só na aba que você está vendo, na janela em foco, e reaparece ao trocar de
  aba/janela (o background não guarda mais estado, então não "perde" a bolinha quando o Chrome pausa a extensão).
- **Duplo clique** na bolinha abre o chat completo (usa o clique do navegador, não mais contagem de tempo).
- **Mais sites com fala** (`cophub/capi-falas.json`: tiktok, reddit, geoguessr e clones, instagram, Banda B...). Cada
  site aceita uma lista de falas (sorteia uma). Nesses sites a bolinha aparece mesmo no modo "só sites da polícia".
  Edite o JSON no CopHub e publique: não precisa atualizar a extensão.
- **Alinhamentos/buscas no SANA**: se o Capi precisar abrir o SANA só para consultar, abre em segundo plano e **fecha
  sozinho**; os links vêm no resultado (a IA não repete mais link nem chama `open_site` junto).
- **Quem é você / quem é fulano**: o Capi lê a conta do Teams Web (melhor esforço) e o servidor usa o cadastro da equipe
  (`cophub/api/_equipe.js`) para responder "quem é...?". Se não reconhecer, digite o e-mail em
  *Configurações › Meu e-mail do Teams*.
- **Ajuda/suporte**: se o Capi não resolver, ele chama `open_teams_chat` com um resumo do problema (mesma lógica do
  botão "Pedir suporte" do CopHub).
- O login do CopHub pelo Teams (`teams-auth.js`) agora tem o que faltava: `perguntarIdentidadeAoCapi`, `abrirTeams` e
  `AUTH_ENDPOINT`.

- **Suporte / ideia / dúvida (Teams)**: leva para uma aba do Teams **que já esteja aberta**; sem nenhuma, abre o Teams
  **no navegador**; o app desktop só quando você escolhe *Configurações › Suporte / Teams › Abrir o app do Teams*
  (ou se o navegador não conseguir abrir a web). O Chrome não consegue saber se o app desktop está aberto.
  A aba fixada que o Capi vigia só é usada se for a única do Teams.
- **Acesso aos sites**: o aviso agora tem o botão **Liberar acesso aos sites** (um clique + confirmação do Chrome).
  Para a empresa deixar isso pronto na instalação, use a política `ExtensionSettings` (ver abaixo).
- **Alt+Shift+Q** (e o atalho que você configurou) alterna o painel em qualquer site, inclusive Teams; a
  **bolinha** também aparece nos sites do Teams no modo "só sites da polícia".

### Acesso a todos os sites por padrão (TI)

Uma extensão não consegue se dar essa permissão sozinha; só o Chrome/TI. Política (GPO/Intune), trocando o ID:

```json
{ "ExtensionSettings": { "<ID_DO_CAPI>": { "installation_mode": "normal_installed", "runtime_allowed_hosts": ["*://*/*"] } } }
```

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

Instalação: [Chrome Web Store](https://chromewebstore.google.com/detail/capi-delta/bbhanmbjdldaeikkdgnbhfoflhfpamnb).

Publicar versão nova:

1. Aumente `version` no `manifest.json` (a loja recusa número igual ou menor).
2. Compacte o **conteúdo** da pasta em um .zip (o `manifest.json` precisa ficar na raiz; não inclua a pasta `.git`).
3. [Painel do desenvolvedor](https://chrome.google.com/webstore/devconsole) › item Capi › **Pacote** › **Fazer upload de novo pacote**.
4. **Enviar para revisão**. Aprovada, o Chrome distribui sozinho.
