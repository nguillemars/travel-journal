// Structure des tables du module Budget (spec docs/budget/spec-budget.md §5). Une migration par jalon (§9 point 4) :
// MB0 a apporté budget_lignes (migration 0010) ; MB1 apporte budget_imports et budget_regles (migration 0011),
// MB2 apporte budget_reservations (migration 0013). Ces tables n'ont AUCUN lien vers celles du carnet (B52).
import { sql } from 'drizzle-orm';
import { integer, real, sqliteTable, text, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { BANQUES, CATEGORIES, CLASSES_PAR, SOURCES, SOURCES_TAUX, STATUTS } from '../lib/budget/categories';

// Un fichier de relevé importé (B23) : noté pour l'historique et pour pouvoir l'annuler. Le fichier lui-même n'est jamais gardé.
export const budgetImports = sqliteTable('budget_imports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  banque: text('banque', { enum: BANQUES }).notNull(),
  importeLe: text('importe_le').notNull().default(sql`(CURRENT_TIMESTAMP)`),
  periodeDebut: text('periode_debut').notNull(), // AAAA-MM-JJ, première date d'achat du fichier
  periodeFin: text('periode_fin').notNull(),
  nbLignes: integer('nb_lignes').notNull(), // lignes nouvelles apportées par cet import
});

// Une règle apprise (B19) : « ce commerçant → cette catégorie », ou → Transfert, ou → Exclu. Une au plus par commerçant.
export const budgetRegles = sqliteTable('budget_regles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  commercant: text('commercant').notNull().unique(),
  statut: text('statut', { enum: STATUTS }).notNull(),
  categorie: text('categorie', { enum: CATEGORIES }), // seulement pour une dépense
  creeLe: text('cree_le').notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export const budgetLignes = sqliteTable('budget_lignes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  source: text('source', { enum: SOURCES }).notNull(),
  // Import qui a apporté la ligne (vide pour une saisie). Annuler l'import supprime ses lignes (cascade).
  // Une ligne appartient au PREMIER import qui l'a apportée (B23).
  importId: integer('import_id').references(() => budgetImports.id, { onDelete: 'cascade' }),
  dateAchat: text('date_achat').notNull(), // AAAA-MM-JJ
  dateDebit: text('date_debit'), // vide pour une saisie
  // Centimes d'euro : positif = argent sorti, négatif = rentré (remboursement). Vide = « taux en attente » (B62)
  montantEur: integer('montant_eur'),
  // Centièmes quelle que soit la devise (580 JPY → 58000). Vide si inconnu (Revolut)
  montantOrigine: integer('montant_origine'),
  devise: text('devise'), // code à 3 lettres ; vide si inconnue
  taux: real('taux'), // unités de devise pour 1 € (saisie en devise)
  tauxSource: text('taux_source', { enum: SOURCES_TAUX }), // BCE, moyenne de banques centrales, ou montant débité recopié
  libelle: text('libelle'), // libellé brut du relevé (vide pour une saisie)
  commercant: text('commercant'), // tiré du libellé (B37)
  note: text('note'), // texte court, facultatif
  statut: text('statut', { enum: STATUTS }), // vide = pas encore décidé
  categorie: text('categorie', { enum: CATEGORIES }), // nom court ; vide = pas encore décidée
  classePar: text('classe_par', { enum: CLASSES_PAR }), // vide = pas encore classée
  paysManuel: text('pays_manuel'), // code pays à 2 lettres ou « voyage » ; vide = déduit (B54)
  dateManuelle: text('date_manuelle'), // vide = date d'achat
  factureEnEur: integer('facture_en_eur', { mode: 'boolean' }).notNull().default(false), // B22
  // Ligne d'origine (frais Revolut, remboursement), mise à vide si l'origine disparaît (B58)
  origineId: integer('origine_id').references((): AnySQLiteColumn => budgetLignes.id, { onDelete: 'set null' }),
  empreinte: text('empreinte').unique(), // empreinte de la signature d'une ligne importée (B57)
  cleEnvoi: text('cle_envoi').unique(), // clé tirée au hasard par le téléphone pour une saisie (pas de doublon, MB3)
  creeLe: text('cree_le').notNull().default(sql`(CURRENT_TIMESTAMP)`),
  modifieLe: text('modifie_le').notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export type LigneBudget = typeof budgetLignes.$inferSelect;
export type RegleBudget = typeof budgetRegles.$inferSelect;
export type ImportBudget = typeof budgetImports.$inferSelect;

// Une réservation à venir (B17, B60, MB2) : déjà réservée, pas encore prélevée. Elle compte dans « Engagé pour la suite »,
// jamais dans les totaux. Associée à une ligne (importée, ou la saisie de « Payée sur place »), elle n'est plus « à venir » ;
// si cette ligne disparaît (import annulé, saisie supprimée), elle redevient « à venir ».
export const budgetReservations = sqliteTable('budget_reservations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  plateforme: text('plateforme').notNull(), // une plateforme connue (« BOOKING.COM ») ou « AUTRE »
  montantOrigine: integer('montant_origine').notNull(), // centièmes de la devise
  devise: text('devise').notNull(),
  montantEurEstime: integer('montant_eur_estime'), // centimes, taux BCE du jour de la saisie ; vide = taux en attente
  categorie: text('categorie', { enum: CATEGORIES }).notNull(),
  pays: text('pays').notNull(), // code pays à 2 lettres ou « voyage »
  datePrelevement: text('date_prelevement'), // AAAA-MM-JJ, facultative
  note: text('note'),
  ligneId: integer('ligne_id').unique().references(() => budgetLignes.id, { onDelete: 'set null' }), // vide = « à venir »
  creeLe: text('cree_le').notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export type ReservationBudget = typeof budgetReservations.$inferSelect;
