// Fabrique l'image du globe « en points » (public/geo/globe-points.webp), une fois pour toutes (M5, 20/11).
// Le navigateur du visiteur n'a plus rien à calculer : il enroule cette image sur la sphère.
// (Avant : des milliers d'hexagones recalculés à chaque visite, environ 2 s de blocage sur téléphone.)
//
// À relancer seulement si on change le style ou la carte des pays (scripts/geo/pays.geojson) :
//   OUTILS=<dossier où puppeteer-core est installé> node scripts/generer-globe-points.mjs
// puppeteer-core n'est volontairement PAS une dépendance du projet : il pilote Chrome pour dessiner l'image.
import fs from 'node:fs';
import { createRequire } from 'node:module';

const outils = createRequire(process.env.OUTILS ? `${process.env.OUTILS}/` : import.meta.url);
const { default: puppeteer } = await import(outils.resolve('puppeteer-core'));

const geo = JSON.parse(fs.readFileSync('scripts/geo/pays.geojson', 'utf8'));
const navigateur = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
const page = await navigateur.newPage();
await page.setContent('<html><body></body></html>');
const image = await page.evaluate((geo) => {
  // Dessin en 4096 × 2048 (projection équirectangulaire : longitude → x, latitude → y), réduit ensuite à 2048 × 1024
  const L = 4096, H = 2048;
  const x = (lng) => ((lng + 180) / 360) * L, y = (lat) => ((90 - lat) / 180) * H;
  const polygones = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
  const toile = () => { const c = document.createElement('canvas'); c.width = L; c.height = H; return [c, c.getContext('2d')]; };

  // 1. Masque des terres : les pays remplis en noir
  const [, masque] = toile();
  for (const f of geo.features) {
    masque.beginPath();
    for (const poly of polygones(f)) for (const anneau of poly) anneau.forEach(([lo, la], i) => (i ? masque.lineTo(x(lo), y(la)) : masque.moveTo(x(lo), y(la))));
    masque.fill('evenodd');
  }
  const terre = masque.getImageData(0, 0, L, H).data;
  const surTerre = (lng, lat) => { const px = Math.floor(x(lng)), py = Math.floor(y(lat)); return px >= 0 && py >= 0 && px < L && py < H && terre[(py * L + px) * 4 + 3] > 0; };

  // 2. Un point tous les 0,9° sur les terres, espacés régulièrement SUR LA SPHÈRE (plus serrés en longitude près des pôles)
  const [c, g] = toile();
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, L, H);
  g.fillStyle = '#64748b';
  const PAS = 0.9, RAYON = 3.2;
  for (let lat = -85; lat <= 85; lat += PAS) {
    const etirement = 1 / Math.max(0.15, Math.cos((lat * Math.PI) / 180)); // la projection étire les régions polaires
    for (let lng = -180; lng < 180; lng += PAS * etirement) {
      if (!surTerre(lng, lat)) continue;
      g.beginPath();
      g.ellipse(x(lng), y(lat), RAYON * etirement, RAYON, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  // 3. Réduction à 2048 px : assez pour le globe à l'écran (le globe n'est plus zoomable depuis Q84)
  const r = document.createElement('canvas');
  r.width = 2048;
  r.height = 1024;
  const gr = r.getContext('2d');
  gr.imageSmoothingQuality = 'high';
  gr.drawImage(c, 0, 0, 2048, 1024);
  return r.toDataURL('image/webp', 0.8);
}, geo);
fs.writeFileSync('public/geo/globe-points.webp', Buffer.from(image.split(',')[1], 'base64'));
console.log(`public/geo/globe-points.webp : ${Math.round(fs.statSync('public/geo/globe-points.webp').size / 1024)} Ko`);
await navigateur.close();
