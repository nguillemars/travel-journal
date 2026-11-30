-- Données de TEST du budget (jalon MB0) : un faux voyage complet, étapes et dépenses INVENTÉES. Local seulement :
-- chargé par seed/budget-test.sh, qui ne vise que la base locale (aucune option pour la base en ligne). Aucune donnée réelle.
-- Rejouable : on vide d'abord les lignes, les imports et les règles du budget. Les étapes viennent de seed/etapes-test.sql (chargé juste avant),
-- plus une étape à Taipei, pour avoir trois pays et un pays en cours.
INSERT INTO etapes (id, slug, titre, ville, pays, code_pays, date_debut, recit, latitude, longitude, fuseau, transport, est_depart) VALUES
  (8, 'taipei', 'Taipei', 'Taipei', 'Taïwan', 'TW', '2026-11-25', '(Test) Marchés de nuit et thé aux perles.', 25.033, 121.5654, 'Asia/Taipei', 'avion', 0);

DELETE FROM budget_reservations;
DELETE FROM budget_lignes;
DELETE FROM budget_imports;
DELETE FROM budget_regles;

-- Saisies (montants inventés ; taux de test approchés)
INSERT INTO budget_lignes (date_achat, source, montant_eur, montant_origine, devise, taux, taux_source, note, statut, categorie, classe_par) VALUES
  ('2026-10-05', 'saisie', 38800, 38800, 'EUR', NULL, NULL, '(Test) Assurance voyage 4 mois', 'depense', 'voyage', 'main'),
  ('2026-09-20', 'saisie', 62000, 62000, 'EUR', NULL, NULL, '(Test) Vol Paris → Séoul', 'depense', 'voyage', 'main'),
  ('2026-11-24', 'saisie', 18500, 18500, 'EUR', NULL, NULL, '(Test) Vol Tokyo → Taipei', 'depense', 'voyage', 'main'),
  ('2026-10-22', 'saisie', 10000, 10000, 'EUR', NULL, NULL, '(Test) Change à l’aéroport', 'depense', 'vie', 'main'),
  ('2026-10-22', 'saisie', 625, 950000, 'KRW', 1520.4, 'bce', '(Test) Train AREX', 'depense', 'transport', 'main'),
  ('2026-10-22', 'saisie', 27624, 42000000, 'KRW', 1520.4, 'bce', '(Test) Guesthouse Séoul, 5 nuits', 'depense', 'hebergement', 'main'),
  ('2026-10-23', 'saisie', 2499, 3800000, 'KRW', 1520.4, 'bce', '(Test) Barbecue coréen', 'depense', 'vie', 'main'),
  ('2026-10-24', 'saisie', 816, 1240000, 'KRW', 1520.4, 'bce', '(Test) Supérette', 'depense', 'vie', 'main'),
  ('2026-10-25', 'saisie', 987, 1500000, 'KRW', 1520.4, 'bce', '(Test) Palais Gyeongbok', 'depense', 'vie', 'main'),
  ('2026-10-26', 'saisie', 4209, 6400000, 'KRW', 1520.4, 'bce', '(Test) Librairie', 'depense', 'vie', 'main'),
  ('2026-10-27', 'saisie', 1776, 2700000, 'KRW', 1520.4, 'bce', '(Test) Carte SIM', 'depense', 'vie', 'main'),
  ('2026-10-28', 'saisie', 1381, 2100000, 'KRW', 1520.4, 'bce', '(Test) Marché de Gwangjang', 'depense', 'vie', 'main'),
  ('2026-10-30', 'saisie', 3933, 5980000, 'KRW', 1520.4, 'bce', '(Test) KTX Séoul → Busan', 'depense', 'transport', 'main'),
  ('2026-10-30', 'saisie', 15128, 23000000, 'KRW', 1520.4, 'bce', '(Test) Hôtel Busan, 4 nuits', 'depense', 'hebergement', 'main'),
  ('2026-11-01', 'saisie', 2960, 4500000, 'KRW', 1520.4, 'bce', '(Test) Poissons au marché', 'depense', 'vie', 'main'),
  ('2026-11-02', 'saisie', 526, 800000, 'KRW', 1520.4, 'bce', '(Test) Laverie', 'depense', 'vie', 'main'),
  ('2026-11-03', 'saisie', 5162, 900000, 'JPY', 174.35, 'bce', '(Test) Ferry Busan → Fukuoka', 'depense', 'transport', 'main'),
  ('2026-11-04', 'saisie', 30000, 30000, 'EUR', NULL, NULL, '(Test) Retrait en euros changés', 'depense', 'vie', 'main'),
  ('2026-11-03', 'saisie', 15830, 2760000, 'JPY', 174.35, 'bce', '(Test) Hôtel Fukuoka, 3 nuits', 'depense', 'hebergement', 'main'),
  ('2026-11-04', 'saisie', 1032, 180000, 'JPY', 174.35, 'bce', '(Test) Ramen au yatai', 'depense', 'vie', 'main'),
  ('2026-11-05', 'saisie', 424, 74000, 'JPY', 174.35, 'bce', '(Test) Konbini', 'depense', 'vie', 'main'),
  ('2026-11-06', 'saisie', 27531, 4800000, 'JPY', 174.35, 'bce', '(Test) Ryokan Osaka, 4 nuits', 'depense', 'hebergement', 'main'),
  ('2026-11-07', 'saisie', 1377, 240000, 'JPY', 174.35, 'bce', '(Test) Takoyaki et okonomiyaki', 'depense', 'vie', 'main'),
  ('2026-11-08', 'saisie', 688, 120000, 'JPY', 174.35, 'bce', '(Test) Château d’Osaka', 'depense', 'vie', 'main'),
  ('2026-11-09', 'saisie', 946, 165000, 'JPY', 174.35, 'bce', '(Test) Pharmacie', 'depense', 'vie', 'main'),
  ('2026-11-10', 'saisie', 35561, 6200000, 'JPY', 174.35, 'bce', '(Test) Machiya Kyoto, 5 nuits', 'depense', 'hebergement', 'main'),
  ('2026-11-11', 'saisie', 1721, 300000, 'JPY', 174.35, 'bce', '(Test) Temples', 'depense', 'vie', 'main'),
  ('2026-11-13', 'saisie', 734, 128000, 'JPY', 174.35, 'bce', '(Test) Konbini', 'depense', 'vie', 'main'),
  ('2026-11-14', 'saisie', 5105, 890000, 'JPY', 174.35, 'bce', '(Test) Céramique', 'depense', 'shopping', 'main'),
  ('2026-11-15', 'saisie', 8127, 1417000, 'JPY', 174.35, 'bce', '(Test) Shinkansen Kyoto → Tokyo', 'depense', 'transport', 'main'),
  ('2026-11-15', 'saisie', 63091, 11000000, 'JPY', 174.35, 'bce', '(Test) Hôtel Tokyo, 10 nuits', 'depense', 'hebergement', 'main'),
  ('2026-11-17', 'saisie', 1835, 320000, 'JPY', 174.35, 'bce', '(Test) Izakaya', 'depense', 'vie', 'main'),
  ('2026-11-18', 'saisie', 8833, 1540000, 'JPY', 174.35, 'bce', '(Test) Vêtements', 'depense', 'shopping', 'main'),
  ('2026-11-19', 'saisie', 126, 22000, 'JPY', 174.35, 'bce', '(Test) Frais de retrait', 'depense', 'vie', 'main'),
  ('2026-11-20', 'saisie', 1204, 210000, 'JPY', 174.35, 'bce', '(Test) Supermarché', 'depense', 'vie', 'main'),
  ('2026-11-22', 'saisie', 1434, 250000, 'JPY', 174.35, 'bce', '(Test) eSIM Japon', 'depense', 'vie', 'main'),
  ('2026-11-25', 'saisie', 442, 16000, 'TWD', 36.24, 'bce', '(Test) Métro aéroport', 'depense', 'transport', 'main'),
  ('2026-11-25', 'saisie', 13245, 480000, 'TWD', 36.24, 'bce', '(Test) Auberge Taipei, 3 nuits', 'depense', 'hebergement', 'main'),
  ('2026-11-26', 'saisie', 883, 32000, 'TWD', 36.24, 'bce', '(Test) Marché de nuit', 'depense', 'vie', 'main'),
  ('2026-11-27', 'saisie', 400, 14500, 'TWD', 36.24, 'bce', '(Test) Supérette', 'depense', 'vie', 'main');

-- Une saisie « taux en attente » (sans montant en euros) : recalculée à l'ouverture du Tableau si le réseau répond
INSERT INTO budget_lignes (source, date_achat, montant_eur, montant_origine, devise, note, statut, categorie, classe_par) VALUES
  ('saisie', '2026-11-27', NULL, 25000, 'TWD', '(Test) Thé aux perles et pâtisseries', 'depense', 'vie', 'main');

-- Lignes « importées » inventées (l'import arrive en MB1) : un achat facturé en €, une recharge (Transfert), une ligne à classer
INSERT INTO budget_lignes (source, date_achat, date_debit, montant_eur, montant_origine, devise, libelle, commercant, statut, categorie, classe_par, facture_en_eur, empreinte) VALUES
  ('fortuneo', '2026-11-12', '2026-11-14', 4500, 4500, 'EUR', 'CARTE 12/11 BOUTIQUE FICTIVE KYOTO 45,00 EUR', 'BOUTIQUE FICTIVE', 'depense', 'vie', 'main', 1, 'test-1'),
  ('fortuneo', '2026-11-02', '2026-11-03', 50000, NULL, NULL, 'VIR REVOLUT FICTIF', 'REVOLUT', 'transfert', NULL, 'import', 0, 'test-2'),
  ('revolut', '2026-11-21', NULL, 1290, 2250, 'JPY', 'Magasin Inventé', 'MAGASIN INVENTE', NULL, NULL, NULL, 0, 'test-3');


-- Réservations à venir (MB2), inventées : la Booking colle à la ligne « BOOKING.COM » du faux relevé Fortuneo (96,00 €,
-- écart 1 %) et sera associée à l'import ; l'Agoda n'a pas de ligne ; l'« Autre » sert à « Payée sur place ».
INSERT INTO budget_reservations (plateforme, montant_origine, devise, montant_eur_estime, categorie, pays, date_prelevement, note) VALUES
  ('BOOKING.COM', 9500, 'EUR', 9500, 'hebergement', 'JP', '2026-11-17', '(Test) Hôtel fictif de Kyoto'),
  ('AGODA', 12000, 'USD', 11350, 'hebergement', 'TH', NULL, '(Test) Auberge inventée de Bangkok'),
  ('AUTRE', 500000, 'TWD', 13800, 'hebergement', 'TW', NULL, '(Test) Pension imaginaire de Tainan');
-- Un lecteur fictif, accepté (pour npm run test:acces : une session de lecteur ne doit JAMAIS ouvrir le budget)
INSERT OR REPLACE INTO lecteurs (id, prenom, email, statut, demande_le, decide_le, acces_jusquau, nb_visites) VALUES
  (9001, 'Lecteur fictif', 'lecteur-fictif@example.test', 'accepte', 1798000000000, 1798000000000, 4102444800000, 0);
