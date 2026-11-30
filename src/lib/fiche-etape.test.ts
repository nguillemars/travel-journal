// Tests de la fiche « étape » : adresse (slug), vérification du formulaire, bornes des dates.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Etape } from '../db/schema';
import { ajouterJours, creerSlug, lireDateDepart, lireFicheEtape, lireRetour, valeursDepuisEtape } from './fiche-etape.ts';

test('slug : minuscules, sans accents ni signes', () => {
  assert.equal(creerSlug('Kyōto', []), 'kyoto');
  assert.equal(creerSlug('Hội An', []), 'hoi-an');
  assert.equal(creerSlug("Saint-Jean-d'Angély", []), 'saint-jean-d-angely');
  assert.equal(creerSlug('  Séoul  ', []), 'seoul');
});

test('slug : un doublon reçoit -2, -3…', () => {
  assert.equal(creerSlug('Kyoto', ['kyoto']), 'kyoto-2');
  assert.equal(creerSlug('Kyoto', ['kyoto', 'kyoto-2']), 'kyoto-3');
});

test('slug : une ville sans lettres latines garde une adresse valide', () => {
  assert.equal(creerSlug('東京', []), 'etape');
  assert.equal(creerSlug('東京', ['etape']), 'etape-2');
});

test('ajouterJours : passe les fins de mois et d’année', () => {
  assert.equal(ajouterJours('2026-11-30', 1), '2026-12-01');
  assert.equal(ajouterJours('2026-12-31', 1), '2027-01-01');
});

// Bornes des dates (Q60) : pas avant le départ, pas après demain
const BORNES = { min: '2026-11-07', max: '2026-11-20' };

// Un formulaire bien rempli (ville choisie dans les suggestions)
function formulaire(champs: Record<string, string> = {}) {
  const f = new FormData();
  const base: Record<string, string> = {
    ville: 'Kyōto', pays: 'Japon', code_pays: 'jp', latitude: '35.02', longitude: '135.75', fuseau: 'Asia/Tokyo',
    date: '2026-11-19', transport: 'train', recit: '  Les érables rougissent.  ',
  };
  for (const [cle, valeur] of Object.entries({ ...base, ...champs })) f.set(cle, valeur);
  return f;
}

test('fiche complète : données propres prêtes à enregistrer', () => {
  const r = lireFicheEtape(formulaire(), BORNES);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.donnees, {
    ville: 'Kyōto', pays: 'Japon', codePays: 'JP', latitude: 35.02, longitude: 135.75, fuseau: 'Asia/Tokyo',
    dateDebut: '2026-11-19', transport: 'train', recit: 'Les érables rougissent.',
  });
});

test('récit vide → aucun récit (pas une chaîne vide)', () => {
  const r = lireFicheEtape(formulaire({ recit: '   ' }), BORNES);
  assert.equal(r.ok && r.donnees.recit, null);
});

test('récit : un retour à la ligne compte pour 1 caractère, comme dans le compteur', () => {
  // Les navigateurs envoient les retours à la ligne en « \r\n » (2 caractères) ; le compteur en voit 1.
  const pile2000 = `${'a'.repeat(1989)}\r\n${'b'.repeat(10)}`; // 1989 + 1 + 10 = 2000 caractères visibles
  const r = lireFicheEtape(formulaire({ recit: pile2000 }), BORNES);
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.donnees.recit, `${'a'.repeat(1989)}\n${'b'.repeat(10)}`); // stocké avec un seul « \n »
  assert.equal(lireFicheEtape(formulaire({ recit: `${pile2000}c` }), BORNES).ok, false); // 2001 : refusé
});

test('ville tapée mais pas choisie dans les suggestions → erreur claire', () => {
  const r = lireFicheEtape(formulaire({ latitude: '', longitude: '', fuseau: '' }), BORNES);
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.match(r.erreurs.ville!, /suggestions/);
});

test('ville ou pays trop longs → refusés', () => {
  assert.equal(lireFicheEtape(formulaire({ ville: 'x'.repeat(101) }), BORNES).ok, false);
  assert.equal(lireFicheEtape(formulaire({ pays: 'x'.repeat(101) }), BORNES).ok, false);
});

test('date, transport et récit invalides → une erreur par champ', () => {
  const r = lireFicheEtape(formulaire({ date: '2026-02-30', transport: 'fusée', recit: 'x'.repeat(2001) }), BORNES);
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.ok(r.erreurs.date && r.erreurs.transport && r.erreurs.recit);
  assert.equal(r.erreurs.ville, undefined);
});

test('date avant le départ ou dans le futur → refusée (Q60)', () => {
  const avant = lireFicheEtape(formulaire({ date: '2026-11-01' }), BORNES);
  assert.equal(avant.ok, false);
  assert.match(!avant.ok ? avant.erreurs.date! : '', /départ/);
  const futur = lireFicheEtape(formulaire({ date: '2062-11-20' }), BORNES);
  assert.equal(futur.ok, false);
  assert.match(!futur.ok ? futur.erreurs.date! : '', /futur/);
  assert.equal(lireFicheEtape(formulaire({ date: '2026-11-07' }), BORNES).ok, true); // le jour même du départ : permis
  assert.equal(lireFicheEtape(formulaire({ date: '2026-11-20' }), BORNES).ok, true); // demain (marge des fuseaux) : permis
});

test('coordonnées hors limites → refusées', () => {
  assert.equal(lireFicheEtape(formulaire({ latitude: '123', longitude: 'abc' }), BORNES).ok, false);
});

test('départ : date valide et au plus tard le jour de la première étape (Q60)', () => {
  const f = (date: string) => { const d = new FormData(); d.set('date', date); return d; };
  assert.deepEqual(lireDateDepart(f('2026-11-06'), { max: '2026-11-08' }), { ok: true, dateDebut: '2026-11-06' });
  assert.equal(lireDateDepart(f('demain'), { max: '2026-11-08' }).ok, false);
  const apres = lireDateDepart(f('2026-11-09'), { max: '2026-11-08' });
  assert.equal(apres.ok, false);
  assert.match(!apres.ok ? apres.erreur : '', /première étape/);
});

test('valeursDepuisEtape : une étape enregistrée → valeurs du formulaire', () => {
  const etape = { ville: 'Osaka', pays: 'Japon', codePays: 'JP', latitude: 34.69, longitude: 135.5, fuseau: 'Asia/Tokyo', dateDebut: '2026-11-13', transport: 'avion', recit: null } as Etape;
  assert.deepEqual(valeursDepuisEtape(etape), {
    ville: 'Osaka', pays: 'Japon', code_pays: 'JP', latitude: '34.69', longitude: '135.5', fuseau: 'Asia/Tokyo', date: '2026-11-13', transport: 'avion', recit: '',
  });
});

// ---------- Retour à un lieu déjà visité (Q73) ----------
const formulaireRetour = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};
// Les lieux où l'on peut revenir : leur numéro et la date d'arrivée de leur PREMIER séjour
const lieux = [{ id: 5, dateDebut: '2026-11-15' }, { id: 4, dateDebut: '2026-11-15' }];
const bornesRetour = { min: '2026-11-07', max: '2026-11-23' };
// Le parcours à plat (lieu de chaque séjour, dans l'ordre) : Nagano (4) le 15, Kanazawa (5) le 15, Hokkaidō (6) le 20
const sejoursRetour = [{ lieu: 4, date: '2026-11-15' }, { lieu: 5, date: '2026-11-15' }, { lieu: 6, date: '2026-11-20' }];

test('retour valide : lieu, date, transport', () => {
  const r = lireRetour(sejoursRetour, formulaireRetour({ retour_de: '5', date: '2026-11-21', transport: 'voiture' }), lieux, bornesRetour);
  assert.deepEqual(r, { ok: true, donnees: { retourDe: 5, dateDebut: '2026-11-21', transport: 'voiture' } });
});

test('retour : lieu inconnu, absent ou bricolé → refus', () => {
  for (const retour_de of ['99', '', 'abc', '5.5']) {
    const r = lireRetour(sejoursRetour, formulaireRetour({ retour_de, date: '2026-11-21', transport: 'voiture' }), lieux, bornesRetour);
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.erreurs.ville! : '', /lieu/);
  }
});

test('retour : la date doit être APRÈS la première arrivée dans ce lieu, et pas dans le futur', () => {
  const memeJour = lireRetour(sejoursRetour, formulaireRetour({ retour_de: '5', date: '2026-11-15', transport: 'train' }), lieux, bornesRetour);
  assert.equal(memeJour.ok, false);
  assert.match(!memeJour.ok ? memeJour.erreurs.date! : '', /après/);
  const futur = lireRetour(sejoursRetour, formulaireRetour({ retour_de: '5', date: '2026-12-25', transport: 'train' }), lieux, bornesRetour);
  assert.match(!futur.ok ? futur.erreurs.date! : '', /futur/);
});

test('retour : transport obligatoire ; valeurs saisies renvoyées pour réafficher la fiche', () => {
  const r = lireRetour(sejoursRetour, formulaireRetour({ retour_de: '5', date: '2026-11-21' }), lieux, bornesRetour);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.erreurs.transport!, /arrivé/);
    assert.equal(r.valeurs.date, '2026-11-21');
    assert.equal(r.valeurs.retour_de, '5');
  }
});

test('retour : il faut être allé AILLEURS juste avant (Kanazawa 15, Hokkaidō 20 : un retour le 17 est refusé)', () => {
  const r = lireRetour(sejoursRetour, formulaireRetour({ retour_de: '5', date: '2026-11-17', transport: 'voiture' }), lieux, bornesRetour);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.erreurs.date! : '', /déjà/);
  const apresHokkaido = lireRetour(sejoursRetour, formulaireRetour({ retour_de: '5', date: '2026-11-20', transport: 'voiture' }), lieux, bornesRetour);
  assert.equal(apresHokkaido.ok, true); // le jour même de Hokkaidō, après lui dans l'ordre de saisie : accepté
});

test('première arrivée d’un lieu : pas le jour de son retour ni après (avantLe)', () => {
  const fiche = (date: string) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ ville: 'Kanazawa', pays: 'Japon', code_pays: 'JP', latitude: '36.56', longitude: '136.65', fuseau: 'Asia/Tokyo', date, transport: 'train' })) f.set(k, v);
    return f;
  };
  const bornes = { min: '2026-11-07', max: '2026-11-23', avantLe: '2026-11-21' };
  assert.equal(lireFicheEtape(fiche('2026-11-20'), bornes).ok, true);
  const r = lireFicheEtape(fiche('2026-11-21'), bornes);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.erreurs.date! : '', /retour/);
});
