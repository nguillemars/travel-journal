// Copies des photos dans le cache de Cloudflare (M5, 22/11) : réglage commun à l'envoi des photos
// (src/pages/photos/[...cle].ts) et à leur suppression (ecritures-photos.ts, ecritures-etapes.ts).
import { env } from 'cloudflare:workers';

// Durée de vie d'une copie dans le cache Cloudflare : une journée. Ainsi, une photo SUPPRIMÉE par le propriétaire
// (par exemple parce qu'elle montre un lieu) cesse d'être visible partout au bout de 24 h au plus. Le navigateur
// du visiteur, lui, peut garder sa propre copie plus longtemps (il n'est pas partagé).
export const DUREE_CACHE_CLOUDFLARE = 24 * 60 * 60; // en secondes

// L'adresse sous laquelle une photo est rangée dans le cache (sans paramètres)
export const adresseEnCache = (origine: string, cle: string) => new Request(`${origine}/photos/${cle}`);

// À la suppression : efface la copie du centre Cloudflare qui traite la demande (le plus proche du propriétaire),
// pour qu'il voie tout de suite que la photo a disparu. Les autres centres l'oublient au bout de DUREE_CACHE_CLOUDFLARE.
// Le cache du centre Cloudflare (caches.default). Les deux dictionnaires de types (Workers et navigateur) décrivent
// « caches » ; celui du navigateur l'emporte et ignore « default » : on le précise ici, une seule fois.
export const cacheCloudflare = () => (caches as CacheStorage & { default: Cache }).default;

export async function oublierEnCache(cles: string[]) {
  const origine = env.BETTER_AUTH_URL; // l'adresse du site (https://exemple.com en ligne, http://localhost:4321 sur le Mac)
  await Promise.all(cles.map((cle) => cacheCloudflare().delete(adresseEnCache(origine, cle)))).catch((erreur) =>
    console.error('Cache : copies non effacées (elles expirent seules en 24 h)', cles, erreur),
  );
}
