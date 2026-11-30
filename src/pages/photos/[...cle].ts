// Sert une photo stockée dans R2. Exemple : /photos/etapes/seoul/test.jpg
// lit l'objet « etapes/seoul/test.jpg » dans le bucket R2.
//
// Cache de Cloudflare (M5, 22/11) : les photos sont rangées en Europe de l'Ouest ; depuis le Japon, chaque photo
// faisait l'aller-retour (environ 1 s avant le premier octet, 3 s pour une grande photo). Désormais, la première
// demande garde une copie dans le centre Cloudflare le plus proche du visiteur (Tokyo, Paris…) ; les suivantes
// en repartent directement. Copie valable une journée seulement (DUREE_CACHE_CLOUDFLARE) : une photo supprimée par le
// propriétaire cesse d'être visible partout au bout de 24 h au plus (voir src/db/cache-photos.ts).
import type { APIRoute } from 'astro';
import { env, waitUntil } from 'cloudflare:workers';
import { adresseEnCache, cacheCloudflare, DUREE_CACHE_CLOUDFLARE } from '../../db/cache-photos';

export const GET: APIRoute = async ({ params, request }) => {
  const cle = params.cle;
  if (!cle) return new Response('Photo introuvable', { status: 404 });

  // La copie en cache est rangée sous l'adresse de la photo, sans paramètres (« ?… » ne crée pas de doublon)
  const url = new URL(request.url);
  const cleCache = adresseEnCache(url.origin, cle);
  const cache = cacheCloudflare();
  const enCache = await cache.match(cleCache);
  if (enCache) {
    // Copie modifiable : le middleware ajoute ensuite ses propres en-têtes (noindex…)
    const reponse = new Response(enCache.body, enCache);
    // La copie en cache vit une journée chez Cloudflare ; le navigateur du visiteur, lui, peut garder la sienne un an
    reponse.headers.set('cache-control', 'public, max-age=31536000, immutable');
    reponse.headers.set('X-Carnet-Cache', 'HIT'); // trouvée près du visiteur (utile pour vérifier)
    return reponse;
  }

  const objet = await env.PHOTOS.get(cle);
  if (!objet) return new Response('Photo introuvable', { status: 404 });

  const entetes = new Headers();
  objet.writeHttpMetadata(entetes); // reprend le type (image/jpeg…) enregistré à l'envoi
  entetes.set('etag', objet.httpEtag);
  // Le navigateur ne doit jamais « deviner » un autre type que celui enregistré (protection classique)
  entetes.set('X-Content-Type-Options', 'nosniff');
  // Une photo ne change jamais à la même adresse : le navigateur du visiteur peut garder la sienne un an
  entetes.set('cache-control', 'public, max-age=31536000, immutable');

  const reponse = new Response(objet.body, { headers: entetes });
  // Copie gardée en cache en parallèle de l'envoi au visiteur (sans le faire attendre), valable une journée
  const copie = reponse.clone();
  copie.headers.set('cache-control', `public, max-age=${DUREE_CACHE_CLOUDFLARE}`);
  waitUntil(cache.put(cleCache, copie));
  reponse.headers.set('X-Carnet-Cache', 'MISS'); // allée la chercher en Europe
  return reponse;
};
