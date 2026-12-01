-- Accès payant (Stripe, prix libre) : paiements des lecteurs, et lecteurs dont l'accès a été payé (ils repaient à la fin).
CREATE TABLE `paiements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_stripe` text NOT NULL,
	`lecteur_id` integer,
	`prenom` text NOT NULL,
	`email` text NOT NULL,
	`centimes` integer NOT NULL,
	`statut` text NOT NULL,
	`paye_le` integer NOT NULL,
	FOREIGN KEY (`lecteur_id`) REFERENCES `lecteurs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `paiements_session_stripe_unique` ON `paiements` (`session_stripe`);--> statement-breakpoint
ALTER TABLE `lecteurs` ADD `payant` integer DEFAULT false NOT NULL;