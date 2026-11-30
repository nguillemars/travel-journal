-- Accès des lecteurs (Q77 à Q81) : lecteurs, liens d'accès (empreintes), visites.
CREATE TABLE `lecteurs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`prenom` text NOT NULL,
	`email` text NOT NULL,
	`statut` text DEFAULT 'en-attente' NOT NULL,
	`demande_le` integer NOT NULL,
	`decide_le` integer,
	`acces_jusquau` integer,
	`derniere_visite` integer,
	`nb_visites` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lecteurs_email_unique` ON `lecteurs` (`email`);--> statement-breakpoint
CREATE TABLE `liens_lecteurs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lecteur_id` integer NOT NULL,
	`empreinte` text NOT NULL,
	`expire_le` integer NOT NULL,
	`utilise_le` integer,
	FOREIGN KEY (`lecteur_id`) REFERENCES `lecteurs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `liens_lecteurs_empreinte_unique` ON `liens_lecteurs` (`empreinte`);--> statement-breakpoint
CREATE TABLE `visites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lecteur_id` integer NOT NULL,
	`le` integer NOT NULL,
	FOREIGN KEY (`lecteur_id`) REFERENCES `lecteurs`(`id`) ON UPDATE no action ON DELETE cascade
);
