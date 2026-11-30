-- Données de TEST : un parcours inventé (départ de Paris + 6 étapes), en attendant les vraies étapes.
-- Les photos sont aléatoires (picsum.photos), sans rapport avec les lieux. Elles sont envoyées dans R2 par seed/charger.sh.
-- Rejouable : on vide d'abord les tables.
DELETE FROM photos;
DELETE FROM etapes;

INSERT INTO etapes (id, slug, titre, ville, pays, code_pays, date_debut, recit, latitude, longitude, fuseau, transport, est_depart) VALUES
  (1, 'paris',   'Départ',  'Paris',   'France', 'FR',       '2026-10-21', NULL, 48.8566, 2.3522, 'Europe/Paris', NULL, 1),
  (2, 'seoul',   'Séoul',   'Séoul',   'Corée du Sud', 'KR', '2026-10-22', '(Test) Premiers pas entre les palais et les ruelles de Bukchon. Le barbecue coréen à minuit est déjà une institution.', 37.5665, 126.978, 'Asia/Seoul', 'avion', 0),
  (3, 'busan',   'Busan',   'Busan',   'Corée du Sud', 'KR', '2026-10-30', '(Test) Le village coloré de Gamcheon, le marché aux poissons, et la mer enfin.', 35.1796, 129.0756, 'Asia/Seoul', 'train', 0),
  (4, 'fukuoka', 'Fukuoka', 'Fukuoka', 'Japon', 'JP',        '2026-11-03', '(Test) Arrivée au Japon en ferry. Les yatai au bord de la rivière servent les meilleurs ramen.', 33.5904, 130.4017, 'Asia/Tokyo', 'bateau', 0),
  (5, 'osaka',   'Osaka',   'Osaka',   'Japon', 'JP',        '2026-11-06', '(Test) Dotonbori la nuit et des takoyaki brûlants.', 34.6937, 135.5023, 'Asia/Tokyo', 'train', 0),
  (6, 'kyoto',   'Kyoto',   'Kyoto',   'Japon', 'JP',        '2026-11-10', '(Test) Les érables rougissent. Lever à 6 h pour avoir Fushimi Inari presque pour moi seul.', 35.0116, 135.7681, 'Asia/Tokyo', 'train', 0),
  (7, 'tokyo',   'Tokyo',   'Tokyo',   'Japon', 'JP',        '2026-11-15', '(Test) Shibuya, Shimokitazawa, et des konbini à chaque coin de rue.', 35.6762, 139.6503, 'Asia/Tokyo', 'train', 0);

-- Les 6 mêmes photos de test, réparties différemment selon les étapes
INSERT INTO photos (etape_id, cle_r2, largeur, hauteur, position) VALUES
  (2, 'test/1.jpg', 1600, 1067, 0), (2, 'test/2.jpg', 1600, 1067, 1), (2, 'test/3.jpg', 1600, 1067, 2), (2, 'test/4.jpg', 1600, 1067, 3),
  (3, 'test/5.jpg', 1600, 1067, 0), (3, 'test/6.jpg', 1600, 1067, 1),
  (4, 'test/3.jpg', 1600, 1067, 0),
  (5, 'test/2.jpg', 1600, 1067, 0), (5, 'test/4.jpg', 1600, 1067, 1), (5, 'test/6.jpg', 1600, 1067, 2),
  (7, 'test/1.jpg', 1600, 1067, 0), (7, 'test/2.jpg', 1600, 1067, 1), (7, 'test/3.jpg', 1600, 1067, 2),
  (7, 'test/4.jpg', 1600, 1067, 3), (7, 'test/5.jpg', 1600, 1067, 4), (7, 'test/6.jpg', 1600, 1067, 5);
