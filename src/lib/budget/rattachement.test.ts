// Tests : dans quel pays compte une ligne (spec §6, B29 à B35). Faux voyage inventé : Corée, Japon, puis Taïwan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleAcceptee, nomDe, paysDArrivee, paysEnCours, rattacher, voyageDuParcours, type LignePourRattachement } from './rattachement.ts';

// Les étapes telles que construireParcours les donne (dateFinAffichee = fin saisie, sinon arrivée suivante)
const voyage = voyageDuParcours([
  { pays: 'Corée du Sud', codePays: 'KR', dateDebut: '2026-10-22', dateFinAffichee: '2026-10-30' }, // Séoul
  { pays: 'Corée du Sud', codePays: 'KR', dateDebut: '2026-10-30', dateFinAffichee: '2026-11-03' }, // Busan
  { pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-03', dateFinAffichee: '2026-11-25' }, // Fukuoka → Tokyo
  { pays: 'Taïwan', codePays: 'TW', dateDebut: '2026-11-25', dateFinAffichee: null }, // en cours
]);

const ligne = (l: Partial<LignePourRattachement>): LignePourRattachement => ({ paysManuel: null, categorie: 'vie', dateManuelle: null, dateAchat: '2026-11-10', devise: null, ...l });

test('le voyage : les pays dans l’ordre, une seule fois, et le pays en cours', () => {
  assert.deepEqual(voyage.pays.map((p) => p.cle), ['KR', 'JP', 'TW']);
  assert.equal(paysEnCours(voyage), 'TW');
  assert.equal(nomDe('JP', voyage), 'Japon');
  assert.equal(nomDe('voyage', voyage), 'Budget du voyage');
  assert.equal(nomDe('VN', voyage), 'Viêt Nam'); // hors carnet : nom tiré du code
});

test('1. le pays choisi à la main passe avant tout', () => {
  assert.deepEqual(rattacher(ligne({ paysManuel: 'JP', devise: 'KRW' }), voyage), { type: 'pays', cle: 'JP', par: 'main' });
  assert.deepEqual(rattacher(ligne({ paysManuel: 'voyage' }), voyage), { type: 'voyage', par: 'main' });
});

test('2. la catégorie Voyage (vols, assurance) compte dans le budget du voyage', () => {
  assert.deepEqual(rattacher(ligne({ categorie: 'voyage', devise: 'JPY' }), voyage), { type: 'voyage', par: 'categorie' });
  assert.deepEqual(rattacher(ligne({ categorie: 'voyage', dateAchat: '2026-09-15' }), voyage), { type: 'voyage', par: 'categorie' });
});

test('3. la date choisie à la main remplace la date d’achat', () => {
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-11-10', dateManuelle: '2026-10-25' }), voyage), { type: 'pays', cle: 'KR', par: 'date' });
});

test('4. la devise d’un seul pays du voyage décide, même après l’avoir quitté', () => {
  assert.deepEqual(rattacher(ligne({ devise: 'KRW', dateAchat: '2026-11-20' }), voyage), { type: 'pays', cle: 'KR', par: 'devise' });
  assert.deepEqual(rattacher(ligne({ devise: 'JPY', dateAchat: '2026-11-25' }), voyage), { type: 'pays', cle: 'JP', par: 'devise' });
});

test('4. une devise d’un pays absent du carnet va dans À classer', () => {
  assert.deepEqual(rattacher(ligne({ devise: 'VND' }), voyage), { type: 'a-classer', raison: 'devise-hors-carnet' });
});

test('4. EUR, USD ou une devise inconnue de la table : la date décide', () => {
  assert.deepEqual(rattacher(ligne({ devise: 'EUR', dateAchat: '2026-10-25' }), voyage), { type: 'pays', cle: 'KR', par: 'date' });
  assert.deepEqual(rattacher(ligne({ devise: 'USD', dateAchat: '2026-11-10' }), voyage), { type: 'pays', cle: 'JP', par: 'date' });
  assert.deepEqual(rattacher(ligne({ devise: 'XAF', dateAchat: '2026-11-10' }), voyage), { type: 'pays', cle: 'JP', par: 'date' });
});

test('5. la date : avant la première étape (même avant le départ), pays de la première', () => {
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-10-21' }), voyage), { type: 'pays', cle: 'KR', par: 'date' });
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-10-01' }), voyage), { type: 'pays', cle: 'KR', par: 'date' }); // saisie d'avant le départ (§9 point 2)
});

test('5. la date : après le début de la dernière étape, pays de la dernière', () => {
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-12-15' }), voyage), { type: 'pays', cle: 'TW', par: 'date' });
});

test('5. changer d’étape dans le même pays n’est pas un jour de bascule', () => {
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-10-30' }), voyage), { type: 'pays', cle: 'KR', par: 'date' });
});

test('5. jour de bascule entre deux pays, sans devise décisive : À classer, avec les deux pays', () => {
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-11-03' }), voyage), { type: 'a-classer', raison: 'bascule', pays: ['KR', 'JP'] });
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-11-25', devise: 'EUR' }), voyage), { type: 'a-classer', raison: 'bascule', pays: ['JP', 'TW'] });
  // … mais la devise tranche
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-11-25', devise: 'TWD' }), voyage), { type: 'pays', cle: 'TW', par: 'devise' });
});

test('5. une date de fin saisie avant l’arrivée suivante : le dernier séjour commencé', () => {
  const avecTrou = voyageDuParcours([
    { pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-03', dateFinAffichee: '2026-11-10' },
    { pays: 'Taïwan', codePays: 'TW', dateDebut: '2026-11-12', dateFinAffichee: null },
  ]);
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-11-11' }), avecTrou), { type: 'pays', cle: 'JP', par: 'date' });
});

test('une étape sans code pays est reconnue par le nom de son pays', () => {
  const sansCode = voyageDuParcours([{ pays: 'Japon', codePays: null, dateDebut: '2026-11-03', dateFinAffichee: null }]);
  assert.deepEqual(rattacher(ligne({ dateAchat: '2026-11-10' }), sansCode), { type: 'pays', cle: 'Japon', par: 'date' });
  // sans code, la devise ne peut pas désigner le pays : elle passe pour celle d'un pays absent du carnet
  assert.deepEqual(rattacher(ligne({ devise: 'JPY' }), sansCode), { type: 'a-classer', raison: 'devise-hors-carnet' });
});

test('carnet vide : À classer', () => {
  assert.deepEqual(rattacher(ligne({}), voyageDuParcours([])), { type: 'a-classer', raison: 'sans-etape' });
  assert.deepEqual(rattacher(ligne({ categorie: 'voyage' }), voyageDuParcours([])), { type: 'voyage', par: 'categorie' });
});

test('rattachement accepté depuis une adresse : pays du carnet, budget du voyage, code pays ; rien d’autre', () => {
  for (const cle of ['KR', 'voyage', 'VN']) assert.equal(cleAcceptee(cle, voyage), true, cle);
  for (const cle of ['Atlantide', 'kr', '', null, 'K', 'KRW']) assert.equal(cleAcceptee(cle, voyage), false, String(cle));
});

test('trajet : le pays d’arrivée proposé est celui du prochain séjour dans un autre pays que celui qu’on quitte', () => {
  assert.deepEqual(paysDArrivee('2026-11-01', voyage), { cle: 'JP', date: '2026-11-03' }); // billet acheté en Corée
  assert.deepEqual(paysDArrivee('2026-11-03', voyage), { cle: 'JP', date: '2026-11-03' }); // acheté le jour du départ
  assert.deepEqual(paysDArrivee('2026-11-20', voyage), { cle: 'TW', date: '2026-11-25' });
  assert.equal(paysDArrivee('2026-12-01', voyage), null); // pas d'étape suivante dans le carnet
});
