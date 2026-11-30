-- Module Budget, jalon MB0 : la table des lignes (dépenses saisies ; lignes importées dès MB1). Aucun lien vers le carnet (B52).
CREATE TABLE `budget_lignes` (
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
	FOREIGN KEY (`origine_id`) REFERENCES `budget_lignes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_lignes_empreinte_unique` ON `budget_lignes` (`empreinte`);--> statement-breakpoint
CREATE UNIQUE INDEX `budget_lignes_cle_envoi_unique` ON `budget_lignes` (`cle_envoi`);
