-- Clé d'envoi (Q75) : une même photo envoyée deux fois par la file du téléphone n'est enregistrée qu'une fois.
ALTER TABLE `photos` ADD `cle_envoi` text;--> statement-breakpoint
CREATE UNIQUE INDEX `photos_cle_envoi_unique` ON `photos` (`cle_envoi`);