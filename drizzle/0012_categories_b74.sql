-- Module Budget, décision B74 (29/11) : 4 catégories au lieu de 13. Convertit les lignes et les règles déjà en base :
-- Aérien, Assurance → Voyage ; Hébergement et Transport restent ; tout le reste → Nourriture et vie sur place.
-- Seules les catégories changent (statut, classement, montants, pays : intacts). Rejouable : sans effet une fois converti.
UPDATE budget_lignes SET categorie = CASE
    WHEN categorie IN ('aerien', 'assurance') THEN 'voyage'
    ELSE 'vie'
  END
WHERE categorie IN ('aerien', 'assurance', 'restaurants', 'courses', 'shopping', 'loisirs', 'sante', 'telephone', 'liquide', 'frais', 'divers');
--> statement-breakpoint
UPDATE budget_regles SET categorie = CASE
    WHEN categorie IN ('aerien', 'assurance') THEN 'voyage'
    ELSE 'vie'
  END
WHERE categorie IN ('aerien', 'assurance', 'restaurants', 'courses', 'shopping', 'loisirs', 'sante', 'telephone', 'liquide', 'frais', 'divers');
