-- Module Budget, jalon MB1 : historique des imports, règles apprises, et clé étrangère budget_lignes.import_id → budget_imports
-- (suppression en cascade : annuler un import supprime ses lignes). SQLite ne sait pas ajouter une clé étrangère à une
-- colonne existante : la table budget_lignes est RECONSTRUITE (copie dans une nouvelle table, puis remplacement).
-- Précaution : au moment de la suppression de l'ancienne table, SQLite remet à vide les origine_id qui la désignent.
-- Avant MB1, aucune ligne n'a d'origine (seules des saisies existent) : rien n'est perdu. Vérifié avant la mise en ligne.
-- D1 : « defer_foreign_keys » à la place de « foreign_keys=OFF » (forme recommandée par Cloudflare pour ces reconstructions).
CREATE TABLE `budget_imports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`banque` text NOT NULL,
	`importe_le` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`periode_debut` text NOT NULL,
	`periode_fin` text NOT NULL,
	`nb_lignes` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `budget_regles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`commercant` text NOT NULL,
	`statut` text NOT NULL,
	`categorie` text,
	`cree_le` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_regles_commercant_unique` ON `budget_regles` (`commercant`);--> statement-breakpoint
PRAGMA defer_foreign_keys = on;--> statement-breakpoint
CREATE TABLE `__new_budget_lignes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`import_id` integer,
	`date_achat` text NOT NULL,
	`date_debit` text,
	`montant_eur` integer,
	`montant_origine` integer,
	`devise` text,
	`taux` real,
	`taux_source` text,
	`libelle` text,
	`commercant` text,
	`note` text,
	`statut` text,
	`categorie` text,
	`classe_par` text,
	`pays_manuel` text,
	`date_manuelle` text,
	`facture_en_eur` integer DEFAULT false NOT NULL,
	`origine_id` integer,
	`empreinte` text,
	`cle_envoi` text,
	`cree_le` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`modifie_le` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`import_id`) REFERENCES `budget_imports`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`origine_id`) REFERENCES `budget_lignes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_budget_lignes`("id", "source", "import_id", "date_achat", "date_debit", "montant_eur", "montant_origine", "devise", "taux", "taux_source", "libelle", "commercant", "note", "statut", "categorie", "classe_par", "pays_manuel", "date_manuelle", "facture_en_eur", "origine_id", "empreinte", "cle_envoi", "cree_le", "modifie_le") SELECT "id", "source", "import_id", "date_achat", "date_debit", "montant_eur", "montant_origine", "devise", "taux", "taux_source", "libelle", "commercant", "note", "statut", "categorie", "classe_par", "pays_manuel", "date_manuelle", "facture_en_eur", "origine_id", "empreinte", "cle_envoi", "cree_le", "modifie_le" FROM `budget_lignes`;--> statement-breakpoint
DROP TABLE `budget_lignes`;--> statement-breakpoint
ALTER TABLE `__new_budget_lignes` RENAME TO `budget_lignes`;--> statement-breakpoint
PRAGMA defer_foreign_keys = off;--> statement-breakpoint
CREATE UNIQUE INDEX `budget_lignes_empreinte_unique` ON `budget_lignes` (`empreinte`);--> statement-breakpoint
CREATE UNIQUE INDEX `budget_lignes_cle_envoi_unique` ON `budget_lignes` (`cle_envoi`);