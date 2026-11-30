// Tests : lire un numéro (d'étape, de photo) dans une adresse (/admin/etapes/3/photos/12/supprimer).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lireIdentifiant } from './identifiants.ts';

test('un numéro entier positif est accepté', () => {
  assert.equal(lireIdentifiant('3'), 3);
  assert.equal(lireIdentifiant('42'), 42);
});

test('tout le reste est refusé (adresse bricolée)', () => {
  for (const bricole of ['abc', '', '0', '-2', '1.5', '0x3', '3abc', ' 3', '1e3', undefined]) {
    assert.equal(lireIdentifiant(bricole), null, `« ${bricole} » devrait être refusé`);
  }
});
