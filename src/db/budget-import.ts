// Budget : import d'un relevé dans la base, historique et annulation (spec §3 « Import », §6, B23, B39, B45, B59).
// Les règles de lecture et de classement sont dans src/lib/budget/ (testées). Le fichier est lu en mémoire, jamais gardé :
// ni dans R2, ni dans D1, ni dans Git. Journaux : un code d'erreur seulement, jamais un montant ni un libellé.
//
// Les lignes partent en UNE requête, sous forme d'une liste JSON lue par SQLite (json_each) : une seule valeur liée, quel
// que soit le nombre de lignes (D1 limite à 100 valeurs par requête et compte les requêtes par visite).
import { desc, eq, sql } from 'drizzle-orm';
import { db } from '.';
import { classerReleve, resumerApercu, type Apercu, type Classement } from '../lib/budget/classement';
import { commercantDe, plateformeDe } from '../lib/budget/commercant';
import { associer, type AssociationAffichee, classementAssocie, decrireAssociations, decrireQuestions, type QuestionAffichee, type Reponses } from '../lib/budget/reservations';
import { lireReleve, type LigneLue } from '../lib/budget/releves';
import { empreinte, signatures } from '../lib/budget/signature';
import { chargerLignes, contexteBudget, synchroniserFrais } from './budget';
import { reservationsPourAssociation } from './budget-reservations';
import { budgetImports, budgetRegles } from './schema-budget';

type Nouvelle = { ligne: LigneLue & { commercant: string | null }; classement: Classement; empreinte: string; origineEmpreinte: string | null; reservation: number | null };
// L'aperçu montre en plus les lignes associées à une réservation à venir, et les questions en cas de doute (MB2)
export type ApercuImport = Apercu & { associations: AssociationAffichee[]; questions: QuestionAffichee[] };

// Les empreintes déjà en base parmi celles du fichier (réimport : une ligne connue est ignorée, son classement gardé)
async function empreintesConnues(empreintes: string[]) {
  const lignes = await db.all<{ empreinte: string }>(sql`SELECT empreinte FROM budget_lignes WHERE empreinte IN (SELECT value FROM json_each(${JSON.stringify(empreintes)}))`);
  return new Set(lignes.map((l) => l.empreinte));
}

// Lit le fichier et prépare tout, sans rien écrire : c'est ce que montre l'aperçu, et ce qu'« Importer » enregistre
// reponses : les réponses aux questions de l'aperçu, envoyées avec « Importer »
async function preparer(texte: string, reponses: Reponses = new Map()): Promise<{ ok: false; erreur: string } | { ok: true; apercu: ApercuImport; nouvelles: Nouvelle[] }> {
  const lu = lireReleve(texte);
  if (!lu.ok) return lu;
  const releve = lu.releve;
  const lignes = releve.lignes.map((l) => ({ ...l, commercant: commercantDe(l.banque, l.libelle) }));
  const empreintes = await Promise.all(signatures(lignes).map(empreinte));
  const [{ parcours, voyage }, regles, existantes, connues, reservations] = await Promise.all([
    contexteBudget(), db.select().from(budgetRegles), chargerLignes(), empreintesConnues(empreintes), reservationsPourAssociation(),
  ]);
  const positionsConnues = new Set(empreintes.flatMap((e, i) => (connues.has(e) ? [i] : [])));
  const classements = classerReleve(lignes, { regles, dateDepart: parcours.depart?.dateDebut ?? null, voyage, existantes, connues: positionsConnues });
  const nouvelles: Nouvelle[] = lignes.flatMap((ligne, i) => {
    if (connues.has(empreintes[i])) return [];
    const origine = classements[i].origine;
    return [{ ligne, classement: classements[i], empreinte: empreintes[i], origineEmpreinte: origine && 'fichier' in origine ? empreintes[origine.fichier] : null, reservation: null }];
  });

  // Réservations à venir (MB2) : une ligne associée prend la catégorie et le pays de la réservation
  const candidates = nouvelles.map((n) => ({ empreinte: n.empreinte, plateforme: plateformeDe(n.ligne.commercant), montantEur: n.ligne.montantEur, montantOrigine: n.ligne.montantOrigine, devise: n.ligne.devise }));
  const { associations, questions } = associer(reservations, candidates, reponses);
  for (const a of associations) {
    const n = nouvelles.find((x) => x.empreinte === a.empreinte)!;
    const r = reservations.find((x) => x.id === a.reservation)!;
    n.classement = classementAssocie(n.ligne, r, voyage, n.classement);
    n.reservation = r.id;
  }
  const lignesDecrites = nouvelles.map((n) => ({ empreinte: n.empreinte, dateAchat: n.ligne.dateAchat, montantEur: n.ligne.montantEur, libelle: n.ligne.libelle }));
  const apercu = {
    ...resumerApercu(releve, nouvelles, voyage),
    associations: decrireAssociations(associations, reservations, lignesDecrites),
    questions: decrireQuestions(questions, reservations, lignesDecrites),
  };
  return { ok: true, apercu, nouvelles };
}

export async function apercuImport(texte: string) {
  const prepare = await preparer(texte);
  return prepare.ok ? { ok: true as const, apercu: prepare.apercu } : prepare;
}

// « Importer » : le serveur relit le même fichier et enregistre (l'import, ses lignes, puis les liens d'origine), en un lot
// qui réussit ou échoue en entier
export async function importer(texte: string, reponses: Reponses = new Map()) {
  const prepare = await preparer(texte, reponses);
  if (!prepare.ok) return prepare;
  const { apercu, nouvelles } = prepare;
  // Une question restée sans réponse (une réservation ajoutée entre-temps, une réponse qui ne vaut plus) : on n'enregistre
  // rien, l'aperçu doit être refait. Jamais une association perdue sans que le propriétaire le sache.
  if (apercu.questions.length > 0) return { ok: false as const, erreur: 'Une réservation à venir reste à vérifier : choisis à nouveau le fichier pour revoir l’aperçu.' };
  if (nouvelles.length === 0 || !apercu.periode) return { ok: true as const, apercu, importees: 0 };

  const donnees = nouvelles.map(({ ligne: l, classement: c, empreinte: e, origineEmpreinte }) => ({
      source: l.banque, dateAchat: l.dateAchat, dateDebit: l.dateDebit, montantEur: l.montantEur, montantOrigine: l.montantOrigine,
      devise: l.devise, libelle: l.libelle, commercant: l.commercant, statut: c.statut, categorie: c.categorie, classePar: c.classePar,
      paysManuel: c.paysManuel, factureEnEur: c.factureEnEur ? 1 : 0, empreinte: e,
      origineId: c.origine && 'existante' in c.origine ? c.origine.existante : null, origineEmpreinte,
  }));
  // Par morceaux de 500 lignes : D1 refuse une valeur de plus de 2 Mo (une ligne fait quelques centaines d'octets)
  const morceaux: string[] = [];
  for (let i = 0; i < donnees.length; i += 500) morceaux.push(JSON.stringify(donnees.slice(i, i + 500)));
  // Requêtes écrites à la main, envoyées en un lot par D1 lui-même (Drizzle n'accepte pas de SQL brut dans un lot).
  // Le texte SQL est fixe ; les valeurs (dont la liste JSON) passent toujours à part (« ? »), jamais collées dans le texte.
  const champ = (nom: string) => `json_extract(j.value, '$.${nom}')`;
  const d1 = db.$client;
  const inserer = (json: string) =>
    d1.prepare(`
      INSERT OR IGNORE INTO budget_lignes (source, import_id, date_achat, date_debit, montant_eur, montant_origine, devise, libelle, commercant,
        statut, categorie, classe_par, pays_manuel, facture_en_eur, empreinte)
      SELECT ${champ('source')}, (SELECT MAX(id) FROM budget_imports), ${champ('dateAchat')}, ${champ('dateDebit')}, ${champ('montantEur')},
        ${champ('montantOrigine')}, ${champ('devise')}, ${champ('libelle')}, ${champ('commercant')}, ${champ('statut')}, ${champ('categorie')},
        ${champ('classePar')}, ${champ('paysManuel')}, ${champ('factureEnEur')}, ${champ('empreinte')}
      FROM json_each(?) AS j`).bind(json);
  // Liens d'origine : dépense d'un remboursement (déjà en base, ou dans ce fichier), achat d'une ligne de frais Revolut
  const relier = (json: string) =>
    d1.prepare(`
      UPDATE budget_lignes SET origine_id = COALESCE(o.origine_id, (SELECT x.id FROM budget_lignes x WHERE x.empreinte = o.origine_empreinte))
      FROM (SELECT ${champ('empreinte')} AS empreinte, ${champ('origineId')} AS origine_id, ${champ('origineEmpreinte')} AS origine_empreinte
            FROM json_each(?) AS j) AS o
      WHERE budget_lignes.empreinte = o.empreinte AND (o.origine_id IS NOT NULL OR o.origine_empreinte IS NOT NULL)`).bind(json);
  const [, ...resultats] = await d1.batch([
    d1.prepare('INSERT INTO budget_imports (banque, periode_debut, periode_fin, nb_lignes) VALUES (?, ?, ?, 0)').bind(apercu.banque, apercu.periode.debut, apercu.periode.fin),
    ...morceaux.map(inserer),
    ...morceaux.map(relier),
    // Réservations associées (MB2) : elles ne sont plus « à venir »
    ...nouvelles.filter((n) => n.reservation !== null).map((n) =>
      d1.prepare(`
        UPDATE budget_reservations SET ligne_id = (SELECT id FROM budget_lignes WHERE empreinte = ?1)
        WHERE id = ?2 AND ligne_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM budget_reservations x WHERE x.ligne_id = (SELECT id FROM budget_lignes WHERE empreinte = ?1))`).bind(n.empreinte, n.reservation)),
    // Le nombre réellement enregistré (une ligne arrivée entre l'aperçu et l'import n'est pas comptée deux fois)
    d1.prepare('UPDATE budget_imports SET nb_lignes = (SELECT COUNT(*) FROM budget_lignes WHERE import_id = budget_imports.id) WHERE id = (SELECT MAX(id) FROM budget_imports)'),
    synchroniserFrais(),
  ]);
  const importees = resultats.slice(0, morceaux.length).reduce((s, r) => s + (r.meta.changes ?? 0), 0);
  return { ok: true as const, apercu, importees };
}

// Historique des imports, du plus récent au plus ancien, avec le nombre de lignes classées à la main (confirmation).
// Une ligne associée à une réservation n'y est pas comptée : annuler l'import la rend simplement « à venir ».
export function historiqueImports() {
  return db
    .select({
      id: budgetImports.id, banque: budgetImports.banque, importeLe: budgetImports.importeLe, periodeDebut: budgetImports.periodeDebut,
      periodeFin: budgetImports.periodeFin, nbLignes: budgetImports.nbLignes,
      aLaMain: sql<number>`(SELECT COUNT(*) FROM budget_lignes l WHERE l.import_id = ${budgetImports.id} AND l.classe_par = 'main'
        AND NOT EXISTS (SELECT 1 FROM budget_reservations r WHERE r.ligne_id = l.id))`,
    })
    .from(budgetImports)
    .orderBy(desc(budgetImports.id));
}

// Annuler un import (B23, B59) : supprime toutes ses lignes. Les remboursements d'autres imports liés à l'une d'elles
// repartent dans À classer ; les règles restent.
export async function annulerImport(id: number) {
  const [existant] = await db.select({ id: budgetImports.id }).from(budgetImports).where(eq(budgetImports.id, id));
  if (!existant) return false;
  const d1 = db.$client;
  await d1.batch([
    d1.prepare(`
      UPDATE budget_lignes SET statut = NULL, categorie = NULL, classe_par = NULL, pays_manuel = NULL, origine_id = NULL
      WHERE classe_par = 'import' AND montant_eur < 0 AND (import_id IS NULL OR import_id != ?1)
        AND origine_id IN (SELECT x.id FROM budget_lignes x WHERE x.import_id = ?1)`).bind(id),
    d1.prepare('DELETE FROM budget_lignes WHERE import_id = ?').bind(id), // la cascade le ferait ; on le dit quand même
    d1.prepare('DELETE FROM budget_imports WHERE id = ?').bind(id),
  ]);
  return true;
}
