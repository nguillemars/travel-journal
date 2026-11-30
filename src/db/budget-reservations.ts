// Budget : réservations à venir dans la base (spec §3 « Réservations à venir », B17, B60, MB2). Les règles (formulaire,
// association, total engagé) sont dans src/lib/budget/reservations.ts, testées. Journaux : jamais un montant ni une note.
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { db } from '.';
import type { Voyage } from '../lib/budget/rattachement';
import { type NouvelleReservation, saisiePayeeSurPlace } from '../lib/budget/reservations';
import { convertir } from './budget';
import { budgetLignes, budgetReservations } from './schema-budget';

// Les réservations à venir (pas encore associées à une ligne), la prochaine à prélever d'abord
export const chargerAVenir = () =>
  db.select().from(budgetReservations).where(isNull(budgetReservations.ligneId)).orderBy(asc(budgetReservations.datePrelevement), asc(budgetReservations.id));

// Les dernières réservations associées, avec la date et le montant de leur ligne (pour vérifier une association)
const ASSOCIEES_MONTREES = 20;
export const chargerAssociees = () =>
  db
    .select({ id: budgetReservations.id, plateforme: budgetReservations.plateforme, note: budgetReservations.note, ligneId: budgetReservations.ligneId,
      source: budgetLignes.source, dateAchat: budgetLignes.dateAchat, montantEur: budgetLignes.montantEur })
    .from(budgetReservations)
    .innerJoin(budgetLignes, eq(budgetLignes.id, budgetReservations.ligneId))
    .orderBy(desc(budgetReservations.id))
    .limit(ASSOCIEES_MONTREES);

// Ajouter : l'estimation en euros vient du taux du jour (BCE). Injoignable : « taux en attente », redemandé plus tard.
export async function ajouterReservation(r: NouvelleReservation, aujourdhui: string) {
  const { montantEur } = await convertir(r.montantOrigine, r.devise, aujourdhui);
  if (montantEur === null && r.devise !== 'EUR') console.warn('budget:taux-en-attente');
  await db.insert(budgetReservations).values({ ...r, montantEurEstime: montantEur });
}

// Les estimations restées sans taux : redemandées à l'ouverture de la liste ou du Tableau (quelques devises au plus).
// Ne fait jamais échouer la page : au pire, on réessaiera à la prochaine ouverture.
export async function recalculerEstimations(aujourdhui: string) {
  try {
    await recalculer(aujourdhui);
  } catch {
    console.warn('budget:estimations-echec');
  }
}
async function recalculer(aujourdhui: string, limite = 5) {
  const enAttente = await db.select().from(budgetReservations).where(and(isNull(budgetReservations.ligneId), isNull(budgetReservations.montantEurEstime)));
  const devises = [...new Set(enAttente.map((r) => r.devise))].slice(0, limite);
  await Promise.all(devises.map(async (devise) => {
    for (const r of enAttente.filter((x) => x.devise === devise)) {
      const { montantEur } = await convertir(r.montantOrigine, devise, aujourdhui);
      if (montantEur === null) return; // toujours injoignable : on réessaiera
      await db.update(budgetReservations).set({ montantEurEstime: montantEur }).where(and(eq(budgetReservations.id, r.id), isNull(budgetReservations.montantEurEstime)));
    }
  }));
}

// Supprimer une réservation abandonnée : seulement si elle est encore à venir (une réservation déjà payée reste liée à sa ligne)
export async function supprimerReservation(id: number) {
  const supprimees = await db.delete(budgetReservations).where(and(eq(budgetReservations.id, id), isNull(budgetReservations.ligneId))).returning({ id: budgetReservations.id });
  return supprimees.length > 0;
}

// « Payée sur place » : la réservation devient une saisie du jour (montant et devise de la réservation, taux du jour),
// et lui est associée. Deux touchers rapides ne créent qu'une saisie : l'insertion n'a lieu que si la réservation est
// encore à venir, et la saisie porte une clé tirée au hasard qui sert à la relier.
export async function payeeSurPlace(id: number, voyage: Voyage, aujourdhui: string) {
  const [r] = await db.select().from(budgetReservations).where(and(eq(budgetReservations.id, id), isNull(budgetReservations.ligneId)));
  if (!r) return false;
  const conversion = await convertir(r.montantOrigine, r.devise, aujourdhui);
  const { note, paysManuel } = saisiePayeeSurPlace(r, voyage, aujourdhui);
  const cle = crypto.randomUUID();
  const d1 = db.$client;
  const [insertion] = await d1.batch([
    d1.prepare(`
      INSERT INTO budget_lignes (source, date_achat, montant_eur, montant_origine, devise, taux, taux_source, note, statut, categorie, classe_par, pays_manuel, cle_envoi)
      SELECT 'saisie', ?, ?, montant_origine, devise, ?, ?, ?, 'depense', categorie, 'main', ?, ?
      FROM budget_reservations WHERE id = ? AND ligne_id IS NULL`)
      .bind(aujourdhui, conversion.montantEur, conversion.taux, conversion.tauxSource, note, paysManuel, cle, id),
    d1.prepare('UPDATE budget_reservations SET ligne_id = (SELECT id FROM budget_lignes WHERE cle_envoi = ?) WHERE id = ? AND ligne_id IS NULL').bind(cle, id),
  ]);
  if (conversion.montantEur === null && r.devise !== 'EUR') console.warn('budget:taux-en-attente');
  return (insertion.meta.changes ?? 0) > 0;
}

// Les réservations à venir telles que l'association à l'import en a besoin
export const reservationsPourAssociation = () =>
  db
    .select({ id: budgetReservations.id, plateforme: budgetReservations.plateforme, montantOrigine: budgetReservations.montantOrigine, devise: budgetReservations.devise,
      montantEurEstime: budgetReservations.montantEurEstime, categorie: budgetReservations.categorie, pays: budgetReservations.pays, note: budgetReservations.note })
    .from(budgetReservations)
    .where(isNull(budgetReservations.ligneId));
