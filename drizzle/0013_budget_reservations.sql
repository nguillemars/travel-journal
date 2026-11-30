CREATE TABLE `budget_reservations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`plateforme` text NOT NULL,
	`montant_origine` integer NOT NULL,
	`devise` text NOT NULL,
	`montant_eur_estime` integer,
	`categorie` text NOT NULL,
	`pays` text NOT NULL,
	`date_prelevement` text,
	`note` text,
	`ligne_id` integer,
	`cree_le` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`ligne_id`) REFERENCES `budget_lignes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_reservations_ligne_id_unique` ON `budget_reservations` (`ligne_id`);