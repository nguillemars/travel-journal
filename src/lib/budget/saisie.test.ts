// Tests : lecture d'une saisie reçue en JSON (spec §3 « Saisir », §9 point 7) et « Rattacher à… » de la carte d'une ligne.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { voyageDuParcours } from './rattachement.ts';
import { dateValide, lendemain, lireRattachement, lireSaisie, paysARanger } from './saisie.ts';

const CLE = '0b7f6c1e-2a3d-4e5f-8a9b-0c1d2e3f4a5b';
const valide = { cle_envoi: CLE, montant: '18,50', devise: 'JPY', categorie: 'vie', date: '2026-11-13', pays: 'JP', note: '' };
const AUJOURDHUI = '2026-11-13';

test('dates : jour réel seulement, et lendemain', () => {
  assert.equal(dateValide('2026-11-13'), true);
  assert.equal(dateValide('2026-02-31'), false);
  assert.equal(dateValide('13/11/2026'), false);
  assert.equal(lendemain('2026-12-31'), '2027-01-01');
});

test('une saisie valide est lue telle quelle (note vide = pas de note)', () => {
  assert.deepEqual(lireSaisie(valide, AUJOURDHUI), {
    ok: true,
    saisie: { cleEnvoi: CLE, montantOrigine: 1850, devise: 'JPY', categorie: 'vie', dateAchat: '2026-11-13', pays: 'JP', note: null },
  });
});

test('anciennes catégories refusées (B74), Shopping acceptée (B76)', () => {
  for (const ancienne of ['liquide', 'restaurants', 'aerien']) assert.equal(lireSaisie({ ...valide, categorie: ancienne }, AUJOURDHUI).ok, false, ancienne);
  assert.equal(lireSaisie({ ...valide, categorie: 'shopping' }, AUJOURDHUI).ok, true);
});

test('refus : montant nul ou négatif, catégorie, devise, clé, pays inconnus', () => {
  const erreurs = (c: object) => { const lu = lireSaisie({ ...valide, ...c }, AUJOURDHUI); return lu.ok ? {} : lu.erreurs; };
  assert.ok(erreurs({ montant: '0' }).montant);
  assert.ok(erreurs({ montant: '-3' }).montant);
  assert.ok(erreurs({ montant: '99999999999999' }).montant);
  assert.ok(erreurs({ categorie: 'cadeaux' }).categorie);
  assert.ok(erreurs({ devise: 'XYZ' }).devise);
  assert.ok(erreurs({ devise: 'jpy' }).devise);
  assert.ok(erreurs({ cle_envoi: 'abc' }).cle);
  assert.ok(erreurs({ pays: 'Japon' }).pays);
  assert.ok(erreurs({ pays: 'jp' }).pays);
  assert.equal(lireSaisie({ ...valide, pays: 'voyage' }, AUJOURDHUI).ok, true);
  assert.equal(lireSaisie(null, AUJOURDHUI).ok, false);
  assert.equal(lireSaisie('texte', AUJOURDHUI).ok, false);
});

test('date au plus tard demain (marge des fuseaux), sans borne basse', () => {
  assert.equal(lireSaisie({ ...valide, date: '2026-11-14' }, AUJOURDHUI).ok, true);
  assert.equal(lireSaisie({ ...valide, date: '2026-11-15' }, AUJOURDHUI).ok, false);
  assert.equal(lireSaisie({ ...valide, date: '2026-09-01' }, AUJOURDHUI).ok, true); // assurance payée avant le départ
});

test('note : 200 caractères au plus, caractères de contrôle remplacés', () => {
  assert.equal(lireSaisie({ ...valide, note: 'x'.repeat(201) }, AUJOURDHUI).ok, false);
  const lu = lireSaisie({ ...valide, note: '  Repas\navec  ' }, AUJOURDHUI);
  assert.equal(lu.ok && lu.saisie.note, 'Repas avec');
  assert.equal(lireSaisie({ ...valide, note: 42 }, AUJOURDHUI).ok, false);
});

test('pays à ranger : rien si c’est celui que le calcul déduit, sinon le choix', () => {
  assert.equal(paysARanger('JP', { type: 'pays', cle: 'JP', par: 'date' }), null);
  assert.equal(paysARanger('voyage', { type: 'voyage', par: 'categorie' }), null);
  assert.equal(paysARanger('KR', { type: 'pays', cle: 'JP', par: 'devise' }), 'KR');
  assert.equal(paysARanger('TW', { type: 'a-classer', raison: 'bascule', pays: ['JP', 'TW'] }), 'TW');
  assert.equal(paysARanger(null, { type: 'a-classer', raison: 'sans-etape' }), null);
});

test('« Rattacher à… » : pays du carnet (même sans code), budget du voyage, code hors carnet ; date au plus tard demain', () => {
  const voyage = voyageDuParcours([{ pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-03', dateFinAffichee: null }, { pays: 'Laos', codePays: null, dateDebut: '2026-12-01', dateFinAffichee: null }]);
  assert.deepEqual(lireRattachement('JP', '', voyage, AUJOURDHUI), { ok: true, paysManuel: 'JP', dateManuelle: null });
  assert.deepEqual(lireRattachement('Laos', '2026-11-01', voyage, AUJOURDHUI), { ok: true, paysManuel: 'Laos', dateManuelle: '2026-11-01' });
  assert.deepEqual(lireRattachement('voyage', '', voyage, AUJOURDHUI), { ok: true, paysManuel: 'voyage', dateManuelle: null });
  assert.deepEqual(lireRattachement('VN', '', voyage, AUJOURDHUI), { ok: true, paysManuel: 'VN', dateManuelle: null });
  assert.deepEqual(lireRattachement('', '', voyage, AUJOURDHUI), { ok: true, paysManuel: null, dateManuelle: null }); // retour au calcul
  assert.equal(lireRattachement('Atlantide', '', voyage, AUJOURDHUI).ok, false);
  assert.equal(lireRattachement('jp', '', voyage, AUJOURDHUI).ok, false);
  assert.equal(lireRattachement('', '2026-11-15', voyage, AUJOURDHUI).ok, false);
  assert.equal(lireRattachement('', '2026-02-30', voyage, AUJOURDHUI).ok, false);
});
