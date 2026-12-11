# 🦫 Capi — extensão do COPOM+

Assistente dos operadores: cola dados no **SADE**, conversa com o **Copycom**, **SIDA** e **Teams**, gera textos pelas regras dos supervisores e avisa o que é importante.

## Como usar o ícone

| Ação | O que acontece |
|---|---|
| **1 clique** | abre o painel **Colar no SADE / Colar SADE + Copycom** |
| **2 cliques** | abre o **Capi** (chat no painel lateral; 2 cliques de novo fecha) |
| **Botão direito** no ícone | menu: **Vincular campos**, Colar SADE + Copycom, Colar só SADE, Abrir o Capi, Verificar atualização |
| Dentro do Capi | botão **Vincular campos** (também no chat flutuante) |
| Atalhos | `Alt+Shift+Q` chat · `Alt+Shift+V` vincular · `Alt+Shift+1/2` colar (editáveis na aba *Atalhos*) |

## Instalar grátis (sem loja)

1. Baixe o ZIP do repositório (GitHub → **Code → Download ZIP**) e extraia numa pasta **fixa** (ex.: `C:\Capi`, não em *Downloads*).
2. `chrome://extensions` (ou `edge://extensions`) → ligue **Modo do desenvolvedor** → **Carregar sem compactação** → escolha a pasta.
3. Fixe o ícone na barra. Pronto.

> O ID da extensão é **fixo** (`fneoofninafgenkeogfjlponfhcmnbeg`, vem da `key` do manifest) — igual em todo computador. É esse ID que vale no redirect do login Microsoft e no botão "Capi" do hub.
> Ao instalar esta versão por cima de uma instalação antiga (ID diferente), as configurações antigas não são aproveitadas: reconfigure uma vez.
> O Chrome mostra o aviso "desative extensões no modo desenvolvedor" ao abrir: é normal nesse tipo de instalação.

## Atualização (sem pagar nada)

- O Capi confere o GitHub **ao abrir o navegador e a cada 3 h**. Se houver versão nova: notificação + faixa laranja no painel + botão no menu do ícone.
- Clicou em **Atualizar** → abre a tela `update.html` → **“Atualizar agora”**: baixa os arquivos do GitHub, grava na pasta da extensão e recarrega. Na 1ª vez você escolhe a pasta onde o Capi está instalado (uma única vez; o navegador lembra).
- Alternativa manual: “Baixar .zip” na mesma tela e substituir os arquivos.
- Se o repositório guarda a extensão numa subpasta, preencha `GITHUB_SUBDIR` em `core.js`.
- **Para publicar uma versão:** aumente `version` no `manifest.json` e faça o commit na `main`. Só isso. (Commit no GitHub **não** atualiza lojas do Chrome/Edge — por isso não usamos loja.)
- Opção 100% automática e grátis, **se a TI gerencia os navegadores**: política `ExtensionInstallForcelist` apontando para um `.crx` + `updates.xml` hospedados (ex.: GitHub Pages). Dá para montar depois.

## Configuração (uma vez, em `core.js`)

| Item | Onde | Para quê |
|---|---|---|
| `CAPI_HUB_URL` | topo | `https://cophub.vercel.app` — a IA padrão é `…/api/capi-api` |
| `CAPI_COPYCOM_URL` | topo | site do Copycom **hoje**: `https://copomplus.vercel.app/` (texto no `#resultado`). Ao migrar para o hub, troque por `…/copycom/` (`#saida`) — o Capi reconhece os dois |
| `SITES.sade.url`, `SITES.sana.url` | `SITES` | links do SADE e SANA |
| `GRAPH.CLIENT_ID` | `GRAPH` | login Microsoft do usuário (veja abaixo) |
| `SUPPORT.EMAIL` | `SUPPORT` | quem recebe “Pedir suporte” no Teams |

**Login Microsoft (Entra ID):** registre um app *Aplicativo móvel e de desktop (cliente público)*, redirect URI `https://fneoofninafgenkeogfjlponfhcmnbeg.chromiumapp.org/`, “Permitir fluxos de cliente público” = Sim. Permissões delegadas: `User.Read` (login) e `Chat.Create` + `ChatMessage.Send` (enviar no Teams — o tenant pode exigir aprovação do administrador). Cole o *client ID* em `GRAPH.CLIENT_ID`. Cada usuário clica **Conta → Conectar**.
Sem o login, o Capi ainda cola no SADE/Copycom; “Pedir suporte” cai para abrir o chat do Teams já com a mensagem escrita.

## O que o Capi faz

- **Colar**: SADE e SADE + Copycom (a cidade não se repete no endereço).
- **Abas**: lê só título/sistema das abas de COPHUB, SADE, SANA, Copycom, SIDA e Teams; “Ler aba” (com confirmação) deixa o Capi responder sobre o conteúdo por 10 min.
- **Textos de ocorrência**: o Capi segue as **Regras** cadastradas pelos supervisores (aba *Regras*, Supervisor+).
- **Suporte e mensagens no Teams**: em nome do usuário logado, **sempre com confirmação** mostrando destinatário e texto.
- **Avisos**: canal Geral (padrão), canais/contatos marcados em *Importantes*, qualquer mensagem com **`!IMPORTANT!`** num Teams Web aberto, e **avisos do Dono/Gerente** para todos (aba *Avisos*). Novos alinhamentos do SIDA também viram aviso.
- **Teams**: se já existe aba do Teams (fixa ou não), o Capi **usa ela** e nunca abre outra. Em *Conta* há as opções “abrir aba fixa ao iniciar” e “uso o app do Teams no computador”. Importante: extensões **não conseguem ver** o app de desktop; os avisos do Teams só são lidos de uma aba do Teams Web.
- **Uber Business**: previsto para o futuro (lançar corridas na planilha); ainda não implementado.

## Segurança

- Ações do chat passam por allowlist; as que enviam algo, leem aba ou colam pedem confirmação (clique direto do usuário nos botões não pede).
- Conteúdo de abas é enviado à IA como **dado**; o prompt manda ignorar instruções vindas dele.
- A IA compartilhada exige login Microsoft do tenant; a chave do Gemini fica só na Vercel.
- Avisos para todos: só Dono (`CAPI_OWNER_EMAILS`) ou cargo Gerente; regras: Supervisor+ — validado no servidor.
- `<all_urls>` no manifest é necessário enquanto a URL do SADE não estiver definida; depois dá para restringir.

## Arquivos

`manifest.json` · `core.js` (config, atalhos, IA, FAQ) · `background.js` · `graph.js` (login Microsoft/Teams) · `content.js` · `sidepanel.html/js` · `teams-news.js` · `update.html/js` + `updater.js` (atualizador) · `icons/`
O backend (`api/capi-api.js`, `capi-avisos.js`, `capi-regras.js`) fica **só no hub**.
