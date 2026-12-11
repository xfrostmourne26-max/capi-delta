// Ícones comemorativos automáticos (sem precisar publicar atualização).
function capiPascoa(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function capiTema(hoje = new Date()) {
  const y = hoje.getFullYear(), md = (hoje.getMonth() + 1) * 100 + hoje.getDate();
  const dias = Math.round((new Date(y, hoje.getMonth(), hoje.getDate()) - capiPascoa(y)) / 864e5);
  if (md >= 1227 || md <= 102) return '🎆';
  if (md >= 1201 && md <= 1226) return 'gorro';
  if (dias >= -50 && dias <= -46) return '🎭'; // carnaval
  if (dias >= -7 && dias <= 0) return '🐰';
  if (md >= 601 && md <= 630) return '🔥';     // festa junina
  if (md >= 905 && md <= 907) return '🇧🇷';
  if (md >= 1001 && md <= 1030) return '🎀';   // outubro rosa
  if (md === 1031) return '🎃';
  if (md >= 1101 && md <= 1130) return '💙';   // novembro azul
  return '';
}

async function capiAtualizarIcone() {
  const tema = capiTema();
  const base = await createImageBitmap(await (await fetch(chrome.runtime.getURL('icons/icon-128.png'))).blob());
  const canvas = new OffscreenCanvas(128, 128);
  const g = canvas.getContext('2d');
  g.drawImage(base, 0, 0, 128, 128);
  if (tema === 'gorro') {
    g.fillStyle = '#d62828';
    g.beginPath(); g.moveTo(28, 42); g.quadraticCurveTo(60, -12, 112, 30); g.lineTo(88, 42); g.fill();
    g.fillStyle = '#fff';
    g.beginPath(); g.roundRect(22, 36, 74, 16, 8); g.fill();
    g.beginPath(); g.arc(111, 33, 12, 0, 7); g.fill();
  } else if (tema) {
    g.font = '58px sans-serif';
    g.fillText(tema, 66, 58);
  }
  await chrome.action.setIcon({ imageData: g.getImageData(0, 0, 128, 128) });
  const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
  await chrome.storage.local.set({ capi_icon: `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}` });
}
