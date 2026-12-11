// =====================================================================
// Capi — conta Microsoft (Graph) do PRÓPRIO usuário. Carregado só no service worker (importScripts).
//  • Login básico  : "User.Read"                        (qualquer usuário consegue consentir)
//  • Enviar no Teams: "Chat.Create ChatMessage.Send"    (pode exigir aprovação do admin do tenant)
// Fluxo OAuth2 código + PKCE via chrome.identity.launchWebAuthFlow (cliente público, sem segredo).
// =====================================================================
const CapiGraph = (() => {
  const KEY = 'capi_graph_v1';
  const cfg = () => CAPI_CONFIG.GRAPH;
  const authBase = () => `https://login.microsoftonline.com/${cfg().TENANT_ID}/oauth2/v2.0`;

  const b64url = (buf) =>
    btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rand = (n = 48) => b64url(crypto.getRandomValues(new Uint8Array(n)));
  const sha256 = (s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  const decodeJwt = (t) => {
    try { return JSON.parse(decodeURIComponent(escape(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (_) { return {}; }
  };

  async function load() { return (await chrome.storage.local.get(KEY))[KEY] || null; }
  async function save(v) { await chrome.storage.local.set({ [KEY]: v }); return v; }

  async function tokenRequest(params) {
    const r = await fetch(`${authBase()}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: cfg().CLIENT_ID, ...params })
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error_description?.split('\r')[0] || j.error || `HTTP ${r.status}`);
    return j;
  }

  function pack(j, prev) {
    const idc = j.id_token ? decodeJwt(j.id_token) : {};
    return {
      access_token: j.access_token,
      refresh_token: j.refresh_token || prev?.refresh_token || '',
      expires_at: Date.now() + (j.expires_in || 3600) * 1000,
      scope: j.scope || prev?.scope || '',
      account: {
        email: String(idc.preferred_username || idc.email || prev?.account?.email || '').toLowerCase(),
        name: idc.name || prev?.account?.name || ''
      }
    };
  }

  /** Abre a janela de login Microsoft (precisa de gesto do usuário). */
  async function login(scopes = cfg().LOGIN_SCOPES) {
    if (!cfg().CLIENT_ID) throw new Error('Login Microsoft não configurado: preencha CAPI_CONFIG.GRAPH.CLIENT_ID em core.js (veja o README).');
    const verifier = rand(64);
    const state = rand(16);
    const redirect = chrome.identity.getRedirectURL();
    const url =
      `${authBase()}/authorize?` +
      new URLSearchParams({
        client_id: cfg().CLIENT_ID,
        response_type: 'code',
        redirect_uri: redirect,
        response_mode: 'query',
        scope: `openid profile email offline_access ${scopes}`,
        code_challenge: b64url(await sha256(verifier)),
        code_challenge_method: 'S256',
        state
      });
    const resp = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
    const q = new URL(resp).searchParams;
    if (q.get('error')) throw new Error(q.get('error_description') || q.get('error'));
    if (q.get('state') !== state) throw new Error('Resposta de login inválida (state).');
    const j = await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect, code_verifier: verifier });
    return save(pack(j, null));
  }

  /** Token válido (renova sozinho). null se nunca conectou / precisa logar de novo. */
  async function getAccessToken() {
    const st = await load();
    if (!st) return null;
    if (st.expires_at - 90_000 > Date.now()) return st.access_token;
    if (!st.refresh_token) return null;
    try {
      const j = await tokenRequest({ grant_type: 'refresh_token', refresh_token: st.refresh_token, scope: st.scope });
      return (await save(pack(j, st))).access_token;
    } catch (_) {
      return null;
    }
  }

  async function status() {
    const st = await load();
    return {
      connected: Boolean(st),
      configured: Boolean(cfg().CLIENT_ID),
      account: st?.account || null,
      canSend: Boolean(st && /ChatMessage\.Send/i.test(st.scope || ''))
    };
  }

  async function logout() { await chrome.storage.local.remove(KEY); }

  async function graph(path, init = {}) {
    const token = await getAccessToken();
    if (!token) throw new Error('Conecte sua conta Microsoft no Capi (aba "Conta").');
    const r = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) }
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = body?.error?.code || r.status;
      if (r.status === 403 || /Authorization_RequestDenied|Forbidden/i.test(String(code))) {
        throw new Error('Sem permissão para enviar no Teams: peça ao admin do tenant para aprovar "Chat.Create" e "ChatMessage.Send" no app do Capi.');
      }
      throw new Error(body?.error?.message || `Graph HTTP ${r.status}`);
    }
    return body;
  }

  /** Mensagem 1:1 no Teams, em nome do usuário logado. */
  async function sendTeamsMessage(toEmail, text) {
    const to = String(toEmail || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new Error('E-mail do destinatário inválido.');
    const st = await load();
    if (!st) throw new Error('Conecte sua conta Microsoft no Capi (aba "Conta").');
    if (!/ChatMessage\.Send/i.test(st.scope || '')) await login(`${cfg().LOGIN_SCOPES} ${cfg().SEND_SCOPES}`);
    const me = await graph('/me?$select=id,userPrincipalName');
    const bind = (u) => ({
      '@odata.type': '#microsoft.graph.aadUserConversationMember',
      roles: ['owner'],
      'user@odata.bind': `https://graph.microsoft.com/v1.0/users('${u}')`
    });
    const chat = await graph('/chats', {
      method: 'POST',
      body: JSON.stringify({ chatType: 'oneOnOne', members: [bind(me.userPrincipalName), bind(to)] })
    });
    await graph(`/chats/${chat.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body: { contentType: 'text', content: String(text).slice(0, 4000) } })
    });
    return { ok: true, chatId: chat.id };
  }

  return { login, logout, status, getAccessToken, sendTeamsMessage };
})();
