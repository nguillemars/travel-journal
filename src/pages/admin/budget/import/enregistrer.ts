// Budget : « Importer » (spec §6 « Déroulé ») : la page renvoie le même fichier, le serveur le relit et enregistre.
// Rien n'est gardé entre l'aperçu et l'import : ni le fichier, ni l'aperçu. Page protégée par le middleware, revérifiée ici.
import type { APIRoute } from 'astro';
import { importer } from '../../../../db/budget-import';
import { refusSansSession } from '../../../../lib/acces';
import { TAILLE_MAX_RELEVE } from '../../../../lib/budget/releves';
import { lireFichierEnvoye } from '../../../../lib/budget/requete';
import { lireReponses } from '../../../../lib/budget/reservations';
import { accesBudget } from '../../../../lib/proprietaire';

export const POST: APIRoute = async ({ request, locals }) => {
  // Second verrou (en plus du middleware) : la session du propriétaire est revérifiée ici
  if (!(await accesBudget(locals, request.headers))) return refusSansSession(request.headers);
  const fichier = await lireFichierEnvoye(request, TAILLE_MAX_RELEVE);
  if (!fichier.ok) return Response.json({ ok: false, erreur: fichier.erreur }, { status: fichier.statut });
  try {
    const resultat = await importer(fichier.texte, lireReponses(fichier.reponses));
    if (!resultat.ok) return Response.json({ ok: false, erreur: resultat.erreur }, { status: 400 });
    return Response.json({ ok: true, importees: resultat.importees, apercu: resultat.apercu }, { status: resultat.importees > 0 ? 201 : 200 });
  } catch {
    console.error('budget:import-echec'); // jamais le contenu du fichier dans les journaux
    return Response.json({ ok: false, erreur: 'L’import a échoué : rien n’a été enregistré. Réessaie.' }, { status: 500 });
  }
};
