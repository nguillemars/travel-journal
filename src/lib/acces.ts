// Qui peut voir quoi : quelles pages exigent d'être connecté, et que répondre sinon (testé dans acces.test.ts).
//
// On raisonne sur le MODÈLE de la page qu'Astro a choisie (ex. « /admin/etapes/[id] »), jamais sur le chemin
// brut de la requête. Faille corrigée le 20/11 : le contrôle lisait le chemin brut (« /%61dmin »), alors
// qu'Astro choisit la page sur le chemin décodé (« /admin ») ; un chemin encodé ouvrait l'administration.
export const PAGE_CONNEXION = '/admin/connexion';

// Toutes les pages d'administration, connexion comprise (jamais gardées en cache)
export const estPageAdmin = (modeleDeRoute: string) => modeleDeRoute === '/admin' || modeleDeRoute.startsWith('/admin/');

// Celles qui exigent d'être connecté : toutes, sauf la page de connexion elle-même
export const exigeConnexion = (modeleDeRoute: string) => estPageAdmin(modeleDeRoute) && modeleDeRoute !== PAGE_CONNEXION;

// Aucune page d'administration (budget compris) ne reste dans un cache : ni celui du téléphone, ni un cache partagé
export const CACHE_ADMIN = 'private, no-store';

// Réponse quand personne n'est connecté. Un script (envoi de photo, saisie du budget) attend du JSON : une redirection lui
// serait incompréhensible, on lui dit « session expirée » et la page peut l'afficher. Une page, elle, retourne à la connexion.
// Jamais gardée en cache non plus (correctif MB0 : la redirection partait sans Cache-Control, vu le 27/11).
export function refusSansSession(entetes: Headers) {
  if (entetes.get('Accept')?.includes('application/json')) {
    return Response.json({ ok: false, sessionExpiree: true, erreur: 'Ta session a expiré : reconnecte-toi.' }, { status: 401, headers: { 'Cache-Control': CACHE_ADMIN } });
  }
  return new Response(null, { status: 303, headers: { Location: PAGE_CONNEXION, 'Cache-Control': CACHE_ADMIN } });
}

// ---------- Carnet privé (accès des lecteurs, Q77 à Q81) ----------
// Les pages réservées aux lecteurs acceptés (et au propriétaire) quand le carnet est privé : accueil, pages d'étape,
// photos (sinon une photo dont on connaît l'adresse resterait visible). L'adresse de l'ancien journal de bord reste publique :
// (redirection propre à l’instance de l’auteur, absente ici).
export const ROUTE_PHOTOS = '/photos/[...cle]';
const PAGES_PRIVEES = ['/', '/etapes/[slug]', ROUTE_PHOTOS];
export const estPagePrivee = (modeleDeRoute: string) => PAGES_PRIVEES.includes(modeleDeRoute);

export const PAGE_ACCES = '/acces'; // demande d'accès (prénom + adresse e-mail)
export const COOKIE_LECTEUR = 'carnet_lecteur'; // accès d'un lecteur, signé, valable 120 jours

// Réglage CARNET_PRIVE (wrangler.jsonc, Q81) : « oui » rend le carnet privé ; toute autre valeur le laisse ouvert
export const carnetPrive = (reglage: string | undefined) => reglage === 'oui';
