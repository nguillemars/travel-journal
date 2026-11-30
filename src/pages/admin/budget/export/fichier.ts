// Budget : le fichier CSV de l'export (spec §3 « Export », B9). Fabriqué à la demande, téléchargé, jamais stocké.
// Page protégée par le middleware (qui ajoute aussi « Cache-Control: private, no-store »), revérifiée ici.
import type { APIRoute } from 'astro';
import { chargerLignes, contexteBudget } from '../../../../db/budget';
import { CACHE_ADMIN, refusSansSession } from '../../../../lib/acces';
import { fabriquerCsv, nomDuFichier } from '../../../../lib/budget/export';
import { accesBudget } from '../../../../lib/proprietaire';

export const GET: APIRoute = async ({ request, locals, url }) => {
  // Second verrou (en plus du middleware) : la session du propriétaire est revérifiée ici
  if (!(await accesBudget(locals, request.headers))) return refusSansSession(request.headers);
  const [{ voyage, aujourdhui }, lignes] = await Promise.all([contexteBudget(), chargerLignes()]);
  const csv = fabriquerCsv(lignes, voyage, { avecTransfertsExclus: url.searchParams.get('tout') === '1' });
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nomDuFichier(aujourdhui)}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': CACHE_ADMIN,
    },
  });
};
