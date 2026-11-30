// Tests : résumé de la météo d'un séjour passé (température la plus basse → la plus haute).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resumeTemperatures } from './meteo.ts';

test('séjour de plusieurs jours : la plus basse des minimales, la plus haute des maximales, arrondies', () => {
  // Données au format d'Open-Meteo (« daily »), ex. Séoul du 8 au 13 novembre
  const jours = { temperature_2m_min: [3.4, 1.2, 0.6, 4.8, 6.1, 5.5], temperature_2m_max: [7.2, 12.4, 10.1, 14.3, 15.4, 14.9] };
  assert.deepEqual(resumeTemperatures(jours), { min: 1, max: 15 });
});

test('séjour d’un seul jour', () => {
  assert.deepEqual(resumeTemperatures({ temperature_2m_min: [13.6], temperature_2m_max: [17.2] }), { min: 14, max: 17 });
});

test('températures négatives', () => {
  assert.deepEqual(resumeTemperatures({ temperature_2m_min: [-8.4, -3], temperature_2m_max: [-1.6, 2.2] }), { min: -8, max: 2 });
});

test('jours sans mesure (valeurs manquantes) ignorés ; aucune mesure → rien à afficher', () => {
  assert.deepEqual(resumeTemperatures({ temperature_2m_min: [null, 4], temperature_2m_max: [9, null] }), { min: 4, max: 9 });
  assert.equal(resumeTemperatures({ temperature_2m_min: [null], temperature_2m_max: [null] }), null);
  assert.equal(resumeTemperatures({ temperature_2m_min: [], temperature_2m_max: [] }), null);
  assert.equal(resumeTemperatures(undefined), null);
});
