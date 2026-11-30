// Réception d'UNE photo (déjà compressée par le téléphone) pour une étape. Page protégée par le middleware.
// Le navigateur envoie les photos une par une : un échec n'annule pas les autres (spec §6).
// Réponse en JSON, lue par la file d'envoi du téléphone (src/scripts/file-envoi.ts : progression, reprise).
import type { APIRoute } from 'astro';
import { ajouterPhoto } from '../../../../../db/ecritures-photos';
import { refusSansSession } from '../../../../../lib/acces';
import { lireIdentifiant } from '../../../../../lib/identifiants';
import { cleEnvoiValide, verifierEnvoiPhoto } from '../../../../../lib/photos';

const repondre = (statut: number, corps: object) => Response.json(corps, { status: statut });

export const POST: APIRoute = async ({ params, request, locals }) => {
  // Deuxième verrou (en plus du middleware) : sans propriétaire connecté, refus
  if (!locals.proprietaire) return refusSansSession(request.headers);
  const etapeId = lireIdentifiant(params.id);
  if (etapeId === null) return repondre(404, { ok: false, erreur: 'Étape introuvable.' });

  const formulaire = await request.formData().catch(() => null);
  const grande = formulaire?.get('grande');
  const miniature = formulaire?.get('miniature');
  if (!formulaire || !(grande instanceof File) || !(miniature instanceof File)) return repondre(400, { ok: false, erreur: 'Photo manquante.' });

  const largeur = Number(formulaire.get('largeur'));
  const hauteur = Number(formulaire.get('hauteur'));
  const verification = verifierEnvoiPhoto({ typeGrande: grande.type, poidsGrande: grande.size, typeMiniature: miniature.type, poidsMiniature: miniature.size, largeur, hauteur });
  if (!verification.ok) return repondre(400, { ok: false, erreur: verification.erreur });

  // Clé de la photo dans la file du téléphone (Q75) : facultative, ignorée si elle n'a pas la forme attendue
  const cle = String(formulaire.get('cle_envoi') ?? '');
  const resultat = await ajouterPhoto(etapeId, { grande, miniature, largeur, hauteur, extension: verification.extension, cleEnvoi: cleEnvoiValide(cle) ? cle : null });
  return resultat.ok ? repondre(201, { ok: true, id: resultat.id }) : repondre(404, { ok: false, erreur: 'Étape introuvable.' });
};
