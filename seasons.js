// Ícones comemorativos automáticos (sem precisar publicar atualização).
const CAPI_ICONE_PADRAO = 'capi-icon-default';

function capiPascoa(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}

// Regra: o ícone festivo vale só na véspera, no(s) dia(s) do feriado e no dia seguinte.
function capiTema(hoje = new Date()) {
  const y = hoje.getFullYear();
  const dia = Date.UTC(y, hoje.getMonth(), hoje.getDate()) / 864e5;
  const data = (ano, mes, d) => Date.UTC(ano, mes - 1, d) / 864e5;
  const pascoa = capiPascoa(y);
  const p = data(y, pascoa.getMonth() + 1, pascoa.getDate());
  const perto = (inicio, fim = inicio) => dia >= inicio - 1 && dia <= fim + 1;
  const tema = (icone, emoji = '') => ({ icone, emoji });

  if (perto(data(y, 1, 1)) || perto(data(y + 1, 1, 1))) return tema('capi-virada');
  if (perto(data(y, 12, 25))) return tema('capi-natal');
  if (perto(p - 50, p - 47)) return tema('capi-carnaval'); // sábado a terça de Carnaval
  if (perto(p)) return tema('capi-pascoa');
  if (perto(data(y, 6, 24))) return tema('capi-junina'); // São João
  if (perto(data(y, 10, 31))) return tema('capi-halloween');
  if (perto(data(y, 9, 7))) return tema(CAPI_ICONE_PADRAO, '🇧🇷');

  // Campanhas do mês inteiro (não são feriados).
  if (hoje.getMonth() === 9) return tema(CAPI_ICONE_PADRAO, '🎀');
  if (hoje.getMonth() === 10) return tema(CAPI_ICONE_PADRAO, '💙');
  return tema(CAPI_ICONE_PADRAO);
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

async function capiAtualizarIcone(hoje = new Date(), zoom = 1) {
  const { icone, emoji } = capiTema(hoje);
  const { bmp } = await carregarBitmapComFallback(icone, emoji ? 128 : 32);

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