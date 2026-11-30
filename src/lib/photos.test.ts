// Tests des règles sur les photos : fichiers à effacer, tailles, noms de fichiers, formats, vérifications d'envoi.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleEnvoiValide, issueDeLEnvoi, clesASupprimer, clesDesPhotos, clesPhoto, dimensionsReduites, extensionDuType, nombrePhotos, typeDeLExtension, verifierEnvoiPhoto } from './photos.ts';

test("on efface les fichiers de l'étape que plus personne n'utilise", () => {
  assert.deepEqual(clesASupprimer(['etapes/osaka/1.webp', 'etapes/osaka/2.webp'], []), ['etapes/osaka/1.webp', 'etapes/osaka/2.webp']);
});

test('un fichier encore utilisé par une autre étape est gardé', () => {
  assert.deepEqual(clesASupprimer(['test/1.jpg', 'test/2.jpg'], ['test/2.jpg', 'test/5.jpg']), ['test/1.jpg']);
});

test('une étape sans photos : rien à effacer, et pas de doublon', () => {
  assert.deepEqual(clesASupprimer([], ['test/1.jpg']), []);
  assert.deepEqual(clesASupprimer(['a.jpg', 'a.jpg'], []), ['a.jpg']);
});

test('nombre de photos écrit en français', () => {
  assert.equal(nombrePhotos(0), 'aucune photo');
  assert.equal(nombrePhotos(1), '1 photo');
  assert.equal(nombrePhotos(6), '6 photos');
});

test('dimensions réduites : le plus grand côté ramené au maximum, proportions gardées', () => {
  assert.deepEqual(dimensionsReduites(4032, 3024, 2560), { largeur: 2560, hauteur: 1920 }); // paysage iPhone
  assert.deepEqual(dimensionsReduites(3024, 4032, 2560), { largeur: 1920, hauteur: 2560 }); // portrait
  assert.deepEqual(dimensionsReduites(1200, 800, 2560), { largeur: 1200, hauteur: 800 }); // déjà petite : inchangée
  assert.deepEqual(dimensionsReduites(4032, 3024, 800), { largeur: 800, hauteur: 600 }); // miniature
});

test('noms de fichiers : rangés par étape, grande et miniature côte à côte', () => {
  assert.deepEqual(clesPhoto('kyoto', 'a1b2', 'webp'), { grande: 'etapes/kyoto/a1b2.webp', miniature: 'etapes/kyoto/a1b2-mini.webp' });
  assert.deepEqual(clesPhoto('osaka', 'c3', 'jpg'), { grande: 'etapes/osaka/c3.jpg', miniature: 'etapes/osaka/c3-mini.jpg' });
});

test('envoi de photo : formats, poids et dimensions vérifiés par le serveur', () => {
  const ok = { typeGrande: 'image/webp', poidsGrande: 900_000, typeMiniature: 'image/webp', poidsMiniature: 90_000, largeur: 2560, hauteur: 1920 };
  assert.deepEqual(verifierEnvoiPhoto(ok), { ok: true, extension: 'webp' });
  assert.deepEqual(verifierEnvoiPhoto({ ...ok, typeGrande: 'image/jpeg', typeMiniature: 'image/jpeg' }), { ok: true, extension: 'jpg' });
  assert.equal(verifierEnvoiPhoto({ ...ok, typeGrande: 'image/gif' }).ok, false); // format non prévu
  assert.equal(verifierEnvoiPhoto({ ...ok, typeMiniature: 'image/jpeg' }).ok, false); // formats différents
  assert.equal(verifierEnvoiPhoto({ ...ok, poidsGrande: 15_000_000 }).ok, false); // trop lourde (pas compressée ?)
  assert.equal(verifierEnvoiPhoto({ ...ok, poidsMiniature: 0 }).ok, false); // fichier vide
  assert.equal(verifierEnvoiPhoto({ ...ok, largeur: 5000 }).ok, false); // plus grande que 2 560 px
  assert.equal(verifierEnvoiPhoto({ ...ok, hauteur: Number.NaN }).ok, false);
});

test('formats : une seule correspondance type ↔ extension', () => {
  assert.equal(extensionDuType('image/webp'), 'webp');
  assert.equal(extensionDuType('image/jpeg'), 'jpg');
  assert.equal(extensionDuType('image/png'), null);
  assert.equal(typeDeLExtension('jpg'), 'image/jpeg');
});

test('fichiers d’une liste de photos : grandes et miniatures, sans les miniatures absentes', () => {
  assert.deepEqual(
    clesDesPhotos([{ cleR2: 'a.webp', cleMiniature: 'a-mini.webp' }, { cleR2: 'test/1.jpg', cleMiniature: null }]),
    ['a.webp', 'a-mini.webp', 'test/1.jpg'],
  );
});

// ---------- File d'envoi qui survit (Q75) : que faire après une tentative ----------
test('envoi réussi : la photo est arrivée (on la retire du téléphone)', () => {
  assert.equal(issueDeLEnvoi({ ok: true }), 'envoyee');
});

test('session expirée : tout s’arrête, les photos attendent la reconnexion', () => {
  assert.equal(issueDeLEnvoi({ ok: false, sessionExpiree: true }), 'attendre-connexion');
});

test('réseau coupé, trop lent ou réponse illisible : on réessaiera plus tard (rien n’est perdu)', () => {
  assert.equal(issueDeLEnvoi({ ok: false, reseau: true }), 'attendre-reseau');
});

test('photo refusée par le serveur (format, poids, étape supprimée) : mise de côté, les autres continuent', () => {
  assert.equal(issueDeLEnvoi({ ok: false }), 'mettre-de-cote');
});

test('erreur du SERVEUR qui se répète (panne, réponse illisible) : mise de côté après 5 essais (les suivantes passent)', () => {
  assert.equal(issueDeLEnvoi({ ok: false, serveur: true }, { essais: 4 }), 'attendre-reseau');
  assert.equal(issueDeLEnvoi({ ok: false, serveur: true }, { essais: 5 }), 'mettre-de-cote');
});

test('coupure, délai dépassé, envoi interrompu (Wi-Fi capricieux) : on attend toujours, sans jamais mettre de côté', () => {
  assert.equal(issueDeLEnvoi({ ok: false, reseau: true }, { essais: 50 }), 'attendre-reseau');
});

test('clé d’envoi : un identifiant aléatoire standard (UUID), rien d’autre', () => {
  assert.equal(cleEnvoiValide('3f0c2b9e-8f4a-4d2b-9c1e-7a5b6c4d3e2f'), true);
  assert.equal(cleEnvoiValide(''), false);
  assert.equal(cleEnvoiValide('pas-une-cle'), false);
  assert.equal(cleEnvoiValide('3F0C2B9E-8F4A-4D2B-9C1E-7A5B6C4D3E2F; drop'), false);
});
