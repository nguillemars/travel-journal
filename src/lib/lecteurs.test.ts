// Tests : accès des lecteurs (Q77 à Q81) — demande, suite à donner, validité de l'accès, visites, cookie signé.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ACCES_JOURS, accesValide, cookieLecteur, emailLienAcces, emailNouvelleDemande, empreinte, estNouvelleVisite, lireCookieLecteur,
  lireDemandeAcces, nouveauJeton, suiteDeLaDemande,
} from './lecteurs.ts';

const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};
const JOUR = 24 * 60 * 60 * 1000;

test('demande valide : prénom nettoyé, adresse en minuscules', () => {
  assert.deepEqual(lireDemandeAcces(formulaire({ prenom: '  Marie   Claire ', email: ' Marie.Dupont@Gmail.com ' })), { ok: true, prenom: 'Marie Claire', email: 'marie.dupont@gmail.com' });
});

test('demande incomplète ou incorrecte : un message par champ, valeurs renvoyées', () => {
  const r = lireDemandeAcces(formulaire({ prenom: '', email: 'pas-une-adresse' }));
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.erreurs.prenom!, /prénom/);
    assert.match(r.erreurs.email!, /adresse/);
    assert.equal(r.valeurs.email, 'pas-une-adresse');
  }
  const long = lireDemandeAcces(formulaire({ prenom: 'x'.repeat(41), email: 'a@b.fr' }));
  assert.equal(long.ok, false);
});

test('suite de la demande : nouvelle, renouvellement simple (Q79), déjà en attente, ou rien (refusé, retiré)', () => {
  assert.equal(suiteDeLaDemande(null), 'nouvelle-demande');
  assert.equal(suiteDeLaDemande('accepte'), 'envoyer-lien');
  assert.equal(suiteDeLaDemande('en-attente'), 'deja-en-attente');
  assert.equal(suiteDeLaDemande('refuse'), 'rien');
  assert.equal(suiteDeLaDemande('retire'), 'rien');
});

test('suite de la demande : un accès payé et terminé ne se renouvelle pas gratuitement (il faut repayer)', () => {
  assert.equal(suiteDeLaDemande('accepte', true), 'rien');
  assert.equal(suiteDeLaDemande('accepte', false), 'envoyer-lien'); // invité, ou accès payé encore en cours (autre appareil)
});

test('accès valide : accepté et avant la fin des 120 jours', () => {
  const maintenant = Date.UTC(2026, 10, 22);
  assert.equal(ACCES_JOURS, 120);
  assert.equal(accesValide({ statut: 'accepte', accesJusquau: new Date(maintenant + JOUR) }, maintenant), true);
  assert.equal(accesValide({ statut: 'accepte', accesJusquau: new Date(maintenant - 1) }, maintenant), false);
  assert.equal(accesValide({ statut: 'accepte', accesJusquau: null }, maintenant), false); // accepté, lien pas encore utilisé
  assert.equal(accesValide({ statut: 'retire', accesJusquau: new Date(maintenant + JOUR) }, maintenant), false); // retiré : effet immédiat
});

test('visites : une même personne qui revient dans la demi-heure compte pour une seule visite', () => {
  const t = Date.UTC(2026, 10, 22, 10);
  assert.equal(estNouvelleVisite(null, t), true);
  assert.equal(estNouvelleVisite(new Date(t - 10 * 60 * 1000), t), false);
  assert.equal(estNouvelleVisite(new Date(t - 31 * 60 * 1000), t), true);
});

test('cookie d’accès : signé, relu tel quel ; falsifié, d’un autre secret ou expiré → refusé', async () => {
  const maintenant = Date.UTC(2026, 10, 22);
  const expire = maintenant + 120 * JOUR;
  const cookie = await cookieLecteur(7, expire, 'secret');
  assert.deepEqual(await lireCookieLecteur(cookie, 'secret', maintenant), { lecteurId: 7, expire });
  assert.equal(await lireCookieLecteur(cookie.replace(/^7\./, '8.'), 'secret', maintenant), null); // autre lecteur
  assert.equal(await lireCookieLecteur(cookie, 'autre-secret', maintenant), null);
  assert.equal(await lireCookieLecteur(cookie, 'secret', expire + 1), null);
  assert.equal(await lireCookieLecteur('n’importe quoi', 'secret', maintenant), null);
  assert.equal(await lireCookieLecteur(undefined, 'secret', maintenant), null);
});

test('jeton de lien : long, aléatoire ; seule son empreinte est gardée', async () => {
  const a = nouveauJeton(), b = nouveauJeton();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.match(await empreinte(a), /^[0-9a-f]{64}$/);
  assert.equal(await empreinte(a), await empreinte(a));
});

test('e-mails : prénom glissé sans risque dans le HTML (pas d’injection), lien et durées présents', () => {
  const piege = 'Eve <img src=x onerror=alert(1)>';
  const prevenu = emailNouvelleDemande({ prenom: piege, email: 'eve@exemple.fr', lienAdmin: 'https://exemple.com/admin/lecteurs' });
  assert.equal(prevenu.html.includes('<img'), false);
  assert.match(prevenu.html, /&lt;img/);
  assert.match(prevenu.sujet, /demande l’accès/);
  assert.match(prevenu.texte, /https:\/\/exemple\.com\/admin\/lecteurs/);

  const lien = emailLienAcces({ prenom: 'Marie', lien: 'https://exemple.com/acces/lien?jeton=abc' });
  assert.match(lien.texte, /120 jours/);
  assert.match(lien.texte, /7 jours/);
  assert.match(lien.html, /href="https:\/\/exemple\.com\/acces\/lien\?jeton=abc"/);
});
