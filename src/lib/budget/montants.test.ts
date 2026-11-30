// Tests : montants en nombres entiers (montants.ts) et table des devises (devises.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estCodePays, paysDeLaDevise, rangeeDevises } from './devises.ts';
import { horodatageEnClair } from './affichage.ts';
import { convertirEnCentimes, euros, lireMontant, montantEnDevise } from './montants.ts';

test('montants : lecture du clavier en centièmes', () => {
  assert.equal(lireMontant('18,50'), 1850);
  assert.equal(lireMontant('18.5'), 1850);
  assert.equal(lireMontant('580'), 58000);
  assert.equal(lireMontant('1 200,05'), 120005);
  assert.equal(lireMontant(' 0,7 '), 70);
  for (const faux of ['', 'abc', '1,234', '-5', '1e3', '12,5,0', '0x10', 12 as unknown as string]) assert.equal(lireMontant(faux), null, String(faux));
});

test('montants : conversion et affichage', () => {
  assert.equal(convertirEnCentimes(58000, 174.35), 333); // 580 JPY ≈ 3,33 €
  assert.equal(convertirEnCentimes(1850, 1), 1850);
  assert.equal(euros(123456), '1 235 €');
  assert.equal(euros(1230, { auCentime: true }), '12,30 €');
  assert.equal(montantEnDevise(58000, 'JPY'), '580 JPY');
  assert.equal(montantEnDevise(1850, 'MYR'), '18,50 MYR');
});

test('rangée de devises de Saisir : pays en cours, EUR, autres pays du carnet, USD, sans doublon (§9 point 5)', () => {
  assert.deepEqual(rangeeDevises('TW', ['KR', 'JP', 'TW']), ['TWD', 'EUR', 'KRW', 'JPY', 'USD']);
  assert.deepEqual(rangeeDevises(null, []), ['EUR', 'USD']);
  assert.deepEqual(rangeeDevises('KH', ['TL', 'KH']), ['KHR', 'EUR', 'USD']); // Timor oriental paie en dollars
});

test('table pays → devise et codes pays', () => {
  assert.deepEqual(paysDeLaDevise('JPY'), ['JP']);
  assert.deepEqual(paysDeLaDevise('USD').sort(), ['TL', 'US']);
  assert.equal(estCodePays('JP'), true);
  assert.equal(estCodePays('Japon'), false);
  assert.equal(estCodePays('jp'), false);
});

test('horodatage de la base en clair (temps universel)', () => {
  assert.equal(horodatageEnClair('2026-11-28 12:14:30'), '28 nov.');
  assert.equal(horodatageEnClair('2026-11-28 12:14:30', { heure: true }), '28 nov., 12:14');
});
