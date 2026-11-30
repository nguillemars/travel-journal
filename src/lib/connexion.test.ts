// Tests de la connexion : reconnaître l'adresse du propriétaire, et le contenu de l'e-mail (lien + code).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emailConnexion, empreinteAppareil, estProprietaire, LIMITE_ENVOIS } from './connexion.ts';

test('adresse du propriétaire reconnue malgré majuscules et espaces', () => {
  assert.equal(estProprietaire(' N.Dupont@Gmail.com ', 'n.dupont@gmail.com'), true);
});

test('toute autre adresse est refusée, y compris vide', () => {
  assert.equal(estProprietaire('pirate@example.com', 'n.dupont@gmail.com'), false);
  assert.equal(estProprietaire('', 'n.dupont@gmail.com'), false);
  assert.equal(estProprietaire('n.dupont@gmail.com', ''), false); // secret absent : personne n'entre
  assert.equal(estProprietaire('n.dupont@gmail.com', undefined), false); // secret non configuré : refus, pas de plantage
});

test("l'e-mail contient le code lisible, le lien et la durée de validité", () => {
  const m = emailConnexion({ code: '482913', lien: 'https://exemple.com/api/auth/magic-link/verify?token=abc' });
  assert.match(m.sujet, /connexion/i);
  assert.match(m.texte, /482 913/);
  assert.match(m.texte, /https:\/\/exemple\.com\/api\/auth\/magic-link\/verify\?token=abc/);
  assert.match(m.texte, /10 minutes/);
  assert.match(m.html, /482 913/);
  assert.match(m.html, /href="https:\/\/exemple\.com\/api\/auth\/magic-link\/verify\?token=abc"/);
});

test('le lien est échappé dans le HTML (pas de code injecté)', () => {
  const m = emailConnexion({ code: '000000', lien: 'https://exemple.com/?a="><script>' });
  assert.doesNotMatch(m.html, /<script>/);
  assert.match(m.html, /&quot;&gt;&lt;script&gt;/);
});

test('limite d’envois (Q62) : 5 par quart d’heure et par appareil, 30 par jour en tout', () => {
  assert.deepEqual(LIMITE_ENVOIS, { parAppareil: 5, fenetreMinutes: 15, parJour: 30 });
});

test('empreinte d’appareil : la même pour la même connexion, sans jamais contenir l’adresse IP', async () => {
  const a = await empreinteAppareil('203.0.113.7', 'sel-secret');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a.includes('203.0.113.7'), false);
  assert.equal(await empreinteAppareil('203.0.113.7', 'sel-secret'), a); // même appareil → même compteur
  assert.notEqual(await empreinteAppareil('198.51.100.9', 'sel-secret'), a); // autre appareil → autre compteur
  assert.notEqual(await empreinteAppareil('203.0.113.7', 'autre-sel'), a); // sans le secret, impossible de la recalculer
  assert.match(await empreinteAppareil(null, 'sel-secret'), /^[0-9a-f]{64}$/); // adresse absente (en local) : pas d'erreur
});
