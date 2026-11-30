# Faux relevés de test (budget, MB1)

Écrits à la main : commerçants, montants et dates **inventés**. Ils copient la forme des relevés Fortuneo (QIF, et CSV en encodage Windows avec les mêmes lignes que le QIF ; fins de ligne
CRLF) et Revolut (CSV), jamais leurs lignes. Aucune donnée réelle ici : les vrais relevés restent dans `prive/`, hors Git.

Utilisés par `releves.test.ts`, `commercant.test.ts`, `classement.test.ts` et le scénario « iPhone simulé » de l'import.
Ils contiennent exprès des cas à part : intermédiaires (`SQ*`, `000*`), plateforme, retrait, recharge, virements, prélèvement,
deux lignes identiques, remboursement, ligne d'avant le départ, achat de fin d'année débité en janvier, ligne illisible ;
côté Revolut : frais, change, type inconnu, ligne « EN ATTENTE », virgule entre guillemets, date cassée.
