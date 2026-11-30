// Budget : le taux de change d'une saisie en devise (spec §6 « Montants et taux », B5).
// Demandé à Frankfurter PAR LE WORKER (jamais par le téléphone). Seules partent la devise et la date : jamais le montant.
//  - d'abord le taux de référence de la BCE (providers=ECB) ;
//  - si la BCE ne publie pas la devise ce jour-là (VND, KHR, LAK… réponse 404) : la moyenne de plusieurs banques centrales.
// Week-end ou jour férié : Frankfurter renvoie de lui-même le taux du dernier jour publié (vérifié le 28/11 : samedi 21/11 → 20/11).
// Injoignable : null, la saisie est enregistrée « taux en attente » et recalculée à la prochaine ouverture du Tableau.
// Testé dans taux.test.ts avec un faux fetch : aucun appel réseau pendant les tests.
import type { SourceTaux } from './categories.ts';

const ADRESSE = 'https://api.frankfurter.dev/v2/rate/EUR';
const DELAI_MS = 4000; // au-delà, on n'attend plus : « taux en attente »

export function adresseTaux(devise: string, date: string, bce: boolean) {
  // Garde-fou : rien d'autre qu'un code de devise et une date ne peut partir dans l'adresse
  if (!/^[A-Z]{3}$/.test(devise) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('budget:taux-parametres');
  return `${ADRESSE}/${devise}?date=${date}${bce ? '&providers=ECB' : ''}`;
}

// La réponse attendue : { "date": "2026-11-20", "base": "EUR", "quote": "JPY", "rate": 174.35 }
export function lireTaux(reponse: unknown, devise: string): number | null {
  const r = reponse as { base?: unknown; quote?: unknown; rate?: unknown } | null;
  if (!r || r.base !== 'EUR' || r.quote !== devise || typeof r.rate !== 'number' || !Number.isFinite(r.rate) || r.rate <= 0) return null;
  return r.rate;
}

type Recuperer = (adresse: string, options: { signal: AbortSignal }) => Promise<Response>;

export async function chercherTaux(devise: string, date: string, recuperer: Recuperer = fetch): Promise<{ taux: number; source: SourceTaux } | null> {
  const demander = async (bce: boolean) => {
    const reponse = await recuperer(adresseTaux(devise, date, bce), { signal: AbortSignal.timeout(DELAI_MS) });
    return { statut: reponse.status, taux: reponse.ok ? lireTaux(await reponse.json(), devise) : null };
  };
  try {
    const bce = await demander(true);
    if (bce.taux !== null) return { taux: bce.taux, source: 'bce' };
    if (bce.statut !== 404) return null; // service en panne : on réessaiera plus tard
    const moyenne = await demander(false);
    return moyenne.taux !== null ? { taux: moyenne.taux, source: 'moyenne' } : null;
  } catch {
    return null; // pas de réseau, délai dépassé, réponse illisible
  }
}
