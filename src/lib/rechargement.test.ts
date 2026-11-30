// Tests : rechargement automatique au retour dans l'application (Q83)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ABSENCE_MINIMALE_MS, adresseARecharger, doitRecharger } from './rechargement.ts';

const calme = { envoiEnCours: false, saisieEnCours: false, dialogueOuvert: false };

test('rechargement : seulement après au moins 30 s d’absence', () => {
  assert.equal(ABSENCE_MINIMALE_MS, 30_000);
  assert.equal(doitRecharger({ absenceMs: 29_999, ...calme }), false);
  assert.equal(doitRecharger({ absenceMs: 30_000, ...calme }), true);
});

test('rechargement : jamais pendant un envoi de photos, une saisie ou une question ouverte', () => {
  const longue = 10 * 60_000;
  assert.equal(doitRecharger({ absenceMs: longue, ...calme, envoiEnCours: true }), false);
  assert.equal(doitRecharger({ absenceMs: longue, ...calme, saisieEnCours: true }), false);
  assert.equal(doitRecharger({ absenceMs: longue, ...calme, dialogueOuvert: true }), false);
});

test('rechargement : on recharge l’adresse SANS ses paramètres (pas d’ancien message, pas de formulaire renvoyé)', () => {
  assert.equal(adresseARecharger('https://exemple.com/admin/lecteurs?fait=invite&id=3'), '/admin/lecteurs');
  assert.equal(adresseARecharger('https://exemple.com/admin?modifiee=2#haut'), '/admin');
});
