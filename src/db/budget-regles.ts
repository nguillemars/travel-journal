// Budget : classer une ligne (À classer, carte d'une ligne) et les règles apprises (spec §6 « Règles », B19, B41, B55).
// Une règle dit « ce commerçant → cette catégorie », ou → Transfert, ou → Exclu ; une au plus par commerçant. Elle réécrit
// les lignes de ce commerçant classées par une règle ou pas encore classées, JAMAIS celles classées à la main ni par l'import :
// la liste de ces lignes vient de toucheeParRegle (src/lib/budget/classement.ts, testée), seule à décider.
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '.';
import { type Choix, valeursDe } from '../lib/budget/categories';
import { toucheeParRegle } from '../lib/budget/classement';
import { regleAutorisee } from '../lib/budget/commercant';
import { chargerLigne, chargerLignes, maintenant, reclasser, synchroniserFrais } from './budget';
import { budgetRegles } from './schema-budget';

// Réécrit, en une requête, les lignes qu'une règle sur ce commerçant touche (identifiants passés en une liste JSON)
async function lignesTouchees(commercant: string, enPlus: number[] = []) {
  const ids = (await chargerLignes()).filter((l) => toucheeParRegle(l, commercant)).map((l) => l.id);
  return JSON.stringify([...new Set([...ids, ...enPlus])]);
}
const appliquer = (ids: string, choix: Choix) => {
  const { statut, categorie } = valeursDe(choix);
  return db.$client
    .prepare(`UPDATE budget_lignes SET statut = ?, categorie = ?, classe_par = 'regle', modifie_le = ? WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(statut, categorie, maintenant(), ids);
};

// Classer une ligne : « cette ligne seulement » (classée à la main) ou « à chaque fois » (règle sur son commerçant)
export async function classerLigne(id: number, choix: Choix, portee: 'ligne' | 'tout') {
  const ligne = await chargerLigne(id);
  if (!ligne) return false;
  if (portee === 'ligne' || ligne.source === 'saisie' || !regleAutorisee(ligne.commercant)) return reclasser(id, choix);
  const { statut, categorie } = valeursDe(choix);
  const d1 = db.$client;
  await d1.batch([
    d1.prepare('INSERT INTO budget_regles (commercant, statut, categorie) VALUES (?, ?, ?) ON CONFLICT (commercant) DO UPDATE SET statut = excluded.statut, categorie = excluded.categorie')
      .bind(ligne.commercant, statut, categorie),
    // La ligne elle-même suit désormais la règle, même si elle avait été classée autrement
    appliquer(await lignesTouchees(ligne.commercant, [id]), choix),
    synchroniserFrais(),
  ]);
  return true;
}

export function chargerRegles() {
  return db
    .select({
      id: budgetRegles.id, commercant: budgetRegles.commercant, statut: budgetRegles.statut, categorie: budgetRegles.categorie,
      nbLignes: sql<number>`(SELECT COUNT(*) FROM budget_lignes l WHERE l.commercant = ${budgetRegles.commercant} AND l.classe_par = 'regle')`,
    })
    .from(budgetRegles)
    .orderBy(asc(budgetRegles.commercant));
}

export async function modifierRegle(id: number, choix: Choix) {
  const [regle] = await db.select().from(budgetRegles).where(eq(budgetRegles.id, id));
  if (!regle) return false;
  const { statut, categorie } = valeursDe(choix);
  const d1 = db.$client;
  await d1.batch([
    d1.prepare('UPDATE budget_regles SET statut = ?, categorie = ? WHERE id = ?').bind(statut, categorie, id),
    appliquer(await lignesTouchees(regle.commercant), choix),
    synchroniserFrais(),
  ]);
  return true;
}

// Supprimer une règle renvoie ses lignes dans À classer
export async function supprimerRegle(id: number) {
  const [regle] = await db.select().from(budgetRegles).where(eq(budgetRegles.id, id));
  if (!regle) return false;
  const d1 = db.$client;
  await d1.batch([
    d1.prepare(`UPDATE budget_lignes SET statut = NULL, categorie = NULL, classe_par = NULL, modifie_le = ? WHERE commercant = ? AND classe_par = 'regle'`)
      .bind(maintenant(), regle.commercant),
    d1.prepare('DELETE FROM budget_regles WHERE id = ?').bind(id),
    synchroniserFrais(),
  ]);
  return true;
}
