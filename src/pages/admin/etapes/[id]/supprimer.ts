// Suppression d'une étape (formulaire de confirmation du tableau de bord). Page protégée par le middleware.
import type { APIRoute } from 'astro';
import { supprimerEtape } from '../../../../db/ecritures-etapes';
import { refusSansSession } from '../../../../lib/acces';
import { lireIdentifiant } from '../../../../lib/identifiants';

export const POST: APIRoute = async ({ params, request, redirect, locals }) => {
  // Deuxième verrou (en plus du middleware) : sans propriétaire connecté, vers la connexion
  if (!locals.proprietaire) return refusSansSession(request.headers);
  // Adresse bricolée (« abc », « 1.5 »…) : même réponse qu'une étape inexistante
  const id = lireIdentifiant(params.id);
  if (id === null) return redirect('/admin?erreur=introuvable', 303);

  const resultat = await supprimerEtape(id);
  // On revient au tableau de bord avec un message (étape supprimée, ou raison du refus)
  if (resultat.ok) return redirect(`/admin?supprimee=${encodeURIComponent(resultat.ville)}`, 303);
  return redirect(`/admin?erreur=${resultat.raison}`, 303);
};
