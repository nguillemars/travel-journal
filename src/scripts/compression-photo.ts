// Préparation d'une photo DANS LE NAVIGATEUR, avant l'envoi (Q30, Q52) :
//   - lecture avec la bonne orientation (photos prises en portrait) ;
//   - grande version 2 560 px et miniature 800 px ;
//   - réencodage en WebP (ou JPEG si le navigateur ne sait pas produire du WebP, cas de certains Safari).
// Le réencodage efface les métadonnées : position GPS, modèle de téléphone… rien ne part avec la photo.
import { dimensionsReduites, TAILLE_GRANDE, TAILLE_MINIATURE, type PhotoPreparee } from '../lib/photos';

const DELAI_ENVOI = 2 * 60 * 1000; // au-delà de 2 minutes sans réponse, on abandonne cet envoi (réseau figé)

// Erreur « attendue », dont le message (en français) peut être montré tel quel au propriétaire
export class ErreurPhoto extends Error {}

// Lit la photo en respectant son orientation. Si le navigateur ne connaît pas l'option (ancien Safari),
// on relit sans elle : les navigateurs récents appliquent de toute façon l'orientation par défaut.
async function lire(fichier: Blob) {
  try {
    return await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  } catch (erreur) {
    if (erreur instanceof TypeError) {
      try {
        return await createImageBitmap(fichier);
      } catch {
        /* illisible : message ci-dessous */
      }
    }
    throw new ErreurPhoto('Photo illisible par le navigateur (format non pris en charge ?).');
  }
}

// Dessine l'image à la taille voulue, l'encode, puis vide aussitôt le canevas : sur iPhone, la mémoire
// réservée aux canevas est limitée, et des canevas oubliés finissent par faire échouer les photos suivantes.
async function encoder(image: ImageBitmap, largeur: number, hauteur: number, qualite: number, typeImpose?: string) {
  const canevas = document.createElement('canvas');
  canevas.width = largeur;
  canevas.height = hauteur;
  try {
    const contexte = canevas.getContext('2d');
    if (!contexte) throw new ErreurPhoto('Mémoire du téléphone saturée : réessaie, ou envoie moins de photos à la fois.');
    contexte.imageSmoothingQuality = 'high';
    contexte.drawImage(image, 0, 0, largeur, hauteur);
    const versBlob = (type: string) => new Promise<Blob | null>((resolve) => canevas.toBlob(resolve, type, qualite));
    // WebP si possible ; sinon (le navigateur renvoie alors du PNG), JPEG haute qualité
    let blob = typeImpose ? await versBlob(typeImpose) : await versBlob('image/webp');
    if (!typeImpose && blob?.type !== 'image/webp') blob = await versBlob('image/jpeg');
    if (!blob) throw new ErreurPhoto('Mémoire du téléphone saturée : réessaie, ou envoie moins de photos à la fois.');
    return blob;
  } finally {
    canevas.width = 0; // libère la mémoire du canevas immédiatement
    canevas.height = 0;
  }
}

// « fichier » : la photo choisie, ou la même relue depuis la file d'envoi du téléphone (Q75)
export async function preparerPhoto(fichier: Blob): Promise<PhotoPreparee> {
  const image = await lire(fichier);
  try {
    const g = dimensionsReduites(image.width, image.height, TAILLE_GRANDE);
    const grande = await encoder(image, g.largeur, g.hauteur, 0.9);
    const m = dimensionsReduites(image.width, image.height, TAILLE_MINIATURE);
    const miniature = await encoder(image, m.largeur, m.hauteur, 0.8, grande.type); // même format que la grande
    return { grande, miniature, largeur: g.largeur, hauteur: g.hauteur };
  } finally {
    image.close(); // libère la photo décodée (plusieurs dizaines de Mo pour une photo de téléphone)
  }
}

// « reseau » : coupure, délai dépassé, envoi interrompu → à réessayer plus tard ; « serveur » : panne du serveur (5xx)
// ou réponse illisible → à réessayer aussi, mais compté (src/lib/photos.ts, issueDeLEnvoi) (Q75)
export type ReponseEnvoi = { ok: true; id: number } | { ok: false; erreur: string; sessionExpiree?: boolean; reseau?: boolean; serveur?: boolean };

// Envoi avec suivi de la progression (fetch ne sait pas suivre l'envoi : on utilise XMLHttpRequest)
// « cleEnvoi » : la clé de la photo dans la file du téléphone (Q75), pour que le serveur ne l'enregistre jamais deux fois
export function envoyerPhoto(url: string, photo: PhotoPreparee, progression: (fraction: number) => void, cleEnvoi?: string) {
  const donnees = new FormData();
  if (cleEnvoi) donnees.append('cle_envoi', cleEnvoi);
  const extension = photo.grande.type === 'image/webp' ? 'webp' : 'jpg';
  donnees.append('grande', photo.grande, `grande.${extension}`);
  donnees.append('miniature', photo.miniature, `miniature.${extension}`);
  donnees.append('largeur', String(photo.largeur));
  donnees.append('hauteur', String(photo.hauteur));

  return new Promise<ReponseEnvoi>((resolve) => {
    const requete = new XMLHttpRequest();
    requete.open('POST', url);
    requete.setRequestHeader('Accept', 'application/json'); // le serveur répond en JSON, même « session expirée »
    requete.timeout = DELAI_ENVOI;
    requete.upload.onprogress = (ev) => ev.lengthComputable && progression(ev.loaded / ev.total);
    requete.onload = () => {
      try {
        const reponse = JSON.parse(requete.responseText);
        // Panne passagère du serveur (5xx) : on réessaiera, comme pour une coupure de réseau
        resolve(!reponse.ok && requete.status >= 500 ? { ...reponse, serveur: true } : reponse);
      } catch {
        resolve({ ok: false, erreur: `Réponse inattendue du serveur (${requete.status}).`, serveur: true });
      }
    };
    requete.onerror = () => resolve({ ok: false, erreur: 'Pas de réseau.', reseau: true });
    requete.ontimeout = () => resolve({ ok: false, erreur: 'Envoi trop long (réseau lent ?).', reseau: true });
    requete.onabort = () => resolve({ ok: false, erreur: 'Envoi interrompu.', reseau: true });
    requete.send(donnees);
  });
}
