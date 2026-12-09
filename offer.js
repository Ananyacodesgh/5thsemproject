// Pure, deterministic offer math. No inference is re-run when toggling findings.
export function computeOffer(askingPrice, findings, activeIds) {
  const deduction = findings.filter((f) => activeIds.has(f.id)).reduce((n, f) => n + (f.suggestedDeductionPct || 0), 0);
  const totalPct = Math.min(50, 7 + deduction);
  const fairCeiling = round(askingPrice * (1 - totalPct / 100));
  const openingOffer = round(fairCeiling * 0.9);
  return { totalPct, openingOffer, fairCeiling };
}
const round = (n) => Math.round(n);
export const fmt = (cur, n) => `${cur}${Number(n).toLocaleString('en-IN')}`;

export async function resizeImage(file, maxW = 1024) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxW / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.85));
}

// Sample presets draw their own photos on a canvas so they submit with no assets.
function samplePhoto(label, bg, wear) {
  const c = document.createElement('canvas'); c.width = 800; c.height = 600;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 800, 600);
  g.fillStyle = '#222'; g.fillRect(200, 150, 400, 300);
  g.fillStyle = '#555'; g.fillRect(215, 165, 370, 270);
  if (wear) { g.strokeStyle = '#bbb'; g.lineWidth = 3; g.beginPath(); g.moveTo(260, 200); g.lineTo(340, 330); g.stroke(); }
  g.fillStyle = '#fff'; g.font = '28px sans-serif'; g.fillText(label, 230, 520);
  return new Promise((res) => c.toBlob((b) => res(new File([b], label + '.png', { type: 'image/png' }))));
}
export const PRESETS = [
  { name: 'Used laptop', title: 'Dell Inspiron 15 laptop, 8GB RAM', askingPrice: '32000', currency: '₹',
    description: 'Works perfectly, like new. Charger not included. Minor scratches only.', photos: [['Laptop front', '#d8d2c4', true], ['Laptop keyboard', '#c9c3b5', false]] },
  { name: 'Gaming console', title: 'PlayStation 5 disc edition with controller', askingPrice: '$380', currency: '$',
    description: 'Selling PS5, slight yellowing from sunlight. One controller, HDMI cable included.', photos: [['Console side', '#b9c4d1', true]] },
].map((p) => ({ ...p, askingPrice: p.askingPrice.replace(/\D/g, '') }));
export const buildPresetFiles = (p) => Promise.all(p.photos.map(([l, bg, w]) => samplePhoto(l, bg, w)));
