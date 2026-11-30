// Budget : aperçu d'un import (spec §3 « Import », §6 « Déroulé ») : le serveur lit le fichier EN MÉMOIRE et renvoie
// l'aperçu chiffré, sans rien écrire. Le fichier n'est gardé nulle part. Page protégée par le middleware, revérifiée ici.
import type { APIRoute } from 'astro';
import { apercuImport } from '../../../../db/budget-import';
import { refusSansSession } from '../../../../lib/acces';
import { TAILLE_MAX_RELEVE } from '../../../../lib/budget/releves';
import { lireFichierEnvoye } from '../../../../lib/budget/requete';
import { accesBudget } from '../../../../lib/proprietaire';

export const POST: APIRoute = async ({ request, locals }) => {
  // Second verrou (en plus du middleware) : la session du propriétaire est revérifiée ici
  if (!(await accesBudget(locals, request.headers))) return refusSansSession(request.headers);
  const fichier = await lireFichierEnvoye(request, TAILLE_MAX_RELEVE);
  if (!fichier.ok) return Response.json({ ok: false, erreur: fichier.erreur }, { status: fichier.statut });
  try {
    const resultat = await apercuImport(fichier.texte);
    return resultat.ok ? Response.json({ ok: true, apercu: resultat.apercu }) : Response.json({ ok: false, erreur: resultat.erreur }, { status: 400 });
  } catch {
    console.error('budget:apercu-echec'); // jamais le contenu du fichier dans les journaux
    return Response.json({ ok: false, erreur: 'L’aperçu a échoué. Réessaie.' }, { status: 500 });
  }
};
