// Le middleware s'exécute à chaque requête, avant et après la page.
import { defineMiddleware } from 'astro:middleware';
import { env, waitUntil } from 'cloudflare:workers';
import { lecteurDuCookie, noterVisite } from './db/lecteurs';
import { CACHE_ADMIN, carnetPrive, COOKIE_LECTEUR, estPageAdmin, estPagePrivee, exigeConnexion, PAGE_ACCES, refusSansSession, ROUTE_PHOTOS } from './lib/acces';
import { proprietaireConnecte } from './lib/proprietaire';

// L'adresse officielle du carnet (celle de BETTER_AUTH_URL, dans wrangler.jsonc) : toutes les variantes y sont redirigées.
// Lue au moment de rediriger, pas au chargement : un réglage absent ou mal écrit ne fait pas tomber tout le site.
function adresseOfficielle() {
  try {
    return new URL(env.BETTER_AUTH_URL).hostname || null;
  } catch {
    console.error('carnet:adresse-officielle-illisible'); // BETTER_AUTH_URL à corriger dans wrangler.jsonc
    return null;
  }
}

export const onRequest = defineMiddleware(async (contexte, suite) => {
  // Adresse déjà décodée et nettoyée par Astro (« /%61dmin » → « /admin ») : la MÊME que celle qui sert à choisir la page.
  // Ne jamais repartir de contexte.request.url (chemin brut) pour un contrôle d'accès : voir src/lib/acces.ts.
  const url = new URL(contexte.url);

  // 1. Redirection vers l'adresse officielle en HTTPS (en production uniquement : en local, on reste sur http://localhost)
  //    - http://exemple.com/...      → https://exemple.com/...
  //    - www.exemple.com/...         → https://exemple.com/...
  const officielle = import.meta.env.PROD ? adresseOfficielle() : null;
  if (officielle && (url.protocol === 'http:' || url.hostname !== officielle)) {
    url.protocol = 'https:';
    url.hostname = officielle;
    url.port = '';
    // 301 = redirection permanente : navigateurs et liens partagés retiennent la bonne adresse
    return new Response(null, { status: 301, headers: { Location: url.toString() } });
  }

  // 2. Administration : toutes les pages /admin exigent d'être connecté (sauf la page de connexion elle-même).
  //    On se fie au modèle de la page qu'Astro a choisie (ex. « /admin/etapes/[id] »), quel que soit l'encodage du chemin.
  const pageAdmin = estPageAdmin(contexte.routePattern);
  if (exigeConnexion(contexte.routePattern)) {
    const email = await proprietaireConnecte(contexte.request.headers);
    if (!email) return refusSansSession(contexte.request.headers); // JSON « session expirée » pour un script, sinon page de connexion
    contexte.locals.proprietaire = { email };
  }

  // 3. Carnet privé (accès des lecteurs, Q77 à Q81) : accueil, pages d'étape et photos réservés aux lecteurs acceptés
  //    et au propriétaire. Réglage CARNET_PRIVE (wrangler.jsonc) : tant qu'il ne vaut pas « oui », le carnet reste ouvert.
  //    Visites (Q80) : notées dès qu'un lecteur a son accès, carnet privé OU encore ouvert (la famille invitée pendant
  //    la phase ouverte apparaît déjà dans « Visites récentes »). Pas pour chaque photo chargée.
  const pagePrivee = estPagePrivee(contexte.routePattern);
  const photo = contexte.routePattern === ROUTE_PHOTOS;
  const prive = carnetPrive(env.CARNET_PRIVE);
  if (pagePrivee && (prive || !photo)) {
    const cookieLecteur = contexte.cookies.get(COOKIE_LECTEUR)?.value;
    const lecteur = cookieLecteur ? await lecteurDuCookie(cookieLecteur) : null;
    // Notée en parallèle, sans faire attendre la page
    if (lecteur && !photo) waitUntil(noterVisite(lecteur).catch((erreur) => console.error('Visite non notée', erreur)));
    if (prive && !lecteur) {
      // Le propriétaire (connecté à l'administration) voit toujours le carnet. On ne consulte sa session que s'il a un
      // cookie de connexion : un visiteur inconnu ne coûte qu'une lecture rapide de ses cookies.
      const aUnCookieDeConnexion = (contexte.request.headers.get('cookie') ?? '').includes('better-auth');
      if (!aUnCookieDeConnexion || !(await proprietaireConnecte(contexte.request.headers))) {
        return photo ? new Response('Carnet privé', { status: 401 }) : contexte.redirect(PAGE_ACCES, 303);
      }
    }
  }

  const reponse = await suite();

  // Les pages d'administration (budget compris) ne doivent jamais être gardées en cache, ni par le navigateur ni par le réseau
  if (pageAdmin) reponse.headers.set('Cache-Control', CACHE_ADMIN);
  // Toutes les autres pages (carnet, accès) : le navigateur vérifie toujours qu'il a la dernière version
  // (plus de page ancienne gardée en mémoire sur le téléphone) et ne la confie jamais à un cache partagé.
  else if ((reponse.headers.get('content-type') ?? '').startsWith('text/html')) reponse.headers.set('Cache-Control', 'private, no-cache');
  // Photos du carnet privé : gardées par le navigateur du lecteur seulement
  if (photo && prive && reponse.ok) reponse.headers.set('Cache-Control', 'private, max-age=31536000, immutable');

  // 4. Demander aux moteurs de recherche de ne pas indexer le carnet (le lien reste privé)
  reponse.headers.set('X-Robots-Tag', 'noindex, nofollow');

  // 5. HSTS : le navigateur retient pendant un an qu'il doit toujours utiliser https pour ce site
  if (import.meta.env.PROD) {
    reponse.headers.set('Strict-Transport-Security', 'max-age=31536000');
  }

  return reponse;
});
