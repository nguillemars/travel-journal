// Tests : réservations à venir (spec §6 « Réservation à venir », B17, B60). Plateformes réelles, montants inventés.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { voyageDuParcours } from './rattachement.ts';
import { montantEnDevise } from './montants.ts';
import { associer, classementAssocie, decrireAssociations, decrireQuestions, ecartRelatif, lireReponses, lireReservation, saisiePayeeSurPlace, totalEngage, type LigneCandidate, type ReservationAVenir } from './reservations.ts';

const voyage = voyageDuParcours([
  { pays: 'Corée du Sud', codePays: 'KR', dateDebut: '2026-10-22', dateFinAffichee: '2026-11-03' },
  { pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-03', dateFinAffichee: null },
]);
const E = (n: number) => n.toString(16).padStart(64, '0'); // une fausse empreinte

const resa = (r: Partial<ReservationAVenir>): ReservationAVenir => ({
  id: 1, plateforme: 'BOOKING.COM', montantOrigine: 788000, devise: 'THB', montantEurEstime: 21000, categorie: 'hebergement', pays: 'TH', ...r,
});
const ligne = (l: Partial<LigneCandidate>): LigneCandidate => ({ empreinte: E(1), plateforme: 'BOOKING.COM', montantEur: 21300, montantOrigine: null, devise: null, ...l });

test('formulaire : champs vérifiés, Voyage toujours dans le budget du voyage', () => {
  const base = { plateforme: 'BOOKING.COM', montant: '7 880', devise: 'THB', categorie: 'hebergement', pays: 'TH', date: '', note: ' Bangkok fictif ' };
  const lu = lireReservation(base, voyage);
  assert.ok(lu.ok);
  assert.deepEqual(lu.reservation, { plateforme: 'BOOKING.COM', montantOrigine: 788000, devise: 'THB', categorie: 'hebergement', pays: 'TH', datePrelevement: null, note: 'Bangkok fictif' });
  const vol = lireReservation({ ...base, categorie: 'voyage', pays: 'JP' }, voyage);
  assert.ok(vol.ok && vol.reservation.pays === 'voyage');
  const mauvais = lireReservation({ plateforme: 'EBAY', montant: '0', devise: 'XXX', categorie: 'aerien', pays: 'Japon', date: '31/12', note: 'x'.repeat(201) }, voyage);
  assert.ok(!mauvais.ok);
  assert.deepEqual(Object.keys(mauvais.erreurs).sort(), ['categorie', 'date', 'devise', 'montant', 'note', 'pays', 'plateforme']);
});

test('écart : dans la devise de la réservation si le relevé la donne, sinon en euros', () => {
  assert.equal(ecartRelatif(resa({}), ligne({ devise: 'THB', montantOrigine: 788000, montantEur: 99999 })), 0);
  assert.equal(ecartRelatif(resa({}), ligne({ montantEur: 22050 })), 0.05);
  assert.equal(ecartRelatif(resa({ devise: 'EUR', montantOrigine: 10000, montantEurEstime: null }), ligne({ montantEur: 10400 })), 0.04);
  assert.equal(ecartRelatif(resa({ montantEurEstime: null }), ligne({})), null); // taux pas encore connu
});

test('association automatique : un seul candidat à 5 % au plus', () => {
  const { associations, questions } = associer([resa({})], [ligne({ montantEur: 21500 }), ligne({ empreinte: E(2), plateforme: 'AGODA', montantEur: 21000 })]);
  assert.deepEqual(associations, [{ reservation: 1, empreinte: E(1) }]);
  assert.deepEqual(questions, []);
});

test('question : plusieurs candidats proches, ou seulement des lignes plus éloignées', () => {
  const deux = associer([resa({})], [ligne({}), ligne({ empreinte: E(2), montantEur: 20900 })]);
  assert.deepEqual(deux.associations, []);
  assert.deepEqual(deux.questions.map((q) => q.candidates.map((c) => c.empreinte)), [[E(2), E(1)]]); // la plus proche d'abord
  const loin = associer([resa({})], [ligne({ montantEur: 30000 })]);
  assert.deepEqual(loin.associations, []);
  assert.equal(loin.questions[0].candidates[0].empreinte, E(1));
  // aucune ligne de la plateforme, un remboursement, ou une réservation « Autre » : ni association ni question
  assert.deepEqual(associer([resa({})], [ligne({ plateforme: 'AGODA' }), ligne({ empreinte: E(3), montantEur: -21000 })]), { associations: [], questions: [] });
  assert.deepEqual(associer([resa({ plateforme: 'AUTRE' })], [ligne({ plateforme: 'AUTRE' })]), { associations: [], questions: [] });
});

test('une ligne n’est jamais associée à deux réservations', () => {
  const r = associer([resa({ id: 1 }), resa({ id: 2 })], [ligne({})]);
  assert.deepEqual(r.associations, []);
  assert.deepEqual(r.questions.map((q) => q.reservation), [1, 2]);
});

test('les réponses de l’aperçu décident ; « aucune » laisse la ligne libre pour une autre réservation', () => {
  const lignes = [ligne({}), ligne({ empreinte: E(2), montantEur: 20900 })];
  const choisie = associer([resa({ id: 1 })], lignes, new Map([[1, E(1)]]));
  assert.deepEqual(choisie, { associations: [{ reservation: 1, empreinte: E(1) }], questions: [] });
  const aucune = associer([resa({ id: 1 }), resa({ id: 2, montantEurEstime: 20900 })], [ligne({ empreinte: E(2), montantEur: 20900 })], new Map([[1, null]]));
  assert.deepEqual(aucune.associations, [{ reservation: 2, empreinte: E(2) }]);
  // une empreinte qui n'est pas une candidate ne vaut pas réponse : la question revient
  const invalide = associer([resa({ id: 1 })], lignes, new Map([[1, E(9)]]));
  assert.deepEqual([invalide.associations, invalide.questions.map((q) => q.reservation)], [[], [1]]);
});

test('la même ligne choisie pour deux réservations : la seconde n’est pas perdue, sa question revient', () => {
  const r = associer([resa({ id: 1 }), resa({ id: 2 })], [ligne({})], new Map([[1, E(1)], [2, E(1)]]));
  assert.deepEqual(r.associations, [{ reservation: 1, empreinte: E(1) }]);
  assert.deepEqual(r.questions, []); // plus aucune ligne libre pour la 2 : elle reste à venir, sans question à poser
  const avecAutre = associer([resa({ id: 1 }), resa({ id: 2 })], [ligne({}), ligne({ empreinte: E(2), montantEur: 30000 })], new Map([[1, E(1)], [2, E(1)]])); // ligne libre, mais à plus de 5 %
  assert.deepEqual(avecAutre.questions.map((q) => [q.reservation, q.candidates.map((c) => c.empreinte)]), [[2, [E(2)]]]);
});

test('« Payée sur place » : note et pays de la saisie du jour', () => {
  assert.deepEqual(saisiePayeeSurPlace({ plateforme: 'AUTRE', categorie: 'hebergement', pays: 'TH', devise: 'THB', note: 'Pension fictive' }, voyage, '2026-11-20'),
    { note: 'Autre (payée sur place) · Pension fictive', paysManuel: 'TH' });
  assert.deepEqual(saisiePayeeSurPlace({ plateforme: 'BOOKING.COM', categorie: 'hebergement', pays: 'JP', devise: 'JPY', note: null }, voyage, '2026-11-20'),
    { note: 'Réservation Booking.com', paysManuel: null }); // le Japon se déduit tout seul (yens, date)
});

test('aperçu : associations et questions décrites pour la page', () => {
  const reservations = [{ id: 1, plateforme: 'BOOKING.COM', montantOrigine: 9500, devise: 'EUR', note: 'Hôtel fictif' }];
  const lignes = [{ empreinte: E(1), dateAchat: '2026-11-17', montantEur: 9600, libelle: 'CARTE 17/11 BOOKING.COM AMSTERDAM' }];
  const reservation = { id: 1, plateforme: 'Booking.com', montant: montantEnDevise(9500, 'EUR'), note: 'Hôtel fictif' };
  const ligneDecrite = { empreinte: E(1), date: '2026-11-17', montantEur: 9600, libelle: 'CARTE 17/11 BOOKING.COM AMSTERDAM' };
  assert.deepEqual(decrireAssociations([{ reservation: 1, empreinte: E(1) }], reservations, lignes), [{ reservation, ligne: ligneDecrite }]);
  assert.deepEqual(decrireQuestions([{ reservation: 1, candidates: [{ empreinte: E(1), ecart: 0.01 }] }], reservations, lignes), [{ reservation, candidates: [{ ...ligneDecrite, ecart: 0.01 }] }]);
});

test('ligne associée : dépense « à la main », pays de la réservation, même débitée avant le départ', () => {
  const avant = { statut: 'exclu' as const, categorie: null, classePar: 'import' as const, paysManuel: null, factureEnEur: false, origine: null };
  assert.deepEqual(classementAssocie({ dateAchat: '2026-10-01', devise: null }, { categorie: 'hebergement', pays: 'TH' }, voyage, avant),
    { ...avant, statut: 'depense', categorie: 'hebergement', classePar: 'main', paysManuel: 'TH' });
  // un pays que le calcul trouve tout seul n'est pas rangé ; Voyage reste dans le budget du voyage
  assert.equal(classementAssocie({ dateAchat: '2026-11-10', devise: 'JPY' }, { categorie: 'hebergement', pays: 'JP' }, voyage, avant).paysManuel, null);
  assert.equal(classementAssocie({ dateAchat: '2026-11-10', devise: null }, { categorie: 'voyage', pays: 'voyage' }, voyage, avant).paysManuel, null);
});

test('réponses envoyées : seulement des identifiants et des empreintes', () => {
  assert.deepEqual([...lireReponses(JSON.stringify({ 12: E(1), 13: null, abc: E(2), 14: 'pas une empreinte', 15: 3 }))], [[12, E(1)], [13, null]]);
  assert.equal(lireReponses('pas du json').size, 0);
  assert.equal(lireReponses('[1,2]').size, 0);
  assert.equal(lireReponses(undefined).size, 0);
});

test('total engagé : estimations en euros, taux en attente comptés à part', () => {
  assert.deepEqual(totalEngage([{ montantEurEstime: 21000 }, { montantEurEstime: null }, { montantEurEstime: 500 }]), { total: 21500, nb: 3, tauxEnAttente: 1 });
});
