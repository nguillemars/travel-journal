CREATE TABLE `etapes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`titre` text NOT NULL,
	`ville` text NOT NULL,
	`pays` text NOT NULL,
	`date_debut` text NOT NULL,
	`date_fin` text,
	`recit` text,
	`latitude` real NOT NULL,
	`longitude` real NOT NULL,
	`fuseau` text NOT NULL,
	`cree_le` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`modifie_le` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `etapes_slug_unique` ON `etapes` (`slug`);--> statement-breakpoint
CREATE TABLE `photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`etape_id` integer NOT NULL,
	`cle_r2` text NOT NULL,
	`largeur` integer NOT NULL,
	`hauteur` integer NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`cree_le` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`etape_id`) REFERENCES `etapes`(`id`) ON UPDATE no action ON DELETE cascade
);
