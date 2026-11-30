// Budget : « Annuler » juste après une saisie (bandeau de confirmation de l'écran Saisir). Supprime la saisie de cette
// clé d'envoi, jamais une ligne importée. Page protégée par le middleware, et revérifiée ici. Réponses en JSON.
import type { APIRoute } from 'astro';
import { annulerSaisie } from '../../../db/budget';
import { refusSansSession } from '../../../lib/acces';
import { lireCorpsJson } from '../../../lib/budget/requete';
import { cleEnvoiValide } from '../../../lib/budget/saisie';
import { accesBudget } from '../../../lib/proprietaire';

export const POST: APIRoute = async ({ request, locals }) => {
  // Second verrou (en plus du middleware) : la session du propriétaire est revérifiée ici
  if (!(await accesBudget(locals, request.headers))) return refusSansSession(request.headers);

  const corps = await lireCorpsJson(request);
  if (!corps.ok) return Response.json({ ok: false, erreur: corps.erreur }, { status: corps.statut });
  const cle = (corps.valeur as { cle_envoi?: unknown } | null)?.cle_envoi;
  if (!cleEnvoiValide(cle)) return Response.json({ ok: false, erreur: 'Clé d’envoi invalide.' }, { status: 400 });

  const supprimee = await annulerSaisie(cle.toLowerCase());
  return Response.json({ ok: supprimee }, { status: supprimee ? 200 : 404 });
};
