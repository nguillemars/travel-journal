// Suppression d'une photo (bouton sur la page de l'étape). Page protégée par le middleware.
// Le script de la page l'appelle en arrière-plan et attend du JSON : la page ne se recharge pas,
// et une file d'envoi en cours continue. Sans script, on redirige vers la page de l'étape.
import type { APIRoute } from 'astro';
import { supprimerPhoto } from '../../../../../../db/ecritures-photos';
import { refusSansSession } from '../../../../../../lib/acces';
import { lireIdentifiant } from '../../../../../../lib/identifiants';

export const POST: APIRoute = async ({ params, request, redirect, locals }) => {
  // Deuxième verrou (en plus du middleware) : sans propriétaire connecté, refus
  if (!locals.proprietaire) return refusSansSession(request.headers);
  const etapeId = lireIdentifiant(params.id);
  const photoId = lireIdentifiant(params.photoId);
  const resultat = etapeId !== null && photoId !== null ? await supprimerPhoto(etapeId, photoId) : ({ ok: false } as const);

  if (request.headers.get('Accept')?.includes('application/json')) {
    return Response.json(resultat.ok ? { ok: true } : { ok: false, erreur: 'Cette photo n’existe pas (ou plus).' }, { status: resultat.ok ? 200 : 404 });
  }
  if (etapeId === null) return redirect('/admin?erreur=introuvable', 303);
  return redirect(`/admin/etapes/${etapeId}?photo=${resultat.ok ? 'supprimee' : 'introuvable'}#photos`, 303);
};
