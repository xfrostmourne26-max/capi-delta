# 🦫 Capi (antes: capi-delta / copomplus-to-sade)

Extensão MV3 (Chrome/Edge) — a capivara assistente que integra CopomPlus, SADE, Microsoft Teams
e os demais sistemas do COPOM, 100% gratuita para rodar e manter.

Repositório: https://github.com/xfrostmourne26-max/capi-delta

## O que o Capi faz

1. **Avisa sobre mensagens "Importante" no Teams** — monitora o canal padrão (Geral) e qualquer
   contato/grupo/chat/link que você marcar como Importante na aba "Importantes"; notifica e mostra
   um contador no ícone da extensão.
2. **Redireciona para os sistemas certos** — um clique abre CopomPlus, SADE, Wiki COPOM, ADP, Pausas
   etc. sem o usuário precisar guardar/lembrar nenhuma URL.
3. **Suporte em duas camadas, as duas grátis**:
   - Palavra-chave → resposta pronta (instantâneo, sem gastar IA) — ver `CAPI_CONFIG.FAQ` em `core.js`.
   - Sem palavra-chave reconhecida → pergunta à IA (Google Gemini, camada gratuita).
4. **Vínculo CopomPlus → SADE** — o mesmo recurso original de copiar/colar e vincular campos entre
   as duas páginas (código intacto em `content.js`, mesmas chaves de storage).
5. **Atalhos de teclado reatribuíveis** — aba "Atalhos" no painel: clique na tecla atual, pressione
   a nova combinação, ou clique em "Padrão" para restaurar. Também aparecem pelo menu
   `chrome://extensions` → "Opções" (usa o mesmo painel).
6. **Personalidade capivara** — sério quando precisa, engraçado quando pode 🦫.
7. **Aviso de atualização, sem precisar pedir** — verificação automática a cada 6h em segundo plano
   (além da checagem manual). Instalado pela loja (Edge Add-ons/Chrome Web Store) = atualiza sozinho.
   Instalado via GitHub (modo desenvolvedor) = não dá para a extensão se auto-atualizar sozinha (o
   Chrome não permite isso fora da loja por segurança), mas o Capi avisa e leva direto para a
   release mais nova.

### O que foi removido de propósito
- **Conversar com uma pessoa do Teams através do chat do bot.** Antes existia uma ação que abria o
  Teams com uma mensagem pré-escrita para um contato específico. Isso foi removido: o Capi agora só
  **redireciona** para o Teams (`open_site "teams"`); a conversa em si acontece lá, na aba certa.
- **Feed de notícias RSS genérico.** Não fazia parte do pedido, vinha desligado por padrão
  (`NEWS_FEEDS: []`) e só adicionava complexidade. O alarme que ele usava foi reaproveitado para a
  verificação periódica de atualização (item 7 acima) — nenhuma permissão nova foi necessária.
- **Arquivos redundantes.** `config.js` + `shortcuts.js` + `gemini-client.js` viraram um único
  `core.js` (mesma função, menos arquivos para manter).

## Estrutura (15 arquivos)

```
manifest.json            nome "Capi", versão, permissões, lista de scripts
core.js                  config (SITES, FAQ, Teams), atalhos, cliente de IA — tudo compartilhado
background.js            ações do assistente (allowlist), atualização, avisos do Teams
content.js               vínculo SADE <-> CopomPlus (original, intacto) + chat flutuante de apoio
sidepanel.html / .js      painel: Chat, Importantes, Atalhos, IA (também serve como "Opções")
teams-news.js             observa o Teams Web e reporta mensagens novas ao background
server/api/capi-chat.js   função Vercel que chama o Gemini (chave fica só no servidor, nunca no navegador)
site/install-button.js    botão "Instalar/Atualizar o Capi" para o site do CopomPlus
icons/ (5 arquivos)        ícones + mascote em SVG
README.md
```

## Sites configurados (`core.js` → `CAPI_CONFIG.SITES`)

| Chave | Status |
|---|---|
| `copomplus` | ✅ `https://copomplus.vercel.app/` |
| `copom_wiki` | ✅ `https://copom-wiki.vercel.app/` |
| `teams` | ✅ canal padrão configurado |
| `pausas` | ✅ `https://analyst-relief-app.lovable.app` |
| `adp` | ⚠️ configurado com o link que você mandou, mas é um `SAMLRequest` (login.microsoftonline.com) — isso costuma ser **um token de login com validade curta**, não um link fixo. Se parar de abrir corretamente, troque pela URL que aparece na barra de endereço **depois** de logar no portal do ADP (essa sim costuma ser estável), e não por um novo link de login gerado na hora. |
| `sade` | ❌ pendente — você disse que manda depois. Edite `CAPI_CONFIG.SITES.sade.url` em `core.js`. |
| `pedir_ferias` | ❌ pendente — URL vazia de propósito. O Capi já reconhece a palavra "férias" no chat e no FAQ; só falta a URL. |
| `pedir_suporte` | ❌ pendente — mesma ideia, reconhece "suporte"/"chamado". |

Quando as 3 URLs pendentes chegarem, é só colar em `core.js` — nada mais precisa mudar.

## Instalação/atualização grátis e fácil

| Caminho | Custo | Usuário faz | Atualiza sozinha |
|---|---|---|---|
| **Edge Add-ons** (recomendado) | grátis | 1 clique em "Obter" | sim |
| Chrome Web Store (não listada) | taxa única US$5 | 1 clique | sim |
| Política da TI (`ExtensionInstallForcelist`) | grátis | nada | sim |
| GitHub / modo desenvolvedor (atual) | grátis | manual (o Capi avisa e leva até a release) | não |

1. Publique no **Edge Add-ons** (partner.microsoft.com/dashboard/microsoftedge, cadastro gratuito).
   Visibilidade "Hidden" = só quem tem o link acessa.
2. Anote o **ID** da extensão (fica fixo) e confirme em `site/install-button.js`.
3. O botão do site do CopomPlus: sem extensão → abre a loja; com extensão → chama `UPDATE_NOW`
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

## IA gratuita (Gemini)

1. Gere uma chave grátis em aistudio.google.com (confira sempre os limites/termos atuais da conta
   gratuita — eles mudam de tempos em tempos).
2. **Opção time inteiro**: copie `server/api/capi-chat.js` para `/api/capi-chat.js` do projeto do
   CopomPlus no Vercel e defina a variável de ambiente `GEMINI_API_KEY` lá (nunca no navegador).
   Todo mundo usa sem precisar colar chave nenhuma.
3. **Opção individual**: cada pessoa cola a própria chave na aba "IA" do painel — fica só no
   `chrome.storage.local` dela.
4. Modelo padrão: `gemini-3.5-flash-lite` (o mais generoso na camada gratuita). `gemini-3.8-flash`
   também está disponível para quem quiser respostas um pouco mais "espertas" sem custo, dentro dos
   limites gratuitos da conta.

## Autenticação — resposta à sua pergunta

Você perguntou se deveria existir um sistema de login próprio ou se dava pra aproveitar a conta do
Teams. Reparei que o link do ADP que você mandou e o canal padrão do Teams apontam para o **mesmo
tenant do Azure AD/Microsoft Entra ID** (`7808e005-1489-4374-954b-d3b08f193920`). Isso é um forte
sinal de que o órgão já usa Microsoft 365 como identidade central.

Minha recomendação: **não** criar um sistema de login novo dentro da extensão, e sim fazer o
CopomPlus (e o SADE, se a plataforma dele permitir) aceitarem "Entrar com a Microsoft" usando esse
mesmo tenant (Entra ID / OIDC ou SAML), no lugar da autenticação própria que o CopomPlus tem hoje.
Na prática:
- Uma identidade só para Teams + CopomPlus + (idealmente) SADE — sem senha duplicada, sem usuário
  esquecendo qual login usar em qual sistema.
- Como o navegador já está autenticado no Microsoft 365 pelo Teams, o login no CopomPlus tende a
  ficar silencioso (SSO) na maioria dos casos.
- Isso é uma mudança no **backend do CopomPlus** (ex.: NextAuth.js com provedor Azure AD, já que o
  projeto roda em Next.js/Vercel), não dentro desta extensão — a extensão em si não guarda nem pede
  senha de ninguém, então não precisa de nenhuma mudança para isso funcionar.
- A extensão continua funcionando de qualquer forma: ela não autentica nada, só abre sites e lê/
  escreve campos de página — quem autentica é o próprio navegador/sessão de cada site.

## Segurança (importante)
- A IA só *sugere* ações; o `background.js` só executa as da allowlist, e ações que saem da página
  atual (abrir site, colar no SADE) pedem confirmação no painel antes de rodar.
- Não envie dados de ocorrências/pessoas para a IA sem autorização do órgão.
- Antes de publicar na loja oficial, troque `<all_urls>` pelos domínios reais (já deixamos os
  principais listados em `host_permissions` do `manifest.json`, mas o curinga `<all_urls>` ainda
  está ali até a URL do SADE ser definitiva — remova-o depois).
