# 🦫 Capi — extensão do COPOM+

Assistente (chat + atalhos) que liga o **SADE**, o **Copycom**, o **SIDA** e o **Microsoft Teams**.

## Novidades da v3.2.0

- **Tema COPOM+**: painel lateral, chat e barra rápida usam a mesma paleta do hub (claro/escuro).
  O tema segue o botão de tema do header do hub (as páginas do hub gravam `capi_theme`); o painel
  lateral também tem o botão 🌓.
- **Renomeado**: "Colar SADE + CopomPlus" → **"Colar SADE + Copycom"** (atalho, barra rápida, painel, textos).
  O vínculo automático agora lê o campo `#saida` (`data-capi="texto-gerado"`) do Copycom e atualiza na hora
  (evento `copycom:change`). A chave salva mudou para `copycom_output_selector_v1`.
- **Cidade não repete no endereço**: em "Colar SADE" e "Colar SADE + Copycom", se o campo de endereço
  (ou bairro/complemento) já traz a cidade do campo CIDADE/MUNICÍPIO — `RUA X, 123, CURITIBA - PR` — ela é
  removida do trecho. Só sai quando é um trecho separado por `, ; / -` ou o último termo depois de um número;
  nomes como `AVENIDA CURITIBA` ficam intactos.
- **Integração com Copycom e SIDA** (ponte `window.postMessage`, sem depender de HTML interno):
  - `search_copycom {query}`: procura categorias **e opções dentro delas**; `open_copycom {categoria}`: abre a categoria.
  - `search_sida {query}`: agora usa a ponte do SIDA (espera login/dados carregarem) em vez de ler a tela.
- **IA sempre pelo background**: o chat da página não chama mais a API direto (evita CORS/CSP dos sites).
- **Menos redundância**: `server/` e `site/` saíram deste repositório — o backend (`api/capi-api.js`) e o
  botão de instalar vivem **só no hub** (veja "Onde fica o `capi-api.js`").

## Onde fica o `capi-api.js`? (resposta curta)

**Só no projeto do hub (Vercel).** A extensão não tem servidor: ela só faz `POST` para
`https://cophub.vercel.app/api/capi-api` (`CAPI_CONFIG.API_URL` em `core.js`, derivada de `CAPI_HUB_URL`).
Manter uma cópia aqui só gerava divergência e não roda em lugar nenhum (uma extensão não hospeda função serverless).
Para o Gemini funcionar sozinho para todos: defina `GEMINI_API_KEY` nas variáveis de ambiente da Vercel do hub e
faça o deploy. Ninguém precisa colar chave. (Quem quiser pode, na aba "IA", usar a própria chave — modo direto.)

## Estrutura

```
manifest.json     nome, versão, permissões, scripts
core.js           config (HUB_URL, SITES, FAQ, Teams), atalhos, cliente de IA
background.js     ações do assistente (allowlist), IA, atualização, avisos do Teams, ponte p/ abas do hub
content.js        SADE <-> Copycom (colar), chat flutuante, ponte com Copycom/SIDA, tema
sidepanel.html/js painel: Chat, Importantes, Atalhos, IA
teams-news.js     observa o Teams Web e avisa mensagens novas
icons/            ícones + mascote
```

## Sites (`core.js` → `CAPI_CONFIG.SITES`)

| Chave | Status |
|---|---|
| `hub`, `copycom`, `sida` | ✅ derivados de `CAPI_HUB_URL` |
| `teams`, `pausas` | ✅ |
| `adp` | ⚠️ é um `SAMLRequest` (login), costuma expirar — troque por um link fixo se parar |
| `sade`, `pedir_ferias`, `pedir_suporte` | ❌ preencha a URL em `core.js` |

Mudou o domínio do hub? Troque `CAPI_HUB_URL` em `core.js` **e** as URLs em `manifest.json`
(`host_permissions` e `externally_connectable`).

## Instalação/atualização grátis e fácil

| Caminho | Custo | Usuário faz | Atualiza sozinha |
|---|---|---|---|
| **Edge Add-ons** (recomendado) | grátis | 1 clique em "Obter" | sim |
| Chrome Web Store (não listada) | taxa única US$5 | 1 clique | sim |
| Política da TI (`ExtensionInstallForcelist`) | grátis | nada | sim |
| GitHub / modo desenvolvedor (atual) | grátis | manual (o Capi avisa e leva até a release) | não |

1. Publique no **Edge Add-ons** (partner.microsoft.com/dashboard/microsoftedge, cadastro gratuito).
   Visibilidade "Hidden" = só quem tem o link acessa.
2. Anote o **ID** da extensão (fica fixo) e confirme em `shared/config.js` do hub.
3. O botão do header do hub (`shared/capi-install.js`): sem extensão → abre a loja; com extensão → chama `UPDATE_NOW`
   (o `background.js` roda `chrome.runtime.requestUpdateCheck()` e recarrega sozinho).
4. Se a TI aceitar, a política de instalação forçada dispensa até o clique.

Para nova versão: aumente `version` no manifest, zip, envie à loja. O navegador também verifica
sozinho a cada algumas horas, e o alarme interno do Capi confere a cada 6h e notifica.


## Mensagens Importantes do Teams

Funciona sem TI e sem admin: o `teams-news.js` observa o Teams Web (aba aberta) e avisa quando
entra mensagem nova no canal padrão ou em qualquer item marcado como Importante.
1. O canal padrão já vem configurado em `core.js → CAPI_CONFIG.TEAMS_NEWS`.
2. Com `AUTO_OPEN: true`, ao abrir o navegador o Capi abre uma aba **fixada** nesse canal — deixe-a
   aberta (é a aba que o Capi "olha").
3. Mensagem nova → notificação do sistema + contador no ícone + lista na aba "Importantes" do painel.
4. **Confirme os seletores de tempo em tempo**: abra o canal, F12, inspecione uma mensagem e veja o
   `data-tid`. Se o Teams mudar o HTML (acontece sem aviso), ajuste `MESSAGE_SELECTOR` /
   `AUTHOR_SELECTOR` / `BODY_SELECTOR` em `core.js`.

Limite: só enxerga o canal que estiver de fato aberto numa aba. Caminho mais robusto, se a TI
colaborar algum dia: Power Automate ("Quando uma mensagem é adicionada a um canal") → sua própria
API no Vercel → a extensão consulta. Isso tira a dependência da aba ficar aberta, mas normalmente
exige consentimento de admin no Azure AD (Microsoft Graph) ou licença premium do conector HTTP.


## Suporte (palavra-chave + IA), 100% grátis

- Edite a lista `CAPI_CONFIG.FAQ` em `core.js` para adicionar/mudar respostas prontas — é só
  `{ keywords: [...], answer: '...' }`. Nenhuma chamada de rede acontece para esses casos.
- Quando nada bate com as palavras-chave, a pergunta vai para o Gemini (grátis, ver abaixo).

## Segurança

- A chave do Gemini fica na Vercel (ou, no modo individual, só no `chrome.storage.local` da pessoa).
- O servidor só devolve ações da allowlist; a extensão só abre sites de `CAPI_CONFIG.SITES`.
- A ponte com as páginas só conversa com a própria janela e só nas páginas do hub (`/copycom`, `/sida`).
- Opcional: defina `CAPI_ALLOWED_ORIGINS=chrome-extension://SEU_ID` na Vercel para o `capi-api` aceitar só a extensão.
