// Menu radial estilo The Sims: balões em volta da Capi que colidem entre si e com as bordas da janela.
(() => {
  // caixas: [{w,h}] | a: retângulo da Capi {x,y,w,h} -> preenche x,y de cada caixa
  function arrumar(caixas, a, vw, vh) {
    const cx = a.x + a.w / 2, cy = a.y + a.h / 2, m = 6;
    const R = 66 + caixas.length * 9;
    caixas.forEach((c, i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / caixas.length;
      c.x = cx + Math.cos(ang) * (R + 25) - c.w / 2;
      c.y = cy + Math.sin(ang) * R - c.h / 2;
    });
    const livre = [a];
    const bate = (p, q) => p.x < q.x + q.w + m && q.x < p.x + p.w + m && p.y < q.y + q.h + m && q.y < p.y + p.h + m;
    // Cada balão fica no ponto livre, dentro da janela, mais perto do seu lugar no anel.
    for (const c of caixas) {
      const alvo = { x: c.x, y: c.y };
      let melhor = null, dist = Infinity;
      for (let y = m; y <= vh - c.h - m; y += 6) {
        for (let x = m; x <= vw - c.w - m; x += 6) {
          const d = (x - alvo.x) ** 2 + (y - alvo.y) ** 2;
          if (d < dist && !livre.some((o) => bate({ x, y, w: c.w, h: c.h }, o))) { melhor = { x, y }; dist = d; }
        }
      }
      Object.assign(c, melhor || { x: m, y: m });
      livre.push(c);
    }
    return caixas;
  }

  globalThis.capiRadial = (root, ancora) => {
    const estilo = document.createElement('style');
    estilo.textContent = `
      .rad{all:initial;position:fixed;z-index:2147483647;box-sizing:border-box;cursor:pointer;white-space:nowrap;padding:8px 13px;background:#fff;color:#0f172a;border:2px solid #3d5a80;border-radius:999px;box-shadow:0 5px 16px #0004;font:600 13px system-ui,sans-serif;transition:left .28s cubic-bezier(.2,1.4,.4,1),top .28s cubic-bezier(.2,1.4,.4,1),scale .15s}
      .rad:hover,.rad:focus-visible{background:#e8eef7;scale:1.08}
      .rform{position:fixed;z-index:2147483647;display:grid;gap:6px;width:230px;padding:10px;background:#fff;color:#0f172a;border:2px solid #3d5a80;border-radius:14px;box-shadow:0 8px 24px #0005;font:13px system-ui,sans-serif}
      .rform input,.rform select{font:inherit;min-width:0;padding:6px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a}
      .rform button{font:600 13px system-ui;padding:7px;border:0;border-radius:8px;background:#3d5a80;color:#fff;cursor:pointer}
      @media (prefers-reduced-motion:reduce){.rad{transition:none}}`;
    root.append(estilo);
    let els = [], pilha = [];
    const caixaAncora = () => { const r = ancora.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
    const limpar = () => { els.forEach((e) => e.remove()); els = []; };
    const fechar = () => { limpar(); pilha = []; };

    function posicionar() {
      const botoes = els.filter((e) => e.className === 'rad');
      const caixas = botoes.map((b) => ({ w: b.offsetWidth, h: b.offsetHeight }));
      arrumar(caixas, caixaAncora(), innerWidth, innerHeight);
      botoes.forEach((b, i) => { b.style.left = `${caixas[i].x}px`; b.style.top = `${caixas[i].y}px`; });
    }

    function mostrar(itens) {
      limpar();
      const lista = pilha.length > 1 ? [...itens, { r: '↩ Voltar', fn: () => { pilha.pop(); mostrar(pilha.at(-1)); }, manter: true }] : itens;
      const a = caixaAncora();
      for (const it of lista) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'rad'; b.textContent = it.r;
        Object.assign(b.style, { left: `${a.x}px`, top: `${a.y}px` }); // nasce na Capi e voa até o lugar
        b.onclick = () => {
          if (it.sub) { pilha.push(it.sub); mostrar(it.sub); return; }
          if (!it.manter) fechar();
          it.fn();
        };
        root.append(b); els.push(b);
      }
      void ancora.offsetWidth;
      posicionar();
    }

    // campos: [{n, placeholder, type, value, opcoes}]
    function formulario(titulo, campos, enviar) {
      fechar();
      const f = document.createElement('form');
      f.className = 'rform';
      f.append(Object.assign(document.createElement('b'), { textContent: titulo }));
      for (const c of campos) {
        const el = document.createElement(c.opcoes ? 'select' : 'input');
        if (c.opcoes) for (const [v, t] of c.opcoes) el.add(new Option(t, v));
        else Object.assign(el, { type: c.type || 'text', placeholder: c.placeholder || '', required: !c.opcional, value: c.value || '' });
        if (c.type === 'number') el.min = 1;
        el.name = c.n; f.append(el);
      }
      f.append(Object.assign(document.createElement('button'), { textContent: 'OK' }));
      f.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') fechar(); };
      f.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); fechar(); enviar(v); };
      root.append(f); els.push(f);
      const a = caixaAncora();
      f.style.left = `${Math.max(6, Math.min(a.x, innerWidth - f.offsetWidth - 6))}px`;
      f.style.top = `${Math.max(6, a.y > f.offsetHeight + 12 ? a.y - f.offsetHeight - 8 : Math.min(a.y + a.h + 8, innerHeight - f.offsetHeight - 6))}px`;
      f.querySelector('input,select')?.focus();
    }

    addEventListener('resize', () => els.length && posicionar());
    return {
      abrir(itens) { pilha = [itens]; mostrar(itens); },
      formulario,
      fechar,
      set hidden(v) { if (v) fechar(); }
    };
  };
  globalThis.capiRadial.arrumar = arrumar;
})();
