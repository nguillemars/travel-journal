-- Retour à un lieu déjà visité (Q73) : numéro de l'étape d'origine. Supprimer l'origine supprime ses retours.
ALTER TABLE `etapes` ADD `retour_de` integer REFERENCES etapes(id) ON DELETE cascade;
