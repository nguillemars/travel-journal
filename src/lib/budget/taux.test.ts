// Tests : taux de change Frankfurter (spec §6), avec un FAUX fetch (aucun appel réseau).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adresseTaux, chercherTaux, lireTaux } from './taux.ts';

// Faux service : répond selon l'adresse demandée, et note les adresses appelées
function fauxService(reponses: Record<string, { statut: number; corps?: object } | 'panne'>) {
  const appels: string[] = [];
  const recuperer = async (adresse: string) => {
    appels.push(adresse);
    const r = reponses[adresse.includes('providers=ECB') ? 'bce' : 'moyenne'];
    if (!r || r === 'panne') throw new Error('réseau');
    return new Response(JSON.stringify(r.corps ?? { status: r.statut }), { status: r.statut });
  };
  return { appels, recuperer };
}
const taux = (quote: string, rate: number) => ({ date: '2026-11-20', base: 'EUR', quote, rate });

test('l’adresse ne contient que la devise et la date (jamais le montant)', () => {
  assert.equal(adresseTaux('JPY', '2026-11-21', true), 'https://api.frankfurter.dev/v2/rate/EUR/JPY?date=2026-11-21&providers=ECB');
  assert.equal(adresseTaux('VND', '2026-11-21', false), 'https://api.frankfurter.dev/v2/rate/EUR/VND?date=2026-11-21');
  assert.throws(() => adresseTaux('JPY&amount=10', '2026-11-21', true));
  assert.throws(() => adresseTaux('JPY', '2026-11-21&amount=10', true));
});

test('lecture de la réponse : seulement un taux positif pour la bonne devise', () => {
  assert.equal(lireTaux(taux('JPY', 174.35), 'JPY'), 174.35);
  assert.equal(lireTaux(taux('KRW', 1500), 'JPY'), null);
  assert.equal(lireTaux({ ...taux('JPY', 174.35), base: 'USD' }, 'JPY'), null);
  assert.equal(lireTaux(taux('JPY', 0), 'JPY'), null);
  assert.equal(lireTaux(null, 'JPY'), null);
});

test('la BCE d’abord', async () => {
  const s = fauxService({ bce: { statut: 200, corps: taux('JPY', 174.35) } });
  assert.deepEqual(await chercherTaux('JPY', '2026-11-21', s.recuperer), { taux: 174.35, source: 'bce' });
  assert.equal(s.appels.length, 1);
});

test('devise que la BCE ne publie pas (404) : la moyenne de plusieurs banques centrales', async () => {
  const s = fauxService({ bce: { statut: 404 }, moyenne: { statut: 200, corps: taux('VND', 28355) } });
  assert.deepEqual(await chercherTaux('VND', '2026-11-21', s.recuperer), { taux: 28355, source: 'moyenne' });
  assert.equal(s.appels.length, 2);
});

test('injoignable ou en panne : null (« taux en attente »)', async () => {
  assert.equal(await chercherTaux('JPY', '2026-11-21', fauxService({ bce: 'panne' }).recuperer), null);
  assert.equal(await chercherTaux('JPY', '2026-11-21', fauxService({ bce: { statut: 503 } }).recuperer), null);
  assert.equal(await chercherTaux('VND', '2026-11-21', fauxService({ bce: { statut: 404 }, moyenne: { statut: 404 } }).recuperer), null);
  assert.equal(await chercherTaux('VND', '2026-11-21', fauxService({ bce: { statut: 404 }, moyenne: 'panne' }).recuperer), null);
});
