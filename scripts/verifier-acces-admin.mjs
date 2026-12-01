// Vérification de sécurité : l'administration (et le carnet, s'il est privé) doit rester fermée sans connexion, même avec des chemins
// encodés ou doublés (faille corrigée le 20/11 : « /%61dmin », « /%2561dmin », « //admin » ouvraient l'admin).
// Les adresses techniques de connexion (/api/auth/…) doivent rester fermées, sauf celle du lien reçu par e-mail (faille corrigée le 24/11).
// Le budget (MB0 à MB2) : chaque adresse essayée sans connexion, avec une session de lecteur et avec des adresses piégées (B69).
// À lancer serveur local démarré :  npm run test:acces   (ou BASE=https://exemple.com npm run test:acces)
// En ligne, la session de lecteur se fournit à la main : COOKIE_LECTEUR='valeur du cookie carnet_lecteur' (sinon essais sautés).
// N'envoie que des requêtes refusées : si la protection fonctionne, rien n'est modifié (le faux lien fait seulement effacer
// par Better Auth les liens et codes déjà expirés, ce qu'il fait à chaque connexion).
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { webcrypto } from 'node:crypto';

const BASE = process.env.BASE ?? 'http://localhost:4321';
const variantes = ['/admin', '/%61dmin', '/%2561dmin', '//admin', '/%61dmin/etapes/nouvelle', '/%2561dmin/etapes/1', '//admin/etapes/1'];
const ecritures = ['/admin/etapes/999999/supprimer', '/%61dmin/etapes/999999/supprimer', '/%2561dmin/etapes/999999/supprimer', '//admin/etapes/999999/supprimer', '/%2561dmin/etapes/999999/photos', '/%2561dmin/etapes/999999/photos/999999/supprimer'];
let echecs = 0;
const verifier = (ok, message) => { console.log(`${ok ? '✅' : '❌'} ${message}`); if (!ok) echecs++; };

for (const chemin of variantes) {
  const r = await fetch(BASE + chemin, { redirect: 'manual' });
  verifier(r.status === 303 && (r.headers.get('location') ?? '').endsWith('/admin/connexion'), `GET ${chemin} → ${r.status} (attendu : 303 vers /admin/connexion)`);
}
for (const chemin of ecritures) {
  const r = await fetch(BASE + chemin, { method: 'POST', redirect: 'manual', headers: { Origin: BASE, Accept: 'application/json' } });
  verifier(r.status === 401, `POST ${chemin} → ${r.status} (attendu : 401)`);
}
const connexion = await fetch(`${BASE}/admin/connexion`, { redirect: 'manual' });
verifier(connexion.status === 200, `GET /admin/connexion → ${connexion.status} (attendu : 200, la page de connexion reste ouverte)`);

// Adresses techniques de Better Auth (faille corrigée le 24/11) : seule celle du lien reçu par e-mail existe. Toutes les
// autres doivent être introuvables : elles permettaient de fabriquer des codes de connexion sans limite (et sans e-mail).
// Corps vide : même si la protection sautait, ces requêtes ne créeraient aucun code.
const adressesFermees = [
  '/api/auth/email-otp/send-verification-otp', '/api/auth/sign-in/email-otp', '/api/auth/email-otp/check-verification-otp',
  '/api/auth/email-otp/request-password-reset', '/api/auth/email-otp/reset-password', '/api/auth/email-otp/verify-email',
  '/api/auth/forget-password/email-otp', '/api/auth/sign-in/magic-link', '/api/auth/sign-in/email', '/api/auth/sign-up/email',
  '/%61pi/auth/email-otp/send-verification-otp', '/%2561pi/auth/email-otp/send-verification-otp', '//api/auth/email-otp/send-verification-otp',
  '/api/auth/email-otp/send-verification-otp/', '/api/auth/magic-link/verify/email-otp/send-verification-otp', '/api/auth/magic-link/verify',
];
for (const chemin of adressesFermees) {
  const r = await fetch(BASE + chemin, { method: 'POST', redirect: 'manual', headers: { Origin: BASE, 'Content-Type': 'application/json' }, body: '{}' });
  verifier(r.status === 404, `POST ${chemin} → ${r.status} (attendu : 404)`);
}
for (const chemin of ['/api/auth/get-session', '/api/auth/ok', '/api/auth/error']) {
  const r = await fetch(BASE + chemin, { redirect: 'manual' });
  verifier(r.status === 404, `GET ${chemin} → ${r.status} (attendu : 404)`);
}
// Le lien de l'e-mail, lui, doit rester utilisable : un faux lien ramène à la page de connexion
const lien = await fetch(`${BASE}/api/auth/magic-link/verify?token=faux&callbackURL=%2Fadmin&errorCallbackURL=${encodeURIComponent('/admin/connexion?erreur=lien')}`, { redirect: 'manual' });
verifier(lien.status === 302 && (lien.headers.get('location') ?? '').includes('/admin/connexion?erreur=lien'), `GET /api/auth/magic-link/verify (faux lien) → ${lien.status} (attendu : 302 vers /admin/connexion)`);
// … sans jamais renvoyer vers un autre site
// (chaque adresse de retour est essayée seule : sinon, le refus de la première cacherait l'absence de contrôle des autres)
for (const retour of ['callbackURL', 'newUserCallbackURL', 'errorCallbackURL']) {
  const parametres = new URLSearchParams({ token: 'faux', callbackURL: '/admin', errorCallbackURL: '/admin/connexion', [retour]: 'https://example.com' });
  const r = await fetch(`${BASE}/api/auth/magic-link/verify?${parametres}`, { redirect: 'manual' });
  verifier(r.status === 403, `GET /api/auth/magic-link/verify (${retour} vers un autre site) → ${r.status} (attendu : 403)`);
}

// L'ancien journal de bord a déménagé : l'adresse reste ouverte et y renvoie (301).
const journal = await fetch(`${BASE}/journal-de-bord`, { redirect: 'manual' });
// Page propre à l'instance de l'auteur : absente de la version publique (404), on ne la vérifie alors pas.
if (journal.status !== 404) {
  verifier(journal.status === 301 && journal.headers.get('location') === 'https://exemple.com/journal', `GET /journal-de-bord → ${journal.status} (attendu : 301 vers l’ancien journal)`);
}

// Carnet privé (Q77 à Q81) : seulement si le réglage CARNET_PRIVE vaut « oui » sur le serveur testé
// (l'accueil renvoie alors vers /acces). Mêmes pièges d'adresses encodées ou doublées que pour l'administration.
const accueil = await fetch(`${BASE}/`, { redirect: 'manual' });
if (accueil.status === 303 && (accueil.headers.get('location') ?? '').endsWith('/acces')) {
  const pages = ['/', '/etapes/test', '/%65tapes/test', '/%2565tapes/test', '//etapes/test', '/etapes/test/'];
  const photos = ['/photos/etapes/test/x.webp', '/%70hotos/etapes/test/x.webp', '/%2570hotos/etapes/test/x.webp', '//photos/etapes/test/x.webp'];
  for (const chemin of pages) {
    const r = await fetch(BASE + chemin, { redirect: 'manual', headers: { Cookie: 'carnet_lecteur=1.99999999999999.faux' } });
    verifier(r.status === 303 && (r.headers.get('location') ?? '').endsWith('/acces'), `carnet privé : GET ${chemin} (faux cookie) → ${r.status} (attendu : 303 vers /acces)`);
  }
  for (const chemin of photos) {
    const r = await fetch(BASE + chemin, { redirect: 'manual' });
    verifier(r.status === 401, `carnet privé : GET ${chemin} → ${r.status} (attendu : 401)`);
  }
  const pageAcces = await fetch(`${BASE}/acces`, { redirect: 'manual' });
  verifier(pageAcces.status === 200, `GET /acces → ${pageAcces.status} (attendu : 200, reste ouvert)`);
} else {
  console.log('ℹ️  Carnet ouvert (CARNET_PRIVE ≠ « oui ») : vérifications du carnet privé sautées.');
}

// ---------- Budget (MB0, spec docs/budget/spec-budget.md §6 « Sécurité », B69) ----------
// Requêtes envoyées TELLES QUELLES : fetch() « nettoierait » /admin/./budget en /admin/budget avant l'envoi,
// et l'essai ne prouverait rien.
function brut(methode, chemin, { entetes = {}, corps } = {}) {
  const url = new URL(BASE);
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resoudre, rejeter) => {
    const requete = client.request({ host: url.hostname, port: url.port || undefined, method: methode, path: chemin, headers: { Host: url.host, ...entetes } }, (reponse) => {
      let texte = '';
      reponse.setEncoding('utf8');
      reponse.on('data', (morceau) => { texte += morceau; });
      reponse.on('end', () => resoudre({ statut: reponse.statusCode, entetes: reponse.headers, texte }));
    });
    requete.on('error', rejeter);
    if (corps) requete.write(corps);
    requete.end();
  });
}

const PAGES_BUDGET = ['/admin/budget', '/admin/budget/saisir', '/admin/budget/lignes?pays=JP&categorie=courses', '/admin/budget/lignes/1',
  '/admin/budget/a-classer', '/admin/budget/plus', '/admin/budget/import', '/admin/budget/regles', // MB1 : À classer, Plus, Import, Règles
  '/admin/budget/reservations', '/admin/budget/export', '/admin/budget/export/fichier', '/admin/budget/export/fichier?tout=1']; // MB2
const PIEGES_BUDGET = [
  '/admin%2Fbudget', '/ADMIN/budget', '/Admin/Budget', '/admin/BUDGET/saisir', '/admin/./budget', '/admin/../admin/budget', '/admin//budget',
  '//admin/budget', '/%61dmin/budget', '/%2561dmin/budget', '/admin/%62udget', '/admin/%2562udget', '/admin/budget/', '/admin/budget/./saisir',
  '/admin/budget%2Fsaisir', '/admin/budget/saisir/', '/admin/budget;/saisir', '/admin/budget/%2e%2e/budget', '/admin/budget/lignes/%31',
  '/admin/budget/lignes/1%2F', '/admin/budget/lignes/01', '/admin/budget/lignes/1.0', '/admin/budget%00/saisir', '/admin/budget/saisir%3F',
  '/admin/budget/A-CLASSER', '/admin/budget/a%2Dclasser', '/admin/budget/./import', '/admin/budget/import/', '/admin/budget/import%2Fapercu',
  '/%2561dmin/budget/regles', '/admin//budget/plus',
  '/admin/budget/RESERVATIONS', '/admin/budget/export%2Ffichier', '/%2561dmin/budget/export/fichier', '/admin//budget/export/fichier', '/admin/./budget/reservations',
];
const ECRITURES_BUDGET = ['/admin/budget/enregistrer', '/admin/budget/annuler', '/ADMIN/budget/enregistrer', '/admin/./budget/enregistrer', '/%2561dmin/budget/enregistrer', '/admin%2Fbudget%2Fenregistrer', '/admin/budget/enregistrer/', '//admin/budget/annuler'];
// MB1 : import (fichier envoyé en « multipart ») et formulaires (À classer, Règles, annuler un import)
const RELEVE = '!Type:Bank\r\nD01/11/2026\r\nT-1.00\r\nPCARTE 01/11 ESSAI DE SECURITE TOKYO\r\n^\r\n';
const CORPS_FICHIER = `--frontiere\r\nContent-Disposition: form-data; name="fichier"; filename="essai.qif"\r\nContent-Type: text/plain\r\n\r\n${RELEVE}\r\n--frontiere--\r\n`;
const IMPORTS_BUDGET = ['/admin/budget/import/apercu', '/admin/budget/import/enregistrer', '/ADMIN/budget/import/enregistrer', '/admin/budget/./import/enregistrer', '/%2561dmin/budget/import/apercu'];
const FORMULAIRES_BUDGET = [
  ['/admin/budget/a-classer', 'action=classer&id=1&valeur=exclu&portee=tout'],
  ['/admin/budget/regles', 'action=supprimer&id=1'],
  ['/admin/budget/import/annuler', 'id=1'],
  ['/admin/budget/lignes/1', 'action=supprimer'],
  ['/admin/budget/reservations', 'action=supprimer&id=1'],
  ['/admin/budget/reservations', 'action=payee&id=1'],
  ['/admin/budget/reservations', 'action=ajouter&plateforme=AUTRE&montant=1&devise=EUR&categorie=vie&pays=JP'],
];
const corpsSaisie = JSON.stringify({ cle_envoi: '00000000-0000-4000-8000-000000000000', montant: '1', devise: 'EUR', categorie: 'vie', date: '2026-01-01', pays: 'voyage' });

// Une session de lecteur : en local, un vrai cookie signé pour le lecteur fictif 9001 du faux voyage (seed/budget-test.sh),
// avec le secret de .dev.vars ; en ligne, seulement si on le fournit (COOKIE_LECTEUR).
async function cookieLecteurLocal() {
  const vars = fs.readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8');
  const secret = vars.match(/^BETTER_AUTH_SECRET\s*=\s*"?([^"\n]+?)"?\s*$/m)?.[1];
  if (!secret) return null;
  const valeur = `9001.${Date.now() + 3_600_000}`;
  const cle = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(`lecteurs|${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = Buffer.from(await webcrypto.subtle.sign('HMAC', cle, new TextEncoder().encode(valeur))).toString('base64url');
  return `${valeur}.${signature}`;
}
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE);
const lecteur = process.env.COOKIE_LECTEUR ?? (local ? await cookieLecteurLocal() : null);

const contextes = [
  { nom: 'sans connexion', cookie: null },
  { nom: 'faux cookie de connexion', cookie: 'better-auth.session_token=faux.faux; __Secure-better-auth.session_token=faux.faux' },
];
if (lecteur) {
  // La session de lecteur doit être VALIDE, sinon l'essai ne prouve rien : elle ouvre l'accueil du carnet privé
  const accueilLecteur = await brut('GET', '/', { entetes: { Cookie: `carnet_lecteur=${lecteur}` } });
  const prive = accueil.status === 303;
  verifier(!prive || accueilLecteur.statut === 200, `session de lecteur valide (accueil du carnet → ${accueilLecteur.statut}${prive ? ', attendu : 200' : ', carnet ouvert : validité non vérifiable'})`);
  contextes.push({ nom: 'session de lecteur', cookie: `carnet_lecteur=${lecteur}` });
} else {
  console.log('⚠️  Pas de session de lecteur fournie (COOKIE_LECTEUR=…) : essais « session de lecteur » du budget SAUTÉS. Avant une mise en ligne du budget, les faire aussi en ligne.');
}

// Refusé : une erreur 4xx, ou une redirection qui mène à la page de connexion (et nulle part ailleurs)
const refuse = (r) => (r.statut >= 400 && r.statut < 500) || (r.statut >= 300 && r.statut < 400 && (r.entetes.location ?? '').replace(BASE, '') === '/admin/connexion');
const sansCache = (r) => r.entetes['cache-control'] === 'private, no-store';
for (const { nom, cookie } of contextes) {
  const entetes = cookie ? { Cookie: cookie } : {};
  for (const chemin of PAGES_BUDGET) {
    const r = await brut('GET', chemin, { entetes });
    verifier(r.statut === 303 && (r.entetes.location ?? '').endsWith('/admin/connexion') && sansCache(r), `budget, ${nom} : GET ${chemin} → ${r.statut} ${r.entetes['cache-control'] ?? ''} (attendu : 303 vers /admin/connexion, private, no-store)`);
  }
  for (const chemin of PIEGES_BUDGET) {
    const r = await brut('GET', chemin, { entetes });
    verifier(refuse(r) && !r.texte.includes('€'), `budget, ${nom} : GET ${chemin} → ${r.statut} (attendu : refusé)`);
  }
  for (const chemin of ECRITURES_BUDGET) {
    const r = await brut('POST', chemin, { entetes: { ...entetes, Origin: BASE, Accept: 'application/json', 'Content-Type': 'application/json' }, corps: corpsSaisie });
    verifier(refuse(r), `budget, ${nom} : POST ${chemin} → ${r.statut} (attendu : refusé)`);
  }
  for (const chemin of IMPORTS_BUDGET) {
    const r = await brut('POST', chemin, { entetes: { ...entetes, Origin: BASE, Accept: 'application/json', 'Content-Type': 'multipart/form-data; boundary=frontiere' }, corps: CORPS_FICHIER });
    verifier(refuse(r), `budget, ${nom} : POST ${chemin} (fichier) → ${r.statut} (attendu : refusé)`);
  }
  // Formulaires (carte d'une ligne, À classer, règles, annuler un import) : rien ne doit se faire sans le propriétaire
  for (const [chemin, corps] of FORMULAIRES_BUDGET) {
    const r = await brut('POST', chemin, { entetes: { ...entetes, Origin: BASE, 'Content-Type': 'application/x-www-form-urlencoded' }, corps });
    verifier(refuse(r), `budget, ${nom} : POST ${chemin} (formulaire) → ${r.statut} (attendu : refusé)`);
  }
}
// Le correctif MB0 : la redirection de /admin vers la connexion n'est jamais gardée en cache
const redirectionAdmin = await brut('GET', '/admin');
verifier(sansCache(redirectionAdmin), `GET /admin sans connexion : Cache-Control « ${redirectionAdmin.entetes['cache-control'] ?? 'absent'} » (attendu : private, no-store)`);

// MB3 : le service worker et le formulaire hors ligne sont publics (fichiers statiques, sans session ni redirection, sinon
// le service worker ne s'installe pas) ; ils ne contiennent AUCUNE donnée : ni montant, ni nom de pays, ni appel au serveur.
const sw = await brut('GET', '/sw-admin.js');
verifier(sw.statut === 200 && /javascript/.test(sw.entetes['content-type'] ?? '') && !/\.put\(/.test(sw.texte), `GET /sw-admin.js → ${sw.statut} ${sw.entetes['content-type'] ?? ''} (attendu : 200, JavaScript, sans cache.put)`);
const horsLigne = await brut('GET', '/hors-ligne/saisie'); // sans « .html » : c'est l'adresse que garde le service worker
verifier(horsLigne.statut === 200 && !/\d[\d\s]*(,\d{2})?\s?€|Japon|Corée|fetch\(/.test(horsLigne.texte), `GET /hors-ligne/saisie → ${horsLigne.statut} (attendu : 200, formulaire vide, sans montant, pays ni appel au serveur)`);

// ---------- Accès payant (Stripe) ----------
// Le webhook est public, mais refuse tout appel sans signature valide (aucune lecture en base, aucun accès ouvert).
// Corps : un « paiement terminé » plausible ; si la protection sautait, il ouvrirait un accès à une adresse d'essai.
const fauxPaiement = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_test_essaiSecurite000001', object: 'checkout.session', mode: 'payment', payment_status: 'paid', currency: 'eur', amount_total: 100, metadata: { carnet: 'acces-lecteur', prenom: 'Essai', email: 'essai-securite@example.com' } } } });
const maintenantS = Math.floor(Date.now() / 1000);
const signaturesFausses = [
  ['sans signature', {}],
  ['signature inventée', { 'Stripe-Signature': `t=${maintenantS},v1=${'0'.repeat(64)}` }],
  ['signature ancienne (rejeu)', { 'Stripe-Signature': `t=${maintenantS - 3600},v1=${'a'.repeat(64)}` }],
  ['en-tête mal formé', { 'Stripe-Signature': 'n-importe-quoi' }],
];
for (const [nom, entetes] of signaturesFausses) {
  const r = await fetch(`${BASE}/api/stripe/webhook`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', ...entetes }, body: fauxPaiement });
  verifier(r.status === 400, `webhook Stripe (${nom}) : POST /api/stripe/webhook → ${r.status} (attendu : 400)`);
}
// La page de retour de Stripe n'ouvre jamais le carnet pour une session inventée (aucun cookie de lecteur posé)
for (const session of ['cs_test_inventee00000000001', 'cs_live_inventee00000000001', 'pas-une-session']) {
  const r = await fetch(`${BASE}/acces/merci?session=${session}`, { redirect: 'manual' });
  verifier(!(r.headers.get('set-cookie') ?? '').includes('carnet_lecteur'), `GET /acces/merci?session=${session} → ${r.status}, aucun cookie de lecteur`);
}

console.log(echecs === 0 ? '\nAdministration, budget, adresses de connexion, paiement (et carnet privé) bien protégés.' : `\n${echecs} vérification(s) en échec : NE PAS METTRE EN LIGNE.`);
process.exit(echecs === 0 ? 0 : 1);
