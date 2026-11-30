// Service worker de l'administration (budget, MB3 : saisie sans réseau ; spec docs/budget/spec-budget.md §6, B4).
// Enregistré avec la portée /admin par src/components/admin/SaisiesEnAttente.astro.
//
// Il ne fait QU'UNE chose : quand une page de l'administration ne peut pas se charger faute de réseau, il affiche à la
// place le formulaire de saisie vide. Règles de sécurité (relues à chaque jalon) :
//  - il ne garde QU'UN fichier : le formulaire vide (public/hors-ligne/saisie.html, servi à /hors-ligne/saisie), sans aucune donnée ;
//  - il ne copie JAMAIS une réponse du réseau dans son cache : les pages de données restent « no-store » ;
//  - il ne touche qu'aux ouvertures de page (GET) : envois, images, appels au serveur passent tels quels.
// Noms partagés avec src/lib/budget/hors-ligne.ts (un test vérifie qu'ils sont identiques).
const CACHE_HORS_LIGNE = 'saisie-hors-ligne-v2';
const FORMULAIRE_HORS_LIGNE = '/hors-ligne/saisie'; // le fichier public/hors-ligne/saisie.html, sans « .html » (pas de redirection)

self.addEventListener('install', (evenement) => {
  evenement.waitUntil(
    caches.open(CACHE_HORS_LIGNE).then((cache) => cache.addAll([new Request(FORMULAIRE_HORS_LIGNE, { cache: 'reload' })])).then(() => self.skipWaiting()),
  );
});

// Une nouvelle version efface les anciens caches (seul le formulaire de cette version reste)
self.addEventListener('activate', (evenement) => {
  evenement.waitUntil(
    caches.keys().then((noms) => Promise.all(noms.filter((nom) => nom !== CACHE_HORS_LIGNE).map((nom) => caches.delete(nom)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (evenement) => {
  const demande = evenement.request;
  if (demande.mode !== 'navigate' || demande.method !== 'GET') return; // tout le reste : le réseau, sans intermédiaire
  if (!new URL(demande.url).pathname.startsWith('/admin')) return;
  // La page demandée au réseau, telle quelle (session, redirections, no-store : rien ne change). Seulement si le
  // réseau ne répond pas : le formulaire vide.
  evenement.respondWith(
    fetch(demande).catch(() => caches.match(FORMULAIRE_HORS_LIGNE, { cacheName: CACHE_HORS_LIGNE }).then((r) => r ?? Response.error())),
  );
});
