// Tests : le type d'un lieu proposé par le géocodage (Q72).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typeDeLieu } from './lieux.ts';

test('villes et villages (codes PPL…)', () => {
  assert.equal(typeDeLieu('PPL'), 'ville');
  assert.equal(typeDeLieu('PPLA'), 'ville');
  assert.equal(typeDeLieu('PPLC'), 'ville'); // capitale
});

test('îles, régions, montagnes, sites', () => {
  assert.equal(typeDeLieu('ISL'), 'île'); // Hokkaidō
  assert.equal(typeDeLieu('ISLS'), 'îles');
  assert.equal(typeDeLieu('ADM1'), 'région'); // préfecture, province
  assert.equal(typeDeLieu('RGN'), 'région');
  assert.equal(typeDeLieu('MTS'), 'montagnes');
  assert.equal(typeDeLieu('PRK'), 'parc');
  assert.equal(typeDeLieu('AIRP'), 'aéroport');
});

test('code inconnu ou absent : « lieu »', () => {
  assert.equal(typeDeLieu('XYZ'), 'lieu');
  assert.equal(typeDeLieu(undefined), 'lieu');
  assert.equal(typeDeLieu(''), 'lieu');
});
