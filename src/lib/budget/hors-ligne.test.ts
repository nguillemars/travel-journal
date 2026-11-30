// Tests : saisie sans réseau (spec §6 « Saisie hors ligne », B4, MB3). Faux montants inventés.
// Les deux fichiers de public/ (service worker, formulaire hors ligne) sont en JavaScript simple : on relit leur texte
// pour vérifier qu'ils reprennent les mêmes noms, et que le service worker ne garde que le formulaire vide.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CATEGORIES, COULEURS_CATEGORIE, LIBELLES_CATEGORIE } from './categories.ts';
import { DEVISES_CONNUES } from './devises.ts';
import {
  aTraiter, BASE_SAISIES, CACHE_HORS_LIGNE, CLE_SOUVENIR, corpsDEnvoi, ecrireSouvenir, estGardee, FORMULAIRE_HORS_LIGNE, issueDeLAnnulation, issueDeLEnvoi,
  lireSouvenir, MAGASIN_SAISIES, paysAEnvoyer, type SaisieEnAttente, VERSION_BASE_SAISIES,
} from './hors-ligne.ts';
import { lireMontant } from './montants.ts';

const publics = (chemin: string) => readFileSync(new URL(`../../../public/${chemin}`, import.meta.url), 'utf8');
const sw = publics('sw-admin.js');
const formulaire = publics('hors-ligne/saisie.html');

const saisie = (s: Partial<SaisieEnAttente>): SaisieEnAttente => ({
  cle: '00000000-0000-4000-8000-000000000001', montant: '580', devise: 'JPY', categorie: 'vie', date: '2026-11-20',
  paysPropose: 'JP', devisePays: 'JPY', note: null, gardeeLe: 1, ...s,
});

test('pays envoyé : le dernier pays seulement si la dépense est dans sa devise', () => {
  assert.equal(paysAEnvoyer(saisie({})), 'JP');
  assert.equal(paysAEnvoyer(saisie({ devise: 'EUR' })), null); // le serveur le déduit (devise, date)
  assert.equal(paysAEnvoyer(saisie({ devise: 'THB' })), null);
  assert.equal(paysAEnvoyer(saisie({ paysPropose: null, devisePays: null })), null);
  // écran Saisir en ligne sans réseau : le pays choisi part tel quel, quelle que soit la devise
  assert.equal(paysAEnvoyer(saisie({ devise: 'EUR', devisePays: null, paysChoisi: true })), 'JP');
});

test('ce que la file traite, ce que les bandeaux comptent', () => {
  assert.deepEqual([saisie({}), saisie({ annulee: true }), saisie({ refusee: 'x' })].map((s) => [aTraiter(s), estGardee(s)]), [[true, true], [true, false], [false, false]]);
});

test('corps envoyé : le même que l’écran Saisir en ligne', () => {
  assert.deepEqual(corpsDEnvoi(saisie({ note: 'Ramen fictif' })), {
    cle_envoi: '00000000-0000-4000-8000-000000000001', montant: '580', devise: 'JPY', categorie: 'vie', date: '2026-11-20', pays: 'JP', note: 'Ramen fictif',
  });
  assert.equal(corpsDEnvoi(saisie({})).note, '');
});

test('issue d’un envoi : arrivée, session expirée, réseau ou serveur indisponible, refusée', () => {
  assert.equal(issueDeLEnvoi({ statut: 201, ok: true }), 'envoyee');
  assert.equal(issueDeLEnvoi({ statut: 200, ok: true }), 'envoyee'); // déjà enregistrée (réponse perdue la fois d'avant)
  assert.equal(issueDeLEnvoi({ statut: 200 }), 'attendre-reseau'); // page de connexion d'un Wi-Fi d'hôtel : on garde la dépense
  assert.equal(issueDeLEnvoi({ statut: 401, sessionExpiree: true }), 'attendre-connexion');
  assert.equal(issueDeLEnvoi({ reseau: true }), 'attendre-reseau');
  assert.equal(issueDeLEnvoi({ statut: 503 }), 'attendre-reseau');
  assert.equal(issueDeLEnvoi({ statut: 400 }), 'refusee');
  assert.equal(issueDeLEnvoi({ statut: 415 }), 'refusee');
});

test('issue d’une annulation : supprimée ou absente au serveur, sinon on réessaie', () => {
  assert.equal(issueDeLAnnulation({ statut: 200, ok: true }), 'faite');
  assert.equal(issueDeLAnnulation({ statut: 404, ok: false }), 'faite'); // elle n'y était pas arrivée
  assert.equal(issueDeLAnnulation({ statut: 200 }), 'attendre-reseau'); // portail Wi-Fi
  assert.equal(issueDeLAnnulation({ statut: 401, sessionExpiree: true }), 'attendre-connexion');
  assert.equal(issueDeLAnnulation({ reseau: true }), 'attendre-reseau');
});

// Une fonction du formulaire hors ligne, extraite de son texte et rendue appelable (elle n'utilise rien d'autre)
function fonctionDuFormulaire(nom: string) {
  const debut = formulaire.indexOf(`function ${nom}(`);
  assert.ok(debut >= 0, `fonction ${nom} introuvable dans le formulaire hors ligne`);
  const fin = formulaire.indexOf('\n    }\n', debut);
  return new Function(`${formulaire.slice(debut, fin + 6)}; return ${nom};`)();
}

test('formulaire hors ligne : souvenir et montant lus exactement comme par le site', () => {
  const lire = fonctionDuFormulaire('lireSouvenir');
  const exemples = [
    ecrireSouvenir({ pays: 'JP', nomPays: 'Japon', devise: 'JPY', devisePays: 'JPY' }), JSON.stringify({ pays: 'voyage', devise: 'EUR' }),
    JSON.stringify({ pays: 'JP', nomPays: 'x'.repeat(61), devise: 'JPY' }), JSON.stringify({ pays: 'jp', devise: 'JPY' }), JSON.stringify({ devise: 'yen' }),
    'pas du json', '', 'null', '[1]', 'x'.repeat(301),
  ];
  for (const e of exemples) assert.deepEqual(lire(e), lireSouvenir(e), e.slice(0, 40));
  const valide = fonctionDuFormulaire('montantValide');
  for (const m of ['580', '18,50', '18.5', '1 200', '3 000,00', '0', '0,00', '-5', '1,234', 'abc', '', '1e3', '9999999999999']) {
    const attendu = lireMontant(m);
    assert.equal(valide(m), attendu !== null && attendu > 0, m);
  }
});

test('souvenir : seulement des codes et un nom de pays court, relu prudemment', () => {
  const s = { pays: 'JP', nomPays: 'Japon', devise: 'JPY', devisePays: 'JPY' };
  assert.deepEqual(lireSouvenir(ecrireSouvenir(s)), s);
  assert.deepEqual(lireSouvenir(ecrireSouvenir({ pays: 'voyage', nomPays: null, devise: 'EUR', devisePays: null })), { pays: 'voyage', nomPays: null, devise: 'EUR', devisePays: null });
  assert.equal(lireSouvenir(null), null);
  assert.equal(lireSouvenir('pas du json'), null);
  assert.equal(lireSouvenir(JSON.stringify({ pays: 'JP' })), null); // sans devise : rien
  assert.deepEqual(lireSouvenir(JSON.stringify({ pays: 'Japon<script>', devise: 'JPY', montant: 580 })), { pays: null, nomPays: null, devise: 'JPY', devisePays: null });
  assert.ok(!ecrireSouvenir(s).includes('montant') && !ecrireSouvenir(s).includes('note'));
});

test('service worker : un seul fichier en cache, aucune réponse du réseau copiée, seulement les ouvertures de page', () => {
  assert.ok(sw.includes(`const CACHE_HORS_LIGNE = '${CACHE_HORS_LIGNE}';`));
  assert.ok(sw.includes(`const FORMULAIRE_HORS_LIGNE = '${FORMULAIRE_HORS_LIGNE}';`));
  assert.equal(sw.match(/addAll\(/g)?.length, 1);
  assert.ok(/addAll\(\[new Request\(FORMULAIRE_HORS_LIGNE, \{ cache: 'reload' \}\)\]\)/.test(sw), 'seul le formulaire est mis en cache');
  assert.ok(!/\.put\(|\.add\(/.test(sw), 'jamais de cache.put ni cache.add');
  assert.ok(sw.includes("demande.mode !== 'navigate' || demande.method !== 'GET'"), 'seulement les ouvertures de page');
  assert.ok(sw.includes("startsWith('/admin')"));
});

test('formulaire hors ligne : mêmes noms, mêmes catégories, mêmes devises ; aucune donnée demandée au serveur', () => {
  assert.ok(formulaire.includes(`const BASE_SAISIES = '${BASE_SAISIES}';`));
  assert.ok(formulaire.includes(`const VERSION_BASE_SAISIES = ${VERSION_BASE_SAISIES};`));
  assert.ok(formulaire.includes(`const MAGASIN_SAISIES = '${MAGASIN_SAISIES}';`));
  assert.ok(formulaire.includes(`const CLE_SOUVENIR = '${CLE_SOUVENIR}';`));
  for (const c of CATEGORIES) assert.ok(formulaire.includes(`['${c}', '${LIBELLES_CATEGORIE[c]}', '${COULEURS_CATEGORIE[c]}']`), `catégorie ${c}`);
  assert.equal(formulaire.match(/\['[a-z]+', '[^']+', '#[0-9a-f]{6}'\]/g)?.length, CATEGORIES.length);
  assert.ok(formulaire.includes(`const DEVISES = [${DEVISES_CONNUES.map((d) => `'${d}'`).join(', ')}];`), 'mêmes devises que devises.ts');
  assert.ok(!/fetch\(/.test(formulaire), 'le formulaire hors ligne n’appelle jamais le serveur');
  assert.ok(formulaire.includes('noindex'));
});
