// Tests : quelles pages exigent d'être connecté, et que répondre sinon.
// Les chemins encodés (« /%61dmin », « /%2561dmin », « //admin » : faille du 20/11) ne sont pas testés ici :
// Astro les décode AVANT de choisir la page, et c'est le modèle de cette page qu'on contrôle.
// Ils sont rejoués contre le vrai serveur par npm run test:acces.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CACHE_ADMIN, carnetPrive, estPageAdmin, estPagePrivee, exigeConnexion, PAGE_CONNEXION, refusSansSession } from './acces.ts';

test('les pages et adresses d’administration exigent d’être connecté', () => {
  assert.equal(exigeConnexion('/admin'), true);
  assert.equal(exigeConnexion('/admin/etapes/[id]/supprimer'), true);
  assert.equal(exigeConnexion('/admin/etapes/[id]/photos/[photoId]/supprimer'), true);
});

test('la page de connexion reste ouverte (sinon on ne pourrait jamais se connecter)', () => {
  assert.equal(PAGE_CONNEXION, '/admin/connexion');
  assert.equal(exigeConnexion(PAGE_CONNEXION), false);
});

test('le site visiteur reste public', () => {
  assert.equal(exigeConnexion('/'), false);
  assert.equal(exigeConnexion('/etapes/[slug]'), false);
  assert.equal(exigeConnexion('/administrateur-du-voyage'), false); // « admin » au début ne suffit pas
});

test('toutes les pages d’administration, connexion comprise, ne sont jamais gardées en cache', () => {
  assert.equal(estPageAdmin('/admin'), true);
  assert.equal(estPageAdmin(PAGE_CONNEXION), true);
  assert.equal(estPageAdmin('/etapes/[slug]'), false);
});

test('sans connexion : « session expirée » en JSON pour un script, retour à la connexion pour une page', async () => {
  const pourScript = refusSansSession(new Headers({ Accept: 'application/json' }));
  assert.equal(pourScript.status, 401);
  assert.deepEqual(await pourScript.json(), { ok: false, sessionExpiree: true, erreur: 'Ta session a expiré : reconnecte-toi.' });

  const pourPage = refusSansSession(new Headers({ Accept: 'text/html' }));
  assert.equal(pourPage.status, 303);
  assert.equal(pourPage.headers.get('Location'), PAGE_CONNEXION);
});

test('le refus n’est jamais gardé en cache (correctif MB0 : la redirection partait sans Cache-Control)', () => {
  assert.equal(CACHE_ADMIN, 'private, no-store');
  assert.equal(refusSansSession(new Headers({ Accept: 'text/html' })).headers.get('Cache-Control'), CACHE_ADMIN);
  assert.equal(refusSansSession(new Headers({ Accept: 'application/json' })).headers.get('Cache-Control'), CACHE_ADMIN);
});

test('budget : toutes ses pages et routes sont des pages d’administration, qui exigent d’être connecté (premier verrou)', () => {
  for (const page of ['/admin/budget', '/admin/budget/saisir', '/admin/budget/enregistrer', '/admin/budget/annuler', '/admin/budget/lignes', '/admin/budget/lignes/[id]']) {
    assert.equal(exigeConnexion(page), true, page);
    assert.equal(estPageAdmin(page), true, page);
  }
});

test('carnet privé (Q78) : accueil, pages d’étape et photos ; l’ancien journal (redirection), la page d’accès et l’administration restent hors de cette règle', () => {
  assert.equal(estPagePrivee('/'), true);
  assert.equal(estPagePrivee('/etapes/[slug]'), true);
  assert.equal(estPagePrivee('/photos/[...cle]'), true);
  assert.equal(estPagePrivee('/journal-de-bord'), false);
  assert.equal(estPagePrivee('/acces'), false);
  assert.equal(estPagePrivee('/acces/lien'), false);
  assert.equal(estPagePrivee('/admin'), false); // l'administration a sa propre protection
});

test('réglage « carnet privé » : seulement « oui » le rend privé (sinon ouvert, comme avant)', () => {
  assert.equal(carnetPrive('oui'), true);
  assert.equal(carnetPrive('non'), false);
  assert.equal(carnetPrive(undefined), false);
  assert.equal(carnetPrive('OUI '), false);
});
