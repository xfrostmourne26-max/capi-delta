// Ícones comemorativos automáticos (sem precisar publicar atualização).
const CAPI_ICONE_PADRAO = 'capi-icon-default';

function capiPascoa(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function capiTema(hoje = new Date()) {
  const y = hoje.getFullYear();
  const md = (hoje.getMonth() + 1) * 100 + hoje.getDate();
  const dias = Math.round((new Date(y, hoje.getMonth(), hoje.getDate()) - capiPascoa(y)) / 864e5);

  // Datas com ícones dedicados
  if (md >= 1227 || md <= 102) return { icone: 'capi-virada', emoji: '' };      // Ano Novo (27/12 a 02/01)
  if (md >= 1201 && md <= 1226) return { icone: 'capi-natal', emoji: '' };      // Natal (01/12 a 26/12)
  if (dias >= -50 && dias <= -46) return { icone: 'capi-carnaval', emoji: '' }; // Carnaval (sáb. a quarta de cinzas)
  if (dias >= -7 && dias <= 0) return { icone: 'capi-pascoa', emoji: '' };      // Páscoa (semana santa até domingo)
  if (md >= 601 && md <= 630) return { icone: 'capi-junina', emoji: '' };       // Festa Junina (junho inteiro)
  if (md === 1031) return { icone: 'capi-halloween', emoji: '' };               // Halloween (31/10)

  // Datas extras sem ícone próprio (usa capi-icon-default + emoji)
  if (md >= 905 && md <= 907) return { icone: CAPI_ICONE_PADRAO, emoji: '🇧🇷' }; // Independência
  if (md >= 1001 && md <= 1030) return { icone: CAPI_ICONE_PADRAO, emoji: '🎀' }; // Outubro Rosa
  if (md >= 1101 && md <= 1130) return { icone: CAPI_ICONE_PADRAO, emoji: '💙' }; // Novembro Azul

  return { icone: CAPI_ICONE_PADRAO, emoji: '' };
}

function capiIconeArquivo(nome, tamanho) {
  if (tamanho === 'svg') return `icons/${nome}.svg`;
  return `icons/${nome}-${tamanho}.png`;
}

function capiIconePaths(nome) {
  return {
    16: capiIconeArquivo(nome, 16),
    32: capiIconeArquivo(nome, 32),
    48: capiIconeArquivo(nome, 48),
    128: capiIconeArquivo(nome, 128)
  };
}

function capiIconeAtual(tamanho = 128, hoje = new Date()) {
  const { icone } = capiTema(hoje);
  return capiIconeArquivo(icone, tamanho);
}

async function capiAtualizarIcone(hoje = new Date()) {
  const { icone, emoji } = capiTema(hoje);

  if (!emoji) {
    await chrome.action.setIcon({ path: capiIconePaths(icone) });
    await chrome.storage.local.set({
      capi_icon: capiIconeArquivo(icone, 'svg'),
      capi_icon_png: capiIconeArquivo(icone, 128)
    });
    return { icone, emoji };
  }

  // Fallback com emoji apenas para datas sem arte dedicada
  const baseUrl = chrome.runtime.getURL(capiIconeArquivo(icone, 128));
  const base = await createImageBitmap(await (await fetch(baseUrl)).blob());
  const canvas = new OffscreenCanvas(128, 128);
  const g = canvas.getContext('2d');
  g.drawImage(base, 0, 0, 128, 128);
  g.font = '58px sans-serif';
  g.fillText(emoji, 66, 58);

  await chrome.action.setIcon({ imageData: g.getImageData(0, 0, 128, 128) });

  const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  const dataUrl = `data:image/png;base64,${btoa(bin)}`;

  await chrome.storage.local.set({
    capi_icon: dataUrl,
    capi_icon_png: capiIconeArquivo(icone, 128)
  });
  return { icone, emoji };
}