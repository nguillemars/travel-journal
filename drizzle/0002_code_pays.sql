ALTER TABLE `etapes` ADD `code_pays` text;--> statement-breakpoint
-- Données : code pays des étapes déjà saisies (sans effet sur une base vide)
UPDATE `etapes` SET `code_pays` = 'FR' WHERE `pays` = 'France';--> statement-breakpoint
UPDATE `etapes` SET `code_pays` = 'KR' WHERE `pays` = 'Corée du Sud';--> statement-breakpoint
UPDATE `etapes` SET `code_pays` = 'JP' WHERE `pays` = 'Japon';
