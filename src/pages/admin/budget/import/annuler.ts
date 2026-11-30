// Budget : annuler un import (spec §3 « Import », B23, B59), depuis l'historique de la page Import (formulaire, confirmation
// d'abord). Supprime toutes ses lignes ; les règles restent. Page protégée par le middleware, revérifiée ici.
import type { APIRoute } from 'astro';
import { annulerImport } from '../../../../db/budget-import';
import { refusSansSession } from '../../../../lib/acces';
import { lireIdentifiant } from '../../../../lib/identifiants';
import { accesBudget } from '../../../../lib/proprietaire';

export const POST: APIRoute = async ({ request, locals, redirect }) => {
  // Second verrou (en plus du middleware) : la session du propriétaire est revérifiée ici
  if (!(await accesBudget(locals, request.headers))) return refusSansSession(request.headers);
  const formulaire = await request.formData().catch(() => new FormData());
  const id = lireIdentifiant(String(formulaire.get('id') ?? ''));
  const fait = id !== null && (await annulerImport(id));
  return redirect(fait ? '/admin/budget/import?fait=annule' : '/admin/budget/import?erreur=introuvable', 303);
};
