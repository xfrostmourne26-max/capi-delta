# 🦫 capi-delta (antes: copomplus-to-sade)

Extensão MV3 (Chrome/Edge) que integra CopomPlus, SADE, Teams e outros sistemas do COPOM, com a capivara assistente.

## Estrutura
- `manifest.json` / `config.js` – nome, versão, sites permitidos (`SITES`), feeds de notícias, URL da API
- `background.js` – ações do assistente (allowlist), atualização, notícias (RSS -> notificação)
- `content.js` – o código original (vínculo SADE <-> CopomPlus), intacto; mesmas chaves de storage, então os vínculos salvos continuam
- `sidepanel.html/js` – chat da capivara (atalho **Alt+Shift+A**)
- `server/api/capi-chat.js` – função grátis no Vercel que chama o Gemini (a chave fica no servidor)
- `site/install-button.js` – botão "Instalar / Atualizar" para o site do CopomPlus

## Instalação/atualização grátis e fácil

| Caminho | Custo | Usuário faz | Atualiza sozinha |
|---|---|---|---|
| **Edge Add-ons** (recomendado) | grátis | 1 clique em "Obter" | sim |
| Chrome Web Store (não listada) | taxa única US$5 | 1 clique | sim |
| Política da TI (`ExtensionInstallForcelist`) | grátis | nada | sim |
| GitHub (atual) | grátis | manual | não |

1. Publique no **Edge Add-ons** (partner.microsoft.com/dashboard/microsoftedge, cadastro gratuito). Visibilidade "Hidden" = só quem tem o link.
2. Anote o **ID** da extensão (fica fixo) e coloque em `site/install-button.js`.
3. O botão do site: sem extensão -> abre a loja; com extensão -> envia `UPDATE_NOW`, o `background.js` chama `chrome.runtime.requestUpdateCheck()` e recarrega.
4. Se a TI do órgão aceitar, a política de instalação forçada dispensa até o clique.

Para nova versão: aumente `version` no manifest, zip, envie à loja. Os navegadores também verificam sozinhos a cada algumas horas.

## Novidades da equipe (canal do Teams)
Funciona sem TI e sem admin: o `teams-news.js` observa o Teams Web e avisa quando entra postagem nova no canal.
1. Em `config.js > TEAMS_NEWS`, cole o **link do canal** em `URL` e, se quiser, o nome do canal em `CHANNEL_HINT`.
2. Com `AUTO_OPEN: true`, ao abrir o navegador a capivara abre uma aba **fixada** do Teams nesse canal. Deixe-a aberta.
3. Postagem nova -> notificação do sistema + contador no ícone + lista no painel da capivara.
4. **Confirme os seletores**: abra o canal, F12, inspecione uma mensagem e veja o `data-tid`. Se diferir de `MESSAGE_SELECTOR`/`AUTHOR_SELECTOR`/`BODY_SELECTOR`, ajuste (o Teams muda o HTML sem aviso).
Limites: só enxerga o canal aberto na aba; a aba precisa estar aberta; o Teams pode mudar o HTML.
Caminho robusto (se a TI colaborar): Power Automate "Quando uma nova mensagem é adicionada a um canal" -> sua API no Vercel -> a extensão consulta. O conector HTTP costuma exigir licença premium; Microsoft Graph exige consentimento do admin.

## IA grátis
1. Chave em aistudio.google.com (camada gratuita; confira limites e termos atuais).
2. Copie `server/api/capi-chat.js` para `/api/capi-chat.js` do projeto do CopomPlus no Vercel; defina `GEMINI_API_KEY`.
3. Ajuste `API_URL` e a URL do SADE em `config.js`.

## Segurança (importante)
- A IA só *sugere* ações; o `background.js` só executa as da allowlist e ações externas pedem confirmação no painel.
- Não envie dados de ocorrências/pessoas para a IA sem autorização do órgão.
- Antes de publicar, troque `<all_urls>` pelos domínios reais (CopomPlus, SADE, Teams): a loja pode rejeitar permissão tão ampla.
- Teams: o envio abre o chat com a mensagem pronta (deep link). Envio automático exige app no Azure AD + consentimento do admin (Microsoft Graph).
