// Tests de la logique du parcours, avec l'outil de test intégré à Node (aucune dépendance).
// Lancement : npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Etape, Photo } from '../db/schema';
import { carteDuPays, construireParcours, dateDuJour, distanceKm, friseDuParcours, libelleSejours, lieuDe, periode, situerDansParcours } from './parcours.ts';

let prochainId = 1;
function etape(champs: Partial<Etape>): Etape {
  return {
    id: prochainId++,
    slug: 's',
    titre: 't',
    ville: 'v',
    pays: 'p',
    codePays: null,
    dateDebut: '2026-10-22',
    dateFin: null,
    recit: null,
    latitude: 0,
    longitude: 0,
    fuseau: 'Asia/Tokyo',
    transport: null,
    estDepart: false,
    retourDe: null,
    creeLe: '',
    modifieLe: '',
    ...champs,
  };
}

const paris = etape({ ville: 'Paris', pays: 'France', codePays: 'FR', dateDebut: '2026-10-21', latitude: 48.8566, longitude: 2.3522, fuseau: 'Europe/Paris', estDepart: true });
const seoul = etape({ ville: 'Séoul', pays: 'Corée du Sud', codePays: 'KR', dateDebut: '2026-10-22', latitude: 37.5665, longitude: 126.978, transport: 'avion' });
const busan = etape({ ville: 'Busan', pays: 'Corée du Sud', codePays: 'KR', dateDebut: '2026-10-30', latitude: 35.1796, longitude: 129.0756, transport: 'train' });
const tokyo = etape({ ville: 'Tokyo', pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-15', latitude: 35.6762, longitude: 139.6503, transport: 'avion' });

test('distance Paris → Séoul : environ 8 960 km', () => {
  const d = distanceKm(paris, seoul);
  assert.ok(d > 8900 && d < 9000, `obtenu ${d}`);
});

test('la dernière étape est la plus récente par date, même saisie en premier', () => {
  // Tokyo saisi avant Busan (étape oubliée ajoutée après coup) : le point lumineux reste sur Tokyo.
  const p = construireParcours([tokyo, paris, busan, seoul], []);
  assert.equal(p.derniere?.ville, 'Tokyo');
  assert.deepEqual(p.etapes.map((e) => e.ville), ['Séoul', 'Busan', 'Tokyo']);
});

test('le premier trajet part de Paris, les suivants de l’étape précédente', () => {
  const p = construireParcours([paris, seoul, busan], []);
  assert.equal(p.etapes[0].trajet?.depuis.ville, 'Paris');
  assert.equal(p.etapes[0].trajet?.transport, 'avion');
  assert.equal(p.etapes[1].trajet?.depuis.ville, 'Séoul');
});

test('la France ne compte pas dans les pays, les km comptent depuis Paris', () => {
  const p = construireParcours([paris, seoul, busan, tokyo], []);
  assert.equal(p.stats.pays, 2);
  assert.equal(p.stats.etapes, 3);
  assert.equal(p.stats.km, distanceKm(paris, seoul) + distanceKm(seoul, busan) + distanceKm(busan, tokyo));
});

test('date de fin déduite de l’étape suivante ; la dernière reste ouverte', () => {
  const p = construireParcours([paris, seoul, busan], []);
  assert.equal(periode(p.etapes[0]), '22 oct. → 30 oct.');
  assert.equal(periode(p.etapes[1]), 'depuis le 30 oct.');
});

test('étape d’une seule journée : une seule date affichée', () => {
  assert.equal(periode({ dateDebut: '2026-11-15', dateFinAffichee: '2026-11-15' }), '15 nov.');
});

test('jour du voyage compté depuis le départ, dans le fuseau de la dernière étape', () => {
  // 20 novembre 01 h à Tokyo = encore le 19 novembre à Paris : c'est bien le jour de Tokyo qui compte.
  const maintenant = new Date('2026-11-19T16:00:00Z');
  assert.equal(dateDuJour('Asia/Tokyo', maintenant), '2026-11-20');
  const p = construireParcours([paris, seoul, tokyo], [], maintenant);
  assert.equal(p.stats.jours, 31); // du 21 oct. (jour 1) au 20 nov.
});

test('photos rangées par étape et par position', () => {
  const photo = (etapeId: number, position: number) => ({ id: position, etapeId, cleR2: `${etapeId}-${position}`, largeur: 1, hauteur: 1, position, creeLe: '' }) as Photo;
  const p = construireParcours([paris, seoul], [photo(seoul.id, 2), photo(paris.id, 0), photo(seoul.id, 1)]);
  assert.deepEqual(p.etapes[0].photos.map((ph) => ph.cleR2), [`${seoul.id}-1`, `${seoul.id}-2`]);
});

test('carnet vide : rien ne plante', () => {
  const p = construireParcours([], []);
  assert.equal(p.derniere, null);
  assert.deepEqual(p.stats, { jours: 0, etapes: 0, pays: 0, km: 0 });
});

test('carte du pays : les étapes du même pays, et seulement les trajets internes au pays', () => {
  const kyoto = etape({ ville: 'Kyoto', pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-20', latitude: 35.01, longitude: 135.77, transport: 'train' });
  const p = construireParcours([paris, seoul, busan, tokyo, kyoto], []);
  const carte = carteDuPays(p.etapes, p.etapes.find((e) => e.ville === 'Kyoto')!);
  assert.deepEqual(carte.points.map((pt) => [pt.ville, pt.actuelle]), [['Tokyo', false], ['Kyoto', true]]);
  // Busan → Tokyo (avion, depuis la Corée) n'est pas sur la carte du Japon ; Tokyo → Kyoto (train) oui
  assert.deepEqual(carte.liaisons.map((l) => l.transport), ['train']);
});

test('carte du pays : le trajet depuis Paris (départ) n’apparaît jamais', () => {
  const p = construireParcours([paris, seoul, busan], []);
  const carte = carteDuPays(p.etapes, p.etapes[0]);
  assert.deepEqual(carte.points.map((pt) => pt.ville), ['Séoul', 'Busan']);
  assert.deepEqual(carte.liaisons.map((l) => l.transport), ['train']); // Séoul → Busan seulement
});

test('situer une date dans le parcours : étape d’avant et d’après', () => {
  const points = [
    { id: 1, ville: 'Paris', date: '2026-11-07', latitude: 0, longitude: 0 },
    { id: 2, ville: 'Séoul', date: '2026-11-08', latitude: 0, longitude: 0 },
    { id: 3, ville: 'Osaka', date: '2026-11-13', latitude: 0, longitude: 0 },
    { id: 5, ville: 'Kanazawa', date: '2026-11-15', latitude: 0, longitude: 0 },
  ];
  // Nouvelle étape oubliée le 14 : entre Osaka et Kanazawa
  let s = situerDansParcours(points, '2026-11-14', null);
  assert.deepEqual([s.avant?.ville, s.apres?.ville], ['Osaka', 'Kanazawa']);
  // Nouvelle étape le 15 (même jour qu'Kanazawa) : saisie après, donc après Kanazawa (Q61)
  s = situerDansParcours(points, '2026-11-15', null);
  assert.deepEqual([s.avant?.ville, s.apres?.ville], ['Kanazawa', undefined]);
  // Modifier Osaka en la déplaçant au 9 : elle ne se compare pas à elle-même
  s = situerDansParcours(points, '2026-11-09', 3);
  assert.deepEqual([s.avant?.ville, s.apres?.ville], ['Séoul', 'Kanazawa']);
});

// ---------- Retours à un lieu déjà visité (Q73) ----------
// Scénario type : Nagano (15/11) → Kanazawa (15/11) → Hokkaidō (20/11, escapade) → retour à Kanazawa (21/11)
const depart22 = etape({ ville: 'Paris', pays: 'France', codePays: 'FR', dateDebut: '2026-11-07', latitude: 48.8566, longitude: 2.3522, estDepart: true });
const nagano = etape({ slug: 'nagano', ville: 'Nagano', pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-15', latitude: 36.6485, longitude: 138.1948, transport: 'train' });
const kanazawa = etape({ slug: 'kanazawa', ville: 'Kanazawa', pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-15', latitude: 36.5613, longitude: 136.6562, transport: 'train', recit: 'La formation.' });
const hokkaido = etape({ slug: 'hokkaido', ville: 'Hokkaidō', pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-20', latitude: 43.0642, longitude: 141.3469, transport: 'voiture' });
const retourKanazawa = etape({ slug: 'kanazawa-2', ville: 'Kanazawa', pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-21', latitude: 36.5613, longitude: 136.6562, transport: 'voiture', retourDe: kanazawa.id });
const photoKanazawa: Photo = { id: 1, etapeId: kanazawa.id, cleR2: 'u.jpg', cleMiniature: null, largeur: 10, hauteur: 10, position: 0, creeLe: '', cleEnvoi: null };
const avecRetour = construireParcours([depart22, nagano, kanazawa, hokkaido, retourKanazawa], [photoKanazawa], new Date('2026-11-22T03:00:00Z'));

test('retour : le parcours reste chronologique, et le trajet du retour part de Hokkaidō', () => {
  assert.deepEqual(avecRetour.etapes.map((e) => e.slug), ['nagano', 'kanazawa', 'hokkaido', 'kanazawa-2']);
  assert.equal(avecRetour.derniere?.id, retourKanazawa.id);
  assert.equal(avecRetour.etapes[3].trajet?.depuis.ville, 'Hokkaidō');
});

test('retour : un lieu revisité compte une seule fois (3 étapes, pas 4) ; les km comptent tous les trajets', () => {
  assert.equal(avecRetour.stats.etapes, 3);
  const kmTotal = avecRetour.etapes.reduce((t, e) => t + (e.trajet?.km ?? 0), 0);
  assert.equal(avecRetour.stats.km, kmTotal);
});

test('lieuDe : un retour renvoie à son étape d’origine', () => {
  assert.equal(lieuDe(retourKanazawa), kanazawa.id);
  assert.equal(lieuDe(hokkaido), hokkaido.id);
});

test('frise : Kanazawa une seule fois, en haut, avec ses 2 séjours, le nom, le récit et les photos de l’origine', () => {
  const frise = friseDuParcours(avecRetour);
  const lieux = frise.filter((x) => x.type === 'lieu');
  assert.deepEqual(lieux.map((x) => x.type === 'lieu' && x.etape.slug), ['kanazawa', 'hokkaido', 'nagano']);
  const haut = frise[0];
  assert.ok(haut.type === 'lieu');
  assert.equal(haut.actuelle, true);
  assert.equal(haut.etape.slug, 'kanazawa'); // la page et l'adresse de l'origine
  assert.equal(haut.etape.recit, 'La formation.');
  assert.equal(haut.etape.photos.length, 1);
  assert.equal(haut.etape.trajet?.depuis.ville, 'Hokkaidō'); // le trajet qui mène au séjour actuel
  assert.deepEqual(haut.sejours, [
    { dateDebut: '2026-11-15', dateFinAffichee: '2026-11-20' },
    { dateDebut: '2026-11-21', dateFinAffichee: null },
  ]);
});

test('frise : le premier séjour reste à sa place en petit (« Kanazawa · 1er séjour »), avec son trajet d’arrivée', () => {
  const frise = friseDuParcours(avecRetour);
  const types = frise.map((x) => (x.type === 'lieu' ? x.etape.ville : `${x.ville} (séjour ${x.numero})`));
  assert.deepEqual(types, ['Kanazawa', 'Hokkaidō', 'Kanazawa (séjour 1)', 'Nagano']);
  const precedent = frise[2];
  assert.ok(precedent.type === 'sejour-precedent');
  assert.equal(precedent.slug, 'kanazawa'); // lien vers la page du lieu
  assert.deepEqual(precedent.sejour, { dateDebut: '2026-11-15', dateFinAffichee: '2026-11-20' });
  assert.equal(precedent.trajet?.depuis.ville, 'Nagano');
});

test('frise sans retour : une entrée par étape, de la plus récente à la plus ancienne', () => {
  const p = construireParcours([paris, seoul, busan, tokyo], []);
  assert.deepEqual(friseDuParcours(p).map((x) => x.type === 'lieu' && x.etape.ville), ['Tokyo', 'Busan', 'Séoul']);
});

test('libellé des séjours : un seul → comme avant ; plusieurs → « … · puis depuis le … »', () => {
  assert.equal(libelleSejours([{ dateDebut: '2026-11-13', dateFinAffichee: '2026-11-15' }]), '13 nov. → 15 nov.');
  assert.equal(
    libelleSejours([{ dateDebut: '2026-11-15', dateFinAffichee: '2026-11-20' }, { dateDebut: '2026-11-21', dateFinAffichee: null }]),
    '15 nov. → 20 nov. · puis depuis le 21 nov.',
  );
  assert.equal(
    libelleSejours([{ dateDebut: '2026-11-15', dateFinAffichee: '2026-11-20' }, { dateDebut: '2026-11-21', dateFinAffichee: '2026-11-25' }]),
    '15 nov. → 20 nov. · puis 21 nov. → 25 nov.',
  );
});

test('carte du pays : Kanazawa une seule fois (pas de point en double), marqué comme le lieu de la page', () => {
  const lieu = friseDuParcours(avecRetour)[0];
  assert.ok(lieu.type === 'lieu');
  const carte = carteDuPays(avecRetour.etapes, lieu.etape);
  assert.deepEqual(carte.points.map((p) => p.ville), ['Nagano', 'Kanazawa', 'Hokkaidō']);
  assert.equal(carte.points.find((p) => p.ville === 'Kanazawa')?.actuelle, true);
  assert.equal(carte.points.find((p) => p.ville === 'Kanazawa')?.slug, 'kanazawa');
  assert.equal(carte.liaisons.length, 3); // Nagano → Kanazawa → Hokkaidō → Kanazawa
});
