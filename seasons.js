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

  if (md >= 1227 || md <= 102) return { icone: 'capi-virada', emoji: '' };      // Ano Novo
  if (md >= 1201 && md <= 1226) return { icone: 'capi-natal', emoji: '' };      // Natal
  if (dias >= -50 && dias <= -46) return { icone: 'capi-carnaval', emoji: '' }; // Carnaval
  if (dias >= -7 && dias <= 0) return { icone: 'capi-pascoa', emoji: '' };      // Páscoa
  if (md >= 601 && md <= 630) return { icone: 'capi-junina', emoji: '' };       // Festa Junina
  if (md === 1031) return { icone: 'capi-halloween', emoji: '' };               // Halloween

  if (md >= 905 && md <= 907) return { icone: CAPI_ICONE_PADRAO, emoji: '🇧🇷' };
  if (md >= 1001 && md <= 1030) return { icone: CAPI_ICONE_PADRAO, emoji: '🎀' };
  if (md >= 1101 && md <= 1130) return { icone: CAPI_ICONE_PADRAO, emoji: '💙' };

  return { icone: CAPI_ICONE_PADRAO, emoji: '' };
}

function capiIconeArquivo(nome, tamanho) {
  if (tamanho === 'svg') return `icons/${nome}.svg`;
  return `icons/${nome}-${tamanho}.png`;
}

function capiIconeAtual(tamanho = 128, hoje = new Date()) {
  const { icone } = capiTema(hoje);
  return capiIconeArquivo(icone, tamanho);
}

async function carregarBitmapComFallback(icone, tamanhoPreferido = 32) {
  const candidatos = [
    capiIconeArquivo(icone, tamanhoPreferido),
    capiIconeArquivo(icone, 128),
    capiIconeArquivo(icone, 48),
    capiIconeArquivo(icone, 'svg'),
    capiIconeArquivo(CAPI_ICONE_PADRAO, tamanhoPreferido),
    capiIconeArquivo(CAPI_ICONE_PADRAO, 128)
  ];

  for (const caminho of candidatos) {
    try {
      const resp = await fetch(chrome.runtime.getURL(caminho));
      if (!resp.ok) continue;
      const blob = await resp.blob();
      const bmp = await createImageBitmap(blob);
      return { bmp, caminho };
    } catch (_) {}
  }
  throw new Error(`Nenhum ícone encontrado para ${icone}`);
}

async function capiAtualizarIcone(hoje = new Date(), zoom = 1.2) {
  const { icone, emoji } = capiTema(hoje);
  const { bmp } = await carregarBitmapComFallback(icone, 32);

  // Usa 32x32 direto na barra (ou 128x128 quando houver emoji de data extra)
  const size = emoji ? 128 : 32;
  const canvas = new OffscreenCanvas(size, size);
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, size, size);

  // Aplica zoom centralizado para reduzir margens transparentes e preencher mais o ícone
  const drawSize = size * zoom;
  const offset = (size - drawSize) / 2;
  g.drawImage(bmp, offset, offset, drawSize, drawSize);

  if (emoji) {
    g.font = '58px sans-serif';
    g.fillText(emoji, 66, 58);
  }

  const imageData = g.getImageData(0, 0, size, size);
  await chrome.action.setIcon({ imageData: { [size]: imageData } });
  // Obs.: se der erro em alguma versão do Chrome com chave dinâmica, use:
  // await chrome.action.setIcon({ imageData });

  let iconParaUi = capiIconeArquivo(icone, 'svg');
  if (emoji) {
    const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    iconParaUi = `data:image/png;base64,${btoa(bin)}`;
  }

  await chrome.storage.local.set({
    capi_icon: iconParaUi,
    capi_icon_png: capiIconeArquivo(icone, 128)
  });

  return { icone, emoji, iconParaUi };
}