// Budget : adresse d'enregistrement d'une saisie, en JSON (spec §3 « Saisir », §7 MB0). Page protégée par le middleware,
// et revérifiée ici. Appelée par l'écran Saisir aujourd'hui, et par la file hors ligne du téléphone en MB3.
// Réponses : 201 enregistrée, 200 déjà enregistrée (même clé d'envoi), 400 refusée (erreurs par champ), 401 session expirée.
import type { APIRoute } from 'astro';
import { contexteBudget, enregistrerSaisie } from '../../../db/budget';
import { refusSansSession } from '../../../lib/acces';
import { lireCorpsJson } from '../../../lib/budget/requete';
import { lireSaisie } from '../../../lib/budget/saisie';
import { accesBudget } from '../../../lib/proprietaire';

export const POST: APIRoute = async ({ request, locals }) => {
  // Second verrou (en plus du middleware) : la session du propriétaire est revérifiée ici
  if (!(await accesBudget(locals, request.headers))) return refusSansSession(request.headers);

  const corps = await lireCorpsJson(request);
  if (!corps.ok) return Response.json({ ok: false, erreur: corps.erreur }, { status: corps.statut });

  const { voyage, aujourdhui } = await contexteBudget();
  const lu = lireSaisie(corps.valeur, aujourdhui);
  if (!lu.ok) return Response.json({ ok: false, erreurs: lu.erreurs }, { status: 400 });

  const resultat = await enregistrerSaisie(lu.saisie, voyage);
  return Response.json({ ok: true, id: resultat.id, tauxEnAttente: resultat.tauxEnAttente }, { status: resultat.deja ? 200 : 201 });
};
