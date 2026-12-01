// Tests : accès payant (Stripe) — réglages, montant libre, session Checkout, signature des webhooks, suite d'un paiement.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  corpsSessionCheckout, emailPaiementConfirme, emailPaiementProprietaire, finAccesPaye, lireDemandePaiement, lireMontant, lireSessionPayee,
  MARQUE_STRIPE, minimumEuros, montantLisible, paiementActif, retourEncoreValable, sessionPlausible, suiteDuPaiement, verifierSignatureStripe,
} from './paiement.ts';

const JOUR = 24 * 60 * 60 * 1000;
const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};

test('paiement proposé seulement si PAIEMENT=oui, carnet privé et les deux secrets Stripe présents', () => {
  const complet = { PAIEMENT: 'oui', CARNET_PRIVE: 'oui', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' };
  assert.equal(paiementActif(complet), true);
  assert.equal(paiementActif({ ...complet, PAIEMENT: 'non' }), false);
  assert.equal(paiementActif({ ...complet, CARNET_PRIVE: 'non' }), false); // carnet ouvert : rien à payer
  assert.equal(paiementActif({ ...complet, STRIPE_SECRET_KEY: '' }), false);
  assert.equal(paiementActif({ ...complet, STRIPE_WEBHOOK_SECRET: undefined }), false);
});

test('montant minimum : entier de 1 à 1000, sinon 5 €', () => {
  assert.equal(minimumEuros('10'), 10);
  assert.equal(minimumEuros('1'), 1);
  assert.equal(minimumEuros(undefined), 5);
  assert.equal(minimumEuros('0'), 5);
  assert.equal(minimumEuros('2,5'), 5);
  assert.equal(minimumEuros('abc'), 5);
});

test('montant libre : virgule ou point, symbole € accepté, converti en centimes', () => {
  assert.deepEqual(lireMontant('10', 5), { ok: true, centimes: 1000 });
  assert.deepEqual(lireMontant('7,50', 5), { ok: true, centimes: 750 });
  assert.deepEqual(lireMontant('7.5', 5), { ok: true, centimes: 750 });
  assert.deepEqual(lireMontant(' 12 € ', 5), { ok: true, centimes: 1200 });
  assert.deepEqual(lireMontant('19,99', 5), { ok: true, centimes: 1999 }); // pas d'erreur d'arrondi (19.99 × 100 = 1998,9999…)
});

test('montant libre : sous le minimum, au-dessus du maximum, ou illisible → message', () => {
  const sous = lireMontant('4,99', 5);
  assert.equal(sous.ok, false);
  if (!sous.ok) assert.match(sous.erreur, /minimum est de 5 €/);
  const trop = lireMontant('1000,01', 5);
  assert.equal(trop.ok, false);
  if (!trop.ok) assert.match(trop.erreur, /maximum/);
  for (const illisible of ['', 'dix', '10,505', '-5', '1e3', '10,']) assert.equal(lireMontant(illisible, 5).ok, false, illisible);
});

test('demande de paiement : prénom, adresse et montant vérifiés ensemble, valeurs renvoyées en cas d’erreur', () => {
  assert.deepEqual(lireDemandePaiement(formulaire({ prenom: ' Léa ', email: 'Lea@Exemple.FR', montant: '8' }), 5), { ok: true, prenom: 'Léa', email: 'lea@exemple.fr', centimes: 800 });
  const r = lireDemandePaiement(formulaire({ prenom: '', email: 'lea@exemple.fr', montant: '2' }), 5);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.ok(r.erreurs.prenom);
    assert.ok(r.erreurs.montant);
    assert.equal(r.erreurs.email, undefined);
    assert.deepEqual(r.valeurs, { prenom: '', email: 'lea@exemple.fr', montant: '2' });
  }
});

test('montant lisible à la française', () => {
  assert.equal(montantLisible(1000), '10 €');
  assert.equal(montantLisible(750), '7,50 €');
});

test('session Checkout : paiement unique en euros, montant choisi, marque du carnet, adresses de retour', () => {
  const corps = corpsSessionCheckout({ prenom: 'Léa', email: 'lea@exemple.fr', centimes: 1250, adresseSite: 'https://exemple.com' });
  assert.equal(corps.get('mode'), 'payment');
  assert.equal(corps.get('customer_email'), 'lea@exemple.fr');
  assert.equal(corps.get('line_items[0][price_data][currency]'), 'eur');
  assert.equal(corps.get('line_items[0][price_data][unit_amount]'), '1250');
  assert.equal(corps.get('metadata[carnet]'), MARQUE_STRIPE);
  assert.equal(corps.get('metadata[email]'), 'lea@exemple.fr');
  assert.equal(corps.get('success_url'), 'https://exemple.com/acces/merci?session={CHECKOUT_SESSION_ID}');
  assert.equal(corps.get('cancel_url'), 'https://exemple.com/acces');
});

test('identifiant de session plausible', () => {
  assert.equal(sessionPlausible('cs_test_a1B2c3D4e5F6g7H8'), true);
  assert.equal(sessionPlausible('cs_live_a1B2c3D4e5F6g7H8'), true);
  assert.equal(sessionPlausible('cs_test_court'), false);
  assert.equal(sessionPlausible('pi_test_a1B2c3D4e5F6g7H8'), false);
  assert.equal(sessionPlausible('cs_test_a1B2c3D4e5/../x'), false);
});

const sessionStripe = (modif: Record<string, unknown> = {}) => ({
  id: 'cs_test_a1B2c3D4e5F6g7H8',
  object: 'checkout.session',
  mode: 'payment',
  payment_status: 'paid',
  currency: 'eur',
  amount_total: 1250,
  metadata: { carnet: MARQUE_STRIPE, prenom: 'Léa', email: 'lea@exemple.fr' },
  ...modif,
});

test('session payée relue : à nous, payée, en euros → paiement retenu', () => {
  assert.deepEqual(lireSessionPayee(sessionStripe()), { session: 'cs_test_a1B2c3D4e5F6g7H8', prenom: 'Léa', email: 'lea@exemple.fr', centimes: 1250 });
});

test('session refusée : pas payée, autre devise, autre produit du compte Stripe, montant ou adresse invalides', () => {
  assert.equal(lireSessionPayee(sessionStripe({ payment_status: 'unpaid' })), null); // paiement différé pas encore arrivé
  assert.equal(lireSessionPayee(sessionStripe({ currency: 'usd' })), null);
  assert.equal(lireSessionPayee(sessionStripe({ mode: 'subscription' })), null);
  assert.equal(lireSessionPayee(sessionStripe({ metadata: { carnet: 'autre-chose', prenom: 'Léa', email: 'lea@exemple.fr' } })), null);
  assert.equal(lireSessionPayee(sessionStripe({ metadata: null })), null);
  assert.equal(lireSessionPayee(sessionStripe({ amount_total: 0 })), null);
  assert.equal(lireSessionPayee(sessionStripe({ amount_total: '1250' })), null);
  assert.equal(lireSessionPayee(sessionStripe({ metadata: { carnet: MARQUE_STRIPE, prenom: 'Léa', email: 'pas-une-adresse' } })), null);
  assert.equal(lireSessionPayee(null), null);
  assert.equal(lireSessionPayee('texte'), null);
});

// Signature fabriquée comme Stripe : HMAC-SHA256(secret, « t.corps »), en hexadécimal
const SECRET = 'whsec_test_secret';
const signe = (corps: string, t: number, secret = SECRET) => createHmac('sha256', secret).update(`${t}.${corps}`).digest('hex');

test('webhook : signature valide acceptée (plusieurs v1 possibles, ordre libre)', async () => {
  const corps = '{"type":"checkout.session.completed"}';
  const t = 1_800_000_000;
  const maintenant = t * 1000 + 10_000;
  assert.equal(await verifierSignatureStripe(corps, `t=${t},v1=${signe(corps, t)}`, SECRET, maintenant), true);
  assert.equal(await verifierSignatureStripe(corps, `t=${t},v1=${'0'.repeat(64)},v1=${signe(corps, t)},v0=abc`, SECRET, maintenant), true);
  assert.equal(await verifierSignatureStripe(corps, `v1=${signe(corps, t)}, t=${t}`, SECRET, maintenant), true);
});

test('webhook : corps modifié, autre secret, trop ancien, en-tête absent ou mal formé → refusé', async () => {
  const corps = '{"type":"checkout.session.completed"}';
  const t = 1_800_000_000;
  const maintenant = t * 1000;
  assert.equal(await verifierSignatureStripe(`${corps} `, `t=${t},v1=${signe(corps, t)}`, SECRET, maintenant), false);
  assert.equal(await verifierSignatureStripe(corps, `t=${t},v1=${signe(corps, t, 'whsec_autre')}`, SECRET, maintenant), false);
  assert.equal(await verifierSignatureStripe(corps, `t=${t},v1=${signe(corps, t)}`, SECRET, maintenant + 301_000), false); // rejeu
  assert.equal(await verifierSignatureStripe(corps, `t=${t + 1},v1=${signe(corps, t)}`, SECRET, maintenant), false); // horodatage changé
  assert.equal(await verifierSignatureStripe(corps, null, SECRET, maintenant), false);
  assert.equal(await verifierSignatureStripe(corps, `t=${t}`, SECRET, maintenant), false);
  assert.equal(await verifierSignatureStripe(corps, `v1=${signe(corps, t)}`, SECRET, maintenant), false);
  assert.equal(await verifierSignatureStripe(corps, `t=${t},v1=${signe(corps, t)}`, '', maintenant), false); // secret absent
});

test('suite d’un paiement : accès ouvert, sauf adresse refusée ou retirée (à rembourser)', () => {
  assert.equal(suiteDuPaiement(null), 'ouvrir');
  assert.equal(suiteDuPaiement('en-attente'), 'ouvrir');
  assert.equal(suiteDuPaiement('accepte'), 'ouvrir');
  assert.equal(suiteDuPaiement('refuse'), 'a-rembourser');
  assert.equal(suiteDuPaiement('retire'), 'a-rembourser');
});

test('fin de l’accès payé : 120 jours à partir d’aujourd’hui, ou de la fin de l’accès encore en cours', () => {
  const maintenant = Date.UTC(2026, 11, 1);
  assert.equal(finAccesPaye(null, maintenant), maintenant + 120 * JOUR);
  assert.equal(finAccesPaye(new Date(maintenant - JOUR), maintenant), maintenant + 120 * JOUR); // terminé
  assert.equal(finAccesPaye(new Date(maintenant + 10 * JOUR), maintenant), maintenant + 130 * JOUR); // repayé avant la fin
});

test('page de retour : n’ouvre le carnet que dans les 24 h qui suivent le paiement', () => {
  const maintenant = Date.UTC(2026, 11, 1, 12);
  assert.equal(retourEncoreValable(new Date(maintenant - 60_000), maintenant), true);
  assert.equal(retourEncoreValable(new Date(maintenant - 25 * 60 * 60 * 1000), maintenant), false);
});

test('e-mails : textes échappés, montant et lien présents', () => {
  const confirme = emailPaiementConfirme({ prenom: '<b>Léa</b>', centimes: 750, fin: Date.UTC(2027, 2, 31), lien: 'https://exemple.com/acces/lien?jeton=abc' });
  assert.match(confirme.texte, /7,50 €/);
  assert.match(confirme.html, /&lt;b&gt;Léa&lt;\/b&gt;/);
  assert.match(confirme.html, /jeton=abc/);
  const proprio = emailPaiementProprietaire({ prenom: 'Léa', email: 'lea@exemple.fr', centimes: 1000, aRembourser: true, lienAdmin: 'https://exemple.com/admin/lecteurs' });
  assert.match(proprio.sujet, /rembourser/);
  assert.match(proprio.texte, /Rembourse/);
  assert.match(emailPaiementProprietaire({ prenom: 'Léa', email: 'lea@exemple.fr', centimes: 1000, aRembourser: false, lienAdmin: 'x' }).sujet, /Léa a payé 10 €/);
});
