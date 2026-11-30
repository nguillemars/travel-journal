// Écritures sur les étapes depuis l'administration (base + stockage des photos) :
// créer, modifier, supprimer une étape ; revenir à un lieu déjà visité (Q73) ; modifier la date du départ.
import { env } from 'cloudflare:workers';
import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { creerSlug, type FicheEtape, type FicheRetour } from '../lib/fiche-etape';
import { clesASupprimer, clesDesPhotos } from '../lib/photos';
import { db } from '.';
import { oublierEnCache } from './cache-photos';
import { etapes, photos } from './schema';

// Les raisons d'un refus ; le tableau de bord associe un message à chacune (le compilateur vérifie qu'aucune n'est oubliée)
export type RaisonRefus =
  | 'introuvable' // l'étape n'existe pas (ou plus)
  | 'depart-protege' // on a tenté de supprimer le départ
  | 'depart-date-seulement' // on a tenté de modifier autre chose que la date du départ
  | 'retour-impossible'; // retour vers une étape qui n'est pas un lieu d'origine (départ, autre retour, introuvable)

// Résultat commun aux opérations : réussite (avec la ville, pour le message) ou refus motivé
export type ResultatEtape = { ok: true; id: number; ville: string } | { ok: false; raison: RaisonRefus };

const estConflitDAdresse = (erreur: unknown) => String(erreur).includes('UNIQUE');

// Crée une étape. Le titre est la ville (Q51) ; l'adresse de la page est tirée de la ville, unique.
// Si deux créations arrivent en même temps (double toucher sur « Publier »), elles peuvent viser la même adresse :
// la base refuse la seconde (contrainte UNIQUE) et on réessaie avec l'adresse suivante (-2, -3…).
export async function creerEtape(fiche: FicheEtape): Promise<ResultatEtape> {
  const id = await insererAvecAdresseUnique(fiche.ville, (slug) => ({ ...fiche, slug, titre: fiche.ville, estDepart: false }));
  return { ok: true, id, ville: fiche.ville };
}

// Insère une étape avec une adresse unique tirée du nom (« kanazawa », sinon « kanazawa-2 »…), en réessayant si
// une autre création a pris la même adresse au même instant.
async function insererAvecAdresseUnique(nom: string, ligne: (slug: string) => typeof etapes.$inferInsert) {
  for (let essai = 0; essai < 3; essai++) {
    const existants = await db.select({ slug: etapes.slug }).from(etapes);
    try {
      const [cree] = await db.insert(etapes).values(ligne(creerSlug(nom, existants.map((e) => e.slug)))).returning({ id: etapes.id });
      return cree.id;
    } catch (erreur) {
      if (!estConflitDAdresse(erreur)) throw erreur;
    }
  }
  throw new Error('Création impossible : adresse déjà prise après 3 essais');
}

// Retour à un lieu déjà visité (Q73) : une ligne de plus, avec sa date et son transport ; le lieu (nom, pays,
// coordonnées, fuseau) est recopié de l'origine, pour que les trajets et les km se calculent comme d'habitude.
// Le récit et les photos restent sur l'origine (une seule page par lieu).
export async function creerRetour(fiche: FicheRetour): Promise<ResultatEtape> {
  const [origine] = await db.select().from(etapes).where(eq(etapes.id, fiche.retourDe));
  if (!origine || origine.estDepart || origine.retourDe) return { ok: false, raison: 'retour-impossible' };
  const { ville, pays, codePays, latitude, longitude, fuseau } = origine;
  const id = await insererAvecAdresseUnique(ville, (slug) => ({
    slug, titre: ville, ville, pays, codePays, latitude, longitude, fuseau,
    dateDebut: fiche.dateDebut, transport: fiche.transport, retourDe: origine.id, estDepart: false,
  }));
  return { ok: true, id, ville };
}

// Modifie un retour : seulement sa date et son transport (le lieu est celui de l'origine)
export async function modifierRetour(id: number, fiche: Omit<FicheRetour, 'retourDe'>): Promise<ResultatEtape> {
  const modifies = await db
    .update(etapes)
    .set({ dateDebut: fiche.dateDebut, transport: fiche.transport, modifieLe: sql`CURRENT_TIMESTAMP` })
    .where(and(eq(etapes.id, id), isNotNull(etapes.retourDe)))
    .returning({ ville: etapes.ville });
  return modifies.length > 0 ? { ok: true, id, ville: modifies[0].ville } : { ok: false, raison: 'introuvable' };
}

// Modifie une étape. Son adresse (slug) ne change pas, même si la ville change : les liens déjà partagés restent bons.
export async function modifierEtape(id: number, fiche: FicheEtape): Promise<ResultatEtape> {
  const [etape] = await db.select({ estDepart: etapes.estDepart, retourDe: etapes.retourDe }).from(etapes).where(eq(etapes.id, id));
  if (!etape) return { ok: false, raison: 'introuvable' };
  if (etape.estDepart) return { ok: false, raison: 'depart-date-seulement' };
  if (etape.retourDe) return { ok: false, raison: 'retour-impossible' }; // un retour se modifie avec modifierRetour
  // Le lieu ET ses retours (Q73) en une seule fois (batch) : les retours suivent le lieu, même nom et même position
  // (sinon les trajets et les km seraient faux). Si l'un échouait, rien ne serait modifié.
  const { ville, pays, codePays, latitude, longitude, fuseau } = fiche;
  const [modifiees] = await db.batch([
    db.update(etapes).set({ ...fiche, titre: ville, modifieLe: sql`CURRENT_TIMESTAMP` }).where(eq(etapes.id, id)).returning({ id: etapes.id }),
    db.update(etapes).set({ ville, titre: ville, pays, codePays, latitude, longitude, fuseau }).where(eq(etapes.retourDe, id)),
  ]);
  // Supprimée entre l'ouverture de la fiche et l'enregistrement : rien n'a été modifié
  return modifiees.length > 0 ? { ok: true, id, ville } : { ok: false, raison: 'introuvable' };
}

// Modifie la date du départ, seule modification permise sur le départ (Q59).
export async function modifierDateDepart(id: number, dateDebut: string): Promise<ResultatEtape> {
  const [etape] = await db.select({ estDepart: etapes.estDepart, ville: etapes.ville }).from(etapes).where(eq(etapes.id, id));
  if (!etape?.estDepart) return { ok: false, raison: 'introuvable' };
  await db.update(etapes).set({ dateDebut, modifieLe: sql`CURRENT_TIMESTAMP` }).where(eq(etapes.id, id));
  return { ok: true, id, ville: etape.ville };
}

// Supprime une étape et ses photos (et ses retours, Q73 : la base les supprime en cascade).
// Le départ est protégé : sans lui, le parcours n'a plus d'origine.
export async function supprimerEtape(id: number): Promise<ResultatEtape> {
  const [etape] = await db.select().from(etapes).where(eq(etapes.id, id));
  if (!etape) return { ok: false, raison: 'introuvable' };
  if (etape.estDepart) return { ok: false, raison: 'depart-protege' };

  const [sesPhotos, autresPhotos] = await Promise.all([
    db.select({ cleR2: photos.cleR2, cleMiniature: photos.cleMiniature }).from(photos).where(eq(photos.etapeId, id)),
    db.select({ cleR2: photos.cleR2, cleMiniature: photos.cleMiniature }).from(photos).where(ne(photos.etapeId, id)),
  ]);

  // 1. La base d'abord : la suppression « en cascade » efface aussi les lignes de ses photos
  await db.delete(etapes).where(eq(etapes.id, id));

  // 2. Puis les fichiers dans R2 (sauf ceux encore utilisés ailleurs). Si cela échouait,
  //    il resterait des fichiers orphelins, invisibles et sans gravité : jamais d'image cassée sur le site.
  // Grandes versions ET miniatures, sauf celles encore utilisées par une autre étape
  const aEffacer = clesASupprimer(clesDesPhotos(sesPhotos), clesDesPhotos(autresPhotos));
  if (aEffacer.length > 0) {
    try {
      await env.PHOTOS.delete(aEffacer);
      await oublierEnCache(aEffacer); // et la copie du cache Cloudflare le plus proche (les autres expirent en 24 h)
    } catch (erreur) {
      // L'étape est déjà supprimée : on le signale dans les journaux, sans afficher d'erreur au propriétaire
      console.error('Suppression : fichiers R2 non effacés (orphelins, sans gravité)', aEffacer, erreur);
    }
  }

  return { ok: true, id, ville: etape.ville };
}
