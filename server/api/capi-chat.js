// Vercel Serverless Function (/api/capi-chat.js).
const ALLOWED_ACTIONS = [
  'open_site',
  'notify',
  'paste_to_sade',
  'open_bind_panel',
  'check_update'
];

const SYSTEM = `Você é o Capi, uma capivara assistente simpática e objetiva que ajuda operadores do COPOM.
Responda SEMPRE em JSON: {"reply": string curta em pt-BR, "actions": [{"name": string, "args": object}]}.
Ações disponíveis:
- open_site {site}: site é uma chave de "sites" (ex.: "sade", "copomplus", "teams", "copom_wiki", "adp", "pausas", "pedir_ferias", "pedir_suporte").
- paste_to_sade {}: abre o painel rápido para colar o texto do CopomPlus no SADE.
- open_bind_panel {}: abre o painel de vincular campos e atalhos.
- check_update {}: verifica/instala atualização da extensão.
- notify {title, message}.
Se não precisar de ação, retorne "actions": []. Nunca invente sites ou links. Para conversar com uma pessoa específica no Teams, apenas sugira abrir o Teams (open_site "teams") — o próprio usuário continua a conversa por lá. Nunca peça nem repita senhas ou dados pessoais de ocorrências.`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  try {
    const { messages = [], sites = {}, hasCopomplusText = false } = req.body || {};
    const contents = messages.slice(-12).map((m) => ({
      role: m.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(m.text || '').slice(0, 1500) }]
    }));
    if (!contents.length) return res.status(400).json({ error: 'empty' });

    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: `${SYSTEM}\nsites: ${JSON.stringify(sites)}\nhasCopomplusText: ${hasCopomplusText}`
              }
            ]
          },
          contents,
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );
    if (!r.ok) return res.status(502).json({ error: 'llm', status: r.status });

    const data = await r.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    let out;
    try {
      out = JSON.parse(raw);
    } catch (_) {
      out = { reply: raw, actions: [] };
    }

    out.actions = (Array.isArray(out.actions) ? out.actions : [])
      .filter((a) => ALLOWED_ACTIONS.includes(a?.name))
      .slice(0, 3);
    out.reply = String(out.reply || '').slice(0, 1200);
    return res.status(200).json(out);
  } catch (_) {
    return res.status(500).json({ error: 'server' });
  }
}
