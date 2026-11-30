// Budget : dans quel pays compte une ligne (ou dans le budget du voyage). Spec §6 « Rattachement à un pays » (B29 à B35, B54).
// Fonctions pures, testées dans rattachement.test.ts. Le pays d'une ligne n'est JAMAIS rangé en base (B54) : il est
// recalculé à chaque affichage d'après les étapes du carnet. Corriger le carnet corrige donc le budget (B33).
import { BUDGET_DU_VOYAGE, CATEGORIES_VOYAGE } from './categories.ts';
import { DEVISE_DU_PAYS, DEVISES_NON_DECISIVES, estCodePays, nomDuPays, paysDeLaDevise } from './devises.ts';

// Un pays du voyage. Sa « clé » est son code à 2 lettres ; une étape sans code est reconnue par le nom de son pays
// (comme dans src/lib/parcours.ts).
export type PaysDuVoyage = { cle: string; nom: string; code: string | null };
// Un séjour dans un pays : une étape, de sa date d'arrivée à sa date de fin (saisie ou déduite) ; fin vide = en cours
export type Sejour = { cle: string; debut: string; fin: string | null };
export type Voyage = { pays: PaysDuVoyage[]; sejours: Sejour[] };

// Le strict nécessaire d'une étape (celles de construireParcours, déjà triées, départ à part)
type EtapeDuParcours = { pays: string; codePays: string | null; dateDebut: string; dateFinAffichee: string | null };

const cleDuPays = (e: Pick<EtapeDuParcours, 'pays' | 'codePays'>) => e.codePays?.toUpperCase() || e.pays;

// Le voyage vu par le budget : les pays dans l'ordre du voyage, et les séjours. Le départ (Paris) n'est pas un pays du voyage.
export function voyageDuParcours(etapes: EtapeDuParcours[]): Voyage {
  const pays: PaysDuVoyage[] = [];
  for (const e of etapes) {
    const cle = cleDuPays(e);
    if (!pays.some((p) => p.cle === cle)) pays.push({ cle, nom: e.pays, code: e.codePays?.toUpperCase() || null });
  }
  return { pays, sejours: etapes.map((e) => ({ cle: cleDuPays(e), debut: e.dateDebut, fin: e.dateFinAffichee })) };
}

// Le pays où l'on est (celui de la dernière étape)
export const paysEnCours = (voyage: Voyage) => voyage.sejours.at(-1)?.cle ?? null;

// Le nom affiché d'un pays (« Japon »), qu'il soit dans le carnet ou seulement choisi à la main
export function nomDe(cle: string, voyage: Voyage) {
  if (cle === BUDGET_DU_VOYAGE) return 'Budget du voyage';
  return voyage.pays.find((p) => p.cle === cle)?.nom ?? (estCodePays(cle) ? nomDuPays(cle) : cle);
}

// Un rattachement accepté depuis une adresse ou un formulaire : le budget du voyage, un pays du carnet (même sans code),
// ou un code pays à 2 lettres (pays hors carnet choisi à la main)
export function cleAcceptee(cle: unknown, voyage: Voyage): cle is string {
  return cle === BUDGET_DU_VOYAGE || voyage.pays.some((p) => p.cle === cle) || estCodePays(cle);
}

// Ce dont le calcul a besoin d'une ligne (colonnes de budget_lignes)
export type LignePourRattachement = {
  paysManuel: string | null;
  categorie: string | null;
  dateManuelle: string | null;
  dateAchat: string;
  devise: string | null;
};

export type Rattachement =
  | { type: 'pays'; cle: string; par: 'main' | 'devise' | 'date' }
  | { type: 'voyage'; par: 'main' | 'categorie' }
  // À classer : jour de bascule sans devise décisive (les deux pays en boutons), devise d'un pays absent du carnet,
  // ou carnet encore vide
  | { type: 'a-classer'; raison: 'bascule'; pays: [string, string] }
  | { type: 'a-classer'; raison: 'devise-hors-carnet' | 'sans-etape' };

export function rattacher(ligne: LignePourRattachement, voyage: Voyage): Rattachement {
  // 1. Pays (ou budget du voyage) choisi à la main
  if (ligne.paysManuel === BUDGET_DU_VOYAGE) return { type: 'voyage', par: 'main' };
  if (ligne.paysManuel) return { type: 'pays', cle: ligne.paysManuel, par: 'main' };

  // 2. Catégorie Voyage (vols, assurance) : budget du voyage, hors pays
  if (ligne.categorie && CATEGORIES_VOYAGE.includes(ligne.categorie as never)) return { type: 'voyage', par: 'categorie' };

  // 4. La devise décide si un seul pays du voyage l'utilise (JPY, KRW…), même s'il a déjà été quitté
  const devise = ligne.devise;
  if (devise && !DEVISES_NON_DECISIVES.includes(devise) && paysDeLaDevise(devise).length > 0) {
    const duVoyage = voyage.pays.filter((p) => p.code && DEVISE_DU_PAYS[p.code] === devise);
    if (duVoyage.length === 1) return { type: 'pays', cle: duVoyage[0].cle, par: 'devise' };
    if (duVoyage.length === 0) return { type: 'a-classer', raison: 'devise-hors-carnet' };
    // Plusieurs pays du voyage partagent cette devise : la date décide. Limite connue : une étape sans code pays
    // (rare, le géocodage le fournit) n'est pas reconnue par sa devise ; une saisie garde alors le pays choisi.
  }

  // 3 et 5. La date qui compte (choisie à la main, sinon date d'achat) décide, d'après les étapes du moment
  return selonLaDate(ligne.dateManuelle ?? ligne.dateAchat, voyage);
}

function selonLaDate(date: string, { sejours }: Voyage): Rattachement {
  if (sejours.length === 0) return { type: 'a-classer', raison: 'sans-etape' };
  // Avant la première étape (entre le départ et l'arrivée, ou même avant le départ pour une saisie, spec §9 point 2)
  if (date < sejours[0].debut) return { type: 'pays', cle: sejours[0].cle, par: 'date' };

  // Les séjours en cours ce jour-là. Le jour où l'on change d'étape appartient aux deux.
  const enCours = sejours.filter((s) => s.debut <= date && (s.fin === null || date <= s.fin));
  const pays = [...new Set(enCours.map((s) => s.cle))];
  if (pays.length === 1) return { type: 'pays', cle: pays[0], par: 'date' };
  if (pays.length > 1) return { type: 'a-classer', raison: 'bascule', pays: [pays[0], pays.at(-1)!] };

  // Aucun séjour ce jour-là (date de fin saisie avant l'arrivée suivante, ou voyage terminé) : le dernier commencé
  const dernierCommence = sejours.filter((s) => s.debut <= date).at(-1)!;
  return { type: 'pays', cle: dernierCommence.cle, par: 'date' };
}

// Trajet (B15) : le pays d'arrivée, seulement PROPOSÉ. C'est celui du premier séjour qui commence à partir de cette date
// dans un autre pays que celui qu'on quitte (le pays de la veille) ; null s'il n'y en a pas (encore) dans le carnet.
export function paysDArrivee(date: string, { sejours }: Voyage): { cle: string; date: string } | null {
  const quitte = sejours.filter((s) => s.debut < date).at(-1)?.cle ?? null;
  const arrivee = sejours.find((s) => s.debut >= date && s.cle !== quitte);
  return arrivee ? { cle: arrivee.cle, date: arrivee.debut } : null;
}

// La clé où compte la ligne pour les totaux (« JP », « voyage »), ou null si elle attend une décision (À classer)
export function cleDuRattachement(r: Rattachement) {
  if (r.type === 'pays') return r.cle;
  if (r.type === 'voyage') return BUDGET_DU_VOYAGE;
  return null;
}
