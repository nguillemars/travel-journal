// Écritures sur les photos d'une étape (stockage R2 + base) : ajouter une photo, en supprimer une.
import { env } from 'cloudflare:workers';
import { and, eq, ne, sql } from 'drizzle-orm';
import { clesASupprimer, clesDesPhotos, clesPhoto, typeDeLExtension, type ExtensionPhoto, type PhotoPreparee } from '../lib/photos';
import { db } from '.';
import { oublierEnCache } from './cache-photos';
import { etapes, photos } from './schema';

// cleEnvoi : la clé de la photo dans la file du téléphone (Q75), pour ne jamais l'enregistrer deux fois
export type PhotoAEnregistrer = PhotoPreparee & { extension: ExtensionPhoto; cleEnvoi: string | null };
export type ResultatAjoutPhoto = { ok: true; id: number } | { ok: false; raison: 'etape-introuvable' };
export type ResultatSuppressionPhoto = { ok: true } | { ok: false; raison: 'photo-introuvable' };

// Ajoute une photo à la fin de l'étape : d'abord les deux fichiers dans R2, puis la ligne dans la base.
export async function ajouterPhoto(etapeId: number, photo: PhotoAEnregistrer): Promise<ResultatAjoutPhoto> {
  const [etape] = await db.select({ slug: etapes.slug, estDepart: etapes.estDepart, retourDe: etapes.retourDe }).from(etapes).where(eq(etapes.id, etapeId));
  // Le départ n'a pas de photos ; un retour (Q73) non plus : elles vont sur le lieu d'origine
  if (!etape || etape.estDepart || etape.retourDe) return { ok: false, raison: 'etape-introuvable' };

  // Déjà reçue (réponse perdue en route, deux onglets ouverts…) : on répond « arrivée », sans la reposer
  const dejaRecue = async () =>
    photo.cleEnvoi ? (await db.select({ id: photos.id }).from(photos).where(and(eq(photos.cleEnvoi, photo.cleEnvoi), eq(photos.etapeId, etapeId))))[0] : undefined;
  const existante = await dejaRecue();
  if (existante) return { ok: true, id: existante.id };

  const cles = clesPhoto(etape.slug, crypto.randomUUID(), photo.extension);
  const options = { httpMetadata: { contentType: typeDeLExtension(photo.extension) } };
  // L'un après l'autre : si la miniature échoue, on retire la grande (pas de fichier orphelin)
  await env.PHOTOS.put(cles.grande, await photo.grande.arrayBuffer(), options);
  try {
    await env.PHOTOS.put(cles.miniature, await photo.miniature.arrayBuffer(), options);
    // Position : à la suite des photos déjà là (l'ordre d'arrivée est l'ordre d'affichage, Q55).
    // Calculée PAR la base dans la même instruction que l'ajout : deux envois simultanés ne peuvent pas obtenir la même.
    const [creee] = await db
      .insert(photos)
      .values({
        etapeId,
        cleR2: cles.grande,
        cleMiniature: cles.miniature,
        largeur: photo.largeur,
        hauteur: photo.hauteur,
        cleEnvoi: photo.cleEnvoi,
        position: sql`(select coalesce(max(${photos.position}), -1) + 1 from ${photos} where ${photos.etapeId} = ${etapeId})`,
      })
      .returning({ id: photos.id });
    return { ok: true, id: creee.id };
  } catch (erreur) {
    // Miniature refusée, ou base qui refuse (étape supprimée entre-temps…) : on retire les fichiers déjà posés
    await env.PHOTOS.delete([cles.grande, cles.miniature]).catch(() => {});
    // Même photo arrivée au même instant par un autre envoi (clé déjà prise) : c'est l'autre qui compte.
    // (On vérifie toujours : Drizzle enveloppe l'erreur de la base, son texte ne dit pas forcément « UNIQUE ».)
    const autre = await dejaRecue().catch(() => undefined);
    if (autre) return { ok: true, id: autre.id };
    throw erreur;
  }
}

// Supprime une photo : la ligne d'abord, puis ses fichiers (sauf s'ils servent encore ailleurs, cas des photos de test).
export async function supprimerPhoto(etapeId: number, photoId: number): Promise<ResultatSuppressionPhoto> {
  const [photo] = await db.select().from(photos).where(and(eq(photos.id, photoId), eq(photos.etapeId, etapeId)));
  if (!photo) return { ok: false, raison: 'photo-introuvable' };
  const autres = await db.select({ cleR2: photos.cleR2, cleMiniature: photos.cleMiniature }).from(photos).where(ne(photos.id, photoId));

  await db.delete(photos).where(eq(photos.id, photoId));

  const aEffacer = clesASupprimer(clesDesPhotos([photo]), clesDesPhotos(autres));
  if (aEffacer.length > 0) {
    await env.PHOTOS.delete(aEffacer).catch((erreur) => console.error('Photo : fichiers R2 non effacés (orphelins, sans gravité)', aEffacer, erreur));
    await oublierEnCache(aEffacer); // et la copie du cache Cloudflare le plus proche (les autres expirent en 24 h)
  }
  return { ok: true };
}
