---
type: Architecture
title: Architecture du carnet de voyage
description: Vue d'ensemble technique de carnet-de-voyage (Astro sur Cloudflare Workers, D1, R2) — état réel du code (M2, M3 et M4 en ligne ; M5, les finitions, en cours ; module Budget : MB0 et MB1 en ligne) et briques prévues.
tags: [architecture, astro, cloudflare, d1, r2, globe.gl]
timestamp: 2026-11-28T20:00:00+09:00
---

# Architecture du carnet de voyage

> Ce document décrit **ce que le code contient aujourd'hui** (pages visiteur et administration en ligne depuis le 20/11 : connexion, tableau de bord, fiche d'étape, photos ; reste M5, les finitions).
> **Accès des lecteurs (Q77 à Q81)** : en ligne depuis le 22/11 ; carnet **privé depuis le 23/11** (réglage `CARNET_PRIVE` = « oui »). L'idée non décidée de M5 (mode avion complet, option B) n'est pas dans le schéma.
> **Module Budget** (suivi privé des dépenses, réservé au propriétaire ; spec `docs/budget/spec-budget.md`) : jalon **MB0 « Saisir et Tableau » en ligne depuis le 28/11** (version `fc82b3db`) ; **MB1 « Import et À classer » en ligne depuis le 28/11** (version `5755269a`) ; **4 catégories (B74) en ligne depuis le 30/11** (version `c08853f1`) ; **MB1 clos le 30/11** (premier import réel retombé sur le bilan) ; **MB2 « Réservations à venir et Export » en ligne depuis le 30/11** (version `c90a5054`)  ; **MB3 « Saisie hors ligne » en ligne depuis le 30/11** (version `18ee3957`) ; reste le test en mode avion sur l'iPhone.
> Références : spec du MVP · handoff (§0 = point de reprise) ·
> session de cadrage

## 1. Vue d'ensemble

```mermaid
flowchart LR
    Nav["Navigateur<br/>visiteurs (famille, amis)<br/>+ propriétaire (mobile)"]
    Worker["Worker Cloudflare<br/>Astro 7 (SSR)<br/>exemple.com"]
    D1[("Cloudflare D1<br/>SQLite · Drizzle")]
    R2[("Cloudflare R2<br/>photos")]
    Meteo["Open-Meteo<br/>météo + géocodage"]
    Resend["Resend<br/>liens magiques,<br/>accès des lecteurs"]

    Nav -- HTTPS --> Worker
    Worker -- "SQL (binding DB)" --> D1
    Worker -- "objets (binding PHOTOS)" --> R2
    Nav -- "fetch depuis le navigateur" --> Meteo
    Worker -- "API HTTP" --> Resend
```

- **Trait plein** : en place et en production.
- **Pointillés** : prévu dans la spec, pas encore codé.

Le site est **une seule application** : un Worker Cloudflare qui exécute Astro en rendu
serveur. Il lit les étapes dans **D1** et sert les photos stockées dans **R2**. Le navigateur
dessine le globe (globe.gl) et demande la météo à Open-Meteo. Il n'y a ni conteneur, ni serveur à gérer.

### Parcours d'une requête

```mermaid
sequenceDiagram
    participant N as Navigateur
    participant W as Worker (Astro)
    participant D as D1
    participant O as Open-Meteo

    N->>W: GET /
    W->>D: toutes les étapes + toutes les photos (2 requêtes Drizzle)
    D-->>W: lignes etapes / photos
    Note over W: construireParcours() : départ, dernière étape,<br/>trajets + km, jours, pays
    W-->>N: HTML (frise, pastilles, heure locale, données du globe en JSON)
    N->>W: GET /geo/globe-points.webp (continents en points, image pré-dessinée)
    N->>O: météo de la dernière étape + températures des séjours passés
    O-->>N: température + code météo ; minimales et maximales par jour
    N->>W: GET /photos/<clé> (si l'étape a des photos)
    W-->>N: image depuis R2 (cache 1 an, immutable)
```

## 2. Structure du projet

```
carnet-de-voyage/
├─ astro.config.mjs          # Astro : output 'server', adaptateur Cloudflare, barre de dev masquée
├─ wrangler.jsonc            # Worker : nom, domaine exemple.com, bindings D1 (DB) et R2 (PHOTOS)
├─ drizzle.config.ts         # Drizzle Kit : schémas src/db/schema.ts + schema-auth.ts + schema-budget.ts → migrations dans drizzle/
├─ worker-configuration.d.ts # Types générés par `wrangler types` (ne pas modifier à la main)
├─ tsconfig.json             # TypeScript strict (préréglage Astro), vérifié par `npm run check` (astro check)
├─ eslint.config.mjs         # Lint (ESLint) : règles recommandées JS, TypeScript et Astro ; espaces insécables acceptés dans les textes ; .claude/ ignoré (copies de travail des sessions Claude)
├─ package.json              # Scripts dev / build / test / check / lint / verifier / db:* / deploy
├─ src/
│  ├─ middleware.ts          #   Redirections http/www → https://exemple.com, accès à /admin, carnet privé et visites des lecteurs (src/lib/acces.ts), en-têtes de cache, HSTS, X-Robots-Tag
│  ├─ db/
│  │  ├─ schema.ts           #   Tables etapes (dont retour_de : retour à un lieu déjà visité, Q73), photos (transports : src/lib/transports.ts), lecteurs, liens_lecteurs, visites (Q77 à Q81)
│  │  ├─ index.ts            #   Export unique `db` (Drizzle sur env.DB)
│  │  ├─ schema-budget.ts    #   Budget : tables budget_lignes (MB0), budget_imports et budget_regles (MB1), budget_reservations (MB2) ; sans lien vers le carnet
│  │  ├─ budget.ts           #   Budget : contexte (voyage, date du jour), lignes, nombre à classer, enregistrer / annuler / supprimer une saisie, reclasser, rattacher, montant débité, taux en attente
│  │  ├─ budget-import.ts    #   Budget (MB1) : aperçu et import d'un relevé (une requête json_each), historique, annuler un import
│  │  ├─ budget-regles.ts    #   Budget (MB1) : classer une ligne (« cette ligne » ou « à chaque fois »), règles apprises : lister, modifier, supprimer
│  │  ├─ budget-reservations.ts # Budget (MB2) : réservations à venir : lister, ajouter (estimation au taux du jour), Payée sur place, supprimer, estimations en attente
│  │  ├─ schema-auth.ts      #   Tables de la connexion (Better Auth) : user, session, account, verification ; envois_connexion (limite d'envois, empreinte d'appareil)
│  │  ├─ envois-connexion.ts #   Limite des e-mails : réserve un envoi en une seule instruction (5 par 1/4 h et par appareil, 30 par jour ; compteur du jour séparé pour les demandes des lecteurs)
│  │  ├─ lecteurs.ts         #   Accès des lecteurs : demande, liens d'accès (empreintes), accepter, refuser, retirer, inviter, effacer, visites ; e-mails
│  │  ├─ cache-photos.ts     #   Cache Cloudflare des photos : adresse de la copie, durée (24 h), effacement à la suppression
│  │  ├─ ecritures-etapes.ts #   Écritures sur les étapes : créer, modifier, supprimer (+ photos), date du départ
│  │  ├─ ecritures-photos.ts #   Ajouter une photo (grande + miniature dans R2), en supprimer une
│  │  └─ requetes.ts         #   chargerParcours() : lit D1 et construit le parcours
│  ├─ lib/
│  │  ├─ acces.ts            #   Qui peut voir quoi : pages d'administration, pages du carnet privé, réglage CARNET_PRIVE, refus sans session, en-tête de cache de l'administration (+ acces.test.ts)
│  │  ├─ proprietaire.ts     #   Session du propriétaire vérifiée auprès de Better Auth (middleware) et revérifiée par chaque page et route du budget (accesBudget)
│  │  ├─ budget/             #   Budget, règles pures et testées : categories (listes fixes), devises (pays → devise, rangée de Saisir), rattachement (pays d'une ligne), tableau (totaux, nuits, moyennes), saisie (vérification d'une saisie, « Rattacher à… »), montants (entiers, affichage), taux (Frankfurter), requete (corps JSON, fichier envoyé), affichage (horodatage en clair) ; MB1 : releves (lecture QIF et CSV Fortuneo, CSV Revolut), commercant (commerçant, intermédiaires, plateformes, suggestion), signature (empreinte anti-doublon), classement (classement automatique, remboursements, « facturé en € », À classer) ; MB2 : reservations (formulaire, association à l'import, questions de l'aperçu, Payée sur place, total engagé), export (CSV) ; MB3 : hors-ligne (pays envoyé, issue d'un envoi ou d'une annulation, souvenir du dernier pays et de la dernière devise ; relit aussi public/sw-admin.js et le formulaire hors ligne) ; un .test.ts par fichier (montants.test.ts couvre aussi devises, classement.test.ts aussi signature) ; exemples/ : faux relevés écrits à la main
│  │  ├─ rechargement.ts     #   Rechargement au retour (Q83) : 30 s d'absence, garde-fous, adresse sans paramètres (+ rechargement.test.ts)
│  │  ├─ lecteurs.ts         #   Règles de l'accès des lecteurs : demande (prénom + adresse), suite à donner, 120 jours, visites, jetons, cookie signé, e-mails (+ lecteurs.test.ts)
│  │  ├─ carnet.ts           #   Réglages généraux (titre du carnet)
│  │  ├─ parcours.ts         #   Logique pure : départ, dernière étape, trajets, km (haversine), dates
│  │  ├─ parcours.test.ts    #   Tests de cette logique (npm test)
│  │  ├─ meteo.ts            #   Météo Open-Meteo, heure locale, résumé des séjours passés (navigateur ; + meteo.test.ts)
│  │  ├─ auth.ts             #   Configuration de Better Auth (lien magique + code à 6 chiffres)
│  │  ├─ connexion.ts        #   Durées, limite d'envois, empreinte d'appareil, adresse du propriétaire, contenu de l'e-mail (+ connexion.test.ts)
│  │  ├─ email.ts            #   Envoi d'e-mail : Mailpit en local, Resend en production
│  │  ├─ redirection.ts      #   Redirection qui garde les cookies de session
│  │  ├─ photos.ts           #   Règles sur les fichiers photo, « 3 photos » (+ photos.test.ts)
│  │  ├─ identifiants.ts     #   Lecture sûre d'un numéro d'étape dans une adresse (+ identifiants.test.ts)
│  │  ├─ fiche-etape.ts      #   Adresse (slug), vérification du formulaire d'étape et de la mini-fiche « retour » (+ fiche-etape.test.ts)
│  │  ├─ lieux.ts            #   Lieu proposé par le géocodage d'Open-Meteo (type LieuOpenMeteo) et sa nature : ville, île, région… (+ lieux.test.ts)
│  │  └─ transports.ts       #   Liste des moyens de transport (base, formulaires, tests)
│  ├─ scripts/
│  │  ├─ file-envoi.ts       #   File d'envoi des photos qui survit (Q75) : IndexedDB du téléphone, reprise automatique
│  │  ├─ file-saisies.ts     #   Budget (MB3) : file des dépenses saisies sans réseau (IndexedDB), envoi à l'ouverture, au retour du réseau et dans l'application
│  │  ├─ rafraichir-au-retour.ts # Tableau de bord et Lecteurs rechargés en revenant dans l'application (Q83 ; règles : src/lib/rechargement.ts)
│  │  ├─ globe.ts            #   Globe 3D : continents en points (image), arcs, repère, rotation à la souris sur ordinateur, pause hors écran (sans plein écran ni zoom, Q84)
│  │  ├─ carte-pays.ts       #   Carte du pays sur la page d'une étape (MapLibre)
│  │  └─ compression-photo.ts #  Compression des photos dans le navigateur (orientation, 2 560 / 800 px, WebP ou JPEG, sans GPS) et envoi avec progression
│  ├─ layouts/
│  │  ├─ Base.astro          #   <head> (emplacement « head » pour les balises propres à une page), police Inter, couleurs du design D
│  │  ├─ Admin.astro         #   Mise en page des pages d'administration
│  │  └─ Budget.astro        #   Celle de l'administration + barre d'onglets du budget (Tableau, Saisir, À classer avec sa pastille, Plus)
│  ├─ components/
│  │  ├─ carnet/             #   LigneTrajet (pastille de transport), HeureMeteo, icônes Lucide
│  │  ├─ budget/             #   FeuilleRegle : panneau « ce commerçant à chaque fois, ou cette ligne seulement ? » ; CarteEngage : « Engagé pour la suite »
│  │  └─ admin/              #   FicheEtape (fiche rapide, variante C) ; FicheRetour (retour à un lieu : date + transport) ; SaisiesEnAttente (budget MB3 : service worker, storage.persist, bandeau « dépenses gardées ») ; EnvoisEnAttente (bannière « photos en attente », dans Admin.astro) ; PhotosEtape (grille, ajout multiple, file d'envoi)
│  └─ pages/
│     ├─ index.astro         #   Accueil : globe + frise (design D)
│     ├─ etapes/[slug].astro #   Page d'une étape : récit, galerie, visionneuse plein écran
│     ├─ journal-de-bord.ts  #   Redirection 301 vers le journal, devenu un chapitre d'le journal de l’auteur (24/11)
│     ├─ acces/              #   index (demande d'accès : prénom + adresse) et lien (« Ouvrir le carnet », lien reçu par e-mail)
│     ├─ admin/budget/       #   Budget : index (Tableau), saisir, lignes/index (lignes d'une catégorie), lignes/[id] (carte d'une ligne), enregistrer et annuler (JSON) ; MB1 : a-classer, plus, regles, import/index (Import et historique), import/apercu, import/enregistrer, import/annuler ; MB2 : reservations (Réservations à venir), export/index (Export), export/fichier (le CSV)
│     ├─ admin/              #   connexion, tableau de bord (avec la barre « Budget », sans chiffre), lecteurs (demandes, invitations, accès, visites), déconnexion, etapes/nouvelle, etapes/[id] (modifier + photos), etapes/[id]/supprimer, etapes/[id]/photos (réception), etapes/[id]/photos/[photoId]/supprimer
│     ├─ api/auth/magic-link/verify.ts # Lien reçu par e-mail : seule adresse technique de Better Auth ouverte au public
│     └─ photos/[...cle].ts  #   Sert une photo depuis R2
├─ drizzle/                  # Migrations SQL (ne jamais modifier une migration existante)
│  ├─ 0000_creation_etapes_photos.sql
│  ├─ 0001_trajet_et_depart.sql
│  ├─ 0002_code_pays.sql
│  ├─ 0003_tables_connexion.sql
│  ├─ 0004_miniatures.sql
│  ├─ 0005_envois_connexion.sql
│  ├─ 0006_empreinte_appareil.sql
│  ├─ 0007_retours.sql         #   colonne retour_de (Q73), suppression en cascade avec l'étape d'origine
│  ├─ 0008_cle_envoi.sql       #   colonne photos.cle_envoi unique (Q75) : une photo n'est jamais enregistrée deux fois
│  ├─ 0009_lecteurs.sql        #   tables lecteurs, liens_lecteurs (empreintes des liens), visites (Q77 à Q81)
│  ├─ 0010_budget_lignes.sql   #   Budget MB0 : table budget_lignes (toutes ses colonnes)
│  ├─ 0011_budget_imports_regles.sql # Budget MB1 : budget_imports, budget_regles, clé étrangère import_id (budget_lignes reconstruite)
│  ├─ 0012_categories_b74.sql  #   Budget B74 : catégories des lignes et des règles converties vers les 4 nouvelles
│  ├─ 0013_budget_reservations.sql # Budget MB2 : table budget_reservations (ligne_id unique, mise à vide si la ligne disparaît)
│  └─ meta/                  #   Journal et instantanés du schéma (Drizzle Kit)
├─ scripts/
│  ├─ verifier-acces-admin.mjs #  Vérification de sécurité (npm run test:acces) : l'administration, le budget (sans connexion, session de lecteur, adresses piégées) et les adresses de connexion (et le carnet, s'il est privé) restent fermés sans accès
│  ├─ generer-globe-points.mjs #  Fabrique public/geo/globe-points.webp (à relancer seulement si le style ou la carte change)
│  └─ geo/pays.geojson       #   Contours des pays (Natural Earth 1:110m) : source de l'image des points (plus servis au navigateur depuis Q84)
├─ seed/
│  ├─ etapes-reelles.sql     #   Vraies étapes (VIDE les tables : ne plus lancer en ligne après M3)
│  ├─ etapes-test.sql        #   Parcours inventé Paris → Tokyo pour le développement
│  ├─ photos-test/           #   6 photos aléatoires (picsum) pour la galerie
│  ├─ charger.sh             #   Charge les données de test (--local ou --remote)
│  ├─ budget-test.sh         #   Faux voyage du budget, LOCAL SEULEMENT : etapes-test.sql + budget-test.sql (remplace les étapes locales)
│  └─ budget-test.sql        #   Étape Taipei, dépenses inventées (saisies, taux en attente, lignes « importées »), lecteur fictif 9001 pour test:acces ; vide aussi imports et règles
├─ public/
│  ├─ geo/globe-points.webp  #   Continents en points, image 2048 × 1024 enroulée sur le globe (265 Ko, fabriquée par scripts/generer-globe-points.mjs)
│  ├─ admin.webmanifest      #   Raccourci d'administration sur l'écran d'accueil (+ admin-icone-*.png/.svg)
│  ├─ sw-admin.js            #   Budget MB3 : service worker de portée /admin ; sans réseau, affiche le formulaire vide ; ne garde que lui
│  ├─ hors-ligne/saisie.html #   Budget MB3 : formulaire de saisie sans réseau, autonome, sans aucune donnée (range la dépense sur le téléphone)
│  └─ robots.txt             #   Disallow: /
└─ docs/                     # (non publié : notes de travail de l’auteur)
```

## 3. Composants

| Composant | Rôle | Technologies | Point d'entrée |
|---|---|---|---|
| **Application web** | Rend les pages et sert les photos | Astro 7, `@astrojs/cloudflare` 14, TypeScript strict | `@astrojs/cloudflare/entrypoints/server` (voir `wrangler.jsonc`) |
| **Middleware** | Redirige `http://` et `www` vers `https://exemple.com` ; protège l'administration et, si `CARNET_PRIVE` = « oui », le carnet ; note les visites des lecteurs ; en-têtes de cache (pages « private, no-cache ») ; ajoute HSTS et interdit l'indexation | `astro:middleware` | `src/middleware.ts` |
| **Accès aux données** | Point d'accès unique à D1 ; lectures du parcours ; écritures de l'administration (créer, modifier, supprimer une étape avec effacement des fichiers R2, date du départ) | Drizzle ORM (`drizzle-orm/d1`), API R2 | `src/db/index.ts`, `src/db/requetes.ts`, `src/db/ecritures-etapes.ts`, `src/db/ecritures-photos.ts` |
| **Logique du parcours** | Départ, dernière étape (date d'arrivée la plus récente), trajets et km, jours, pays, dates affichées | TypeScript pur, testé avec `node --test` | `src/lib/parcours.ts` |
| **Globe** | Continents en points (image pré-dessinée), arcs (haut pour l'avion, rasant sinon), repère lumineux ; fixe sur téléphone, rotation à la souris sur ordinateur (plein écran et zoom retirés le 23/11, Q84) ; programme chargé après la page, en pause hors écran ; sur ordinateur, recul calculé selon la largeur de sa colonne | globe.gl (three.js) | `src/scripts/globe.ts` |
| **Heure et météo** | Heure locale (serveur puis navigateur) et météo de la dernière étape ; « Météo min → max » des séjours passés | `Intl.DateTimeFormat`, Open-Meteo | `src/lib/meteo.ts`, `src/components/carnet/HeureMeteo.astro` |
| **Icônes** | Transports et météo, au trait, rendues en SVG par le serveur | `@lucide/astro` 1.68.0 (version figée) | `src/components/carnet/` |
| **Drapeaux** | Petit drapeau SVG d'après `code_pays`, rendu par le serveur | `country-flag-icons` 1.6.20 | `src/components/carnet/Drapeau.astro` |
| **Carte du pays** | Carte 2D de la page d'étape : étapes du pays, trajets avec icônes, liens vers les autres étapes | MapLibre GL 6.16.0 (worker préparé par Vite), fond OpenFreeMap « Positron » | `src/scripts/carte-pays.ts`, `src/components/carnet/CartePays.astro` |
| **Connexion** | Lien magique et code à 6 chiffres dans un même e-mail, session de 30 jours, `/admin` protégé | Better Auth 1.7.17 (modules `magicLink`, `emailOTP`), adaptateur Drizzle sans transactions | `src/lib/auth.ts`, `src/middleware.ts`, `src/pages/admin/`, `src/pages/api/auth/magic-link/verify.ts` |
| **Accès des lecteurs** | Demande (prénom + adresse), validation par le propriétaire, lien d'accès à usage unique (7 jours) qui ouvre le carnet 120 jours, renouvellement simple, invitations, retrait immédiat, visites | Cookie signé HMAC-SHA256 revérifié en base, jetons aléatoires (seule l'empreinte est gardée) | `src/lib/lecteurs.ts`, `src/db/lecteurs.ts`, `src/pages/acces/`, `src/pages/admin/lecteurs.astro` |
| **E-mails** | Lien et code de connexion ; demande à valider (au propriétaire) ; lien d'accès (le seul e-mail du lecteur, Q82) | Mailpit (local, API HTTP) / Resend (production) | `src/lib/email.ts`, `src/lib/lecteurs.ts` |
| **Route photos** | Lit un objet R2 et le renvoie avec cache long | API Workers R2 | `src/pages/photos/[...cle].ts` |
| **Fichiers statiques** | Favicon, `robots.txt`, image du globe en points, assets compilés | Binding `ASSETS` (dossier `dist/`) | `public/` |

**Accès aux ressources Cloudflare** : `import { env } from 'cloudflare:workers'`. L'ancien
`Astro.locals.runtime` est obsolète.

## 4. Stockage des données

### Cloudflare D1 — binding `DB`

- **Type** : SQLite géré par Cloudflare. Base `travel-journal`, région Europe de l'Ouest (`weur`).
- **Contenu** : les étapes du voyage (dont le point de départ, Paris), la liste de leurs photos, les lecteurs et leurs visites ; le budget : lignes (MB0), imports et règles apprises (MB1).
- **Schéma** : `src/db/schema.ts`, `src/db/schema-auth.ts` et `src/db/schema-budget.ts` → migrations `0000_creation_etapes_photos`, `0001_trajet_et_depart`, `0002_code_pays`, `0003_tables_connexion`, `0004_miniatures`, `0005_envois_connexion`, `0006_empreinte_appareil`, `0007_retours`, `0008_cle_envoi`, `0009_lecteurs`, `0010_budget_lignes`, `0011_budget_imports_regles`, `0012_categories_b74` (conversion de données seulement) et `0013_budget_reservations`.

```mermaid
erDiagram
    etapes ||--o{ photos : "contient (suppression en cascade)"
    etapes {
        integer id PK
        text slug UK "généré depuis la ville, ne change plus"
        text titre
        text ville
        text pays
        text code_pays "ISO 2 lettres, pour le drapeau"
        text date_debut "AAAA-MM-JJ, date d'arrivée"
        text date_fin "facultative : sinon déduite de l'étape suivante"
        text recit
        real latitude
        real longitude
        text fuseau "ex. Asia/Tokyo"
        text transport "avion, train, bus, bateau (affiché Ferry), voiture, autre"
        integer est_depart "1 pour Paris, une seule ligne"
        integer retour_de FK "retour à un lieu déjà visité (Q73)"
        text cree_le
        text modifie_le
    }
    photos {
        integer id PK
        integer etape_id FK
        text cle_r2 "grande version dans R2 (2 560 px)"
        text cle_miniature "miniature dans R2 (800 px), vide pour les anciennes photos"
        integer largeur "px"
        integer hauteur "px"
        integer position "ordre d'affichage"
        text cree_le
    }
```

**Retours (Q73)** : un retour à un lieu déjà visité est une ligne d'`etapes` de plus, avec `retour_de` = l'étape d'origine ; il n'a que sa date et son transport (nom, pays, position et fuseau recopiés de l'origine, mis à jour avec elle). Le parcours reste chronologique (trajets, km, arcs) ; `friseDuParcours()` regroupe l'affichage par lieu (`src/lib/parcours.ts`). L'adresse d'un retour (`/etapes/kanazawa-2`) redirige vers celle du lieu.

**Lecteurs (Q77 à Q81, migration `0009`)** : `lecteurs` (prénom, adresse en minuscules, unique ; statut `en-attente`, `accepte`, `refuse` ou `retire` ; demandé le, décidé le, accès jusqu'au (vide tant que le lien n'a pas servi), dernière visite, nombre de visites) ; `liens_lecteurs` (empreinte SHA-256 du jeton, expire le, utilisé le) ; `visites` (une ligne par visite, une même personne revenue dans la demi-heure compte une fois ; effacées après 120 jours). Liens et visites partent avec le lecteur (cascade).

**Budget (MB0, migration `0010`)** : `budget_lignes`, une ligne par dépense saisie (et, dès MB1, par ligne de relevé importée). Montants en **entiers** (centimes d'euro, centièmes de devise) ; montant en euros vide = « taux en attente » ; taux et sa source (`bce`, `moyenne`, `debite`) ; statut, catégorie (nom court), qui l'a classée ; pays et date choisis à la main (vides = déduits) ; clé d'envoi unique (saisie) et empreinte unique (ligne importée). Le **pays** d'une ligne n'est jamais rangé : il est recalculé d'après les étapes (`src/lib/budget/rattachement.ts`). Aucune clé étrangère vers les tables du carnet. **MB1 (migration `0011`)** : `budget_imports` (banque, importé le, période, nombre de lignes ; supprimer un import supprime ses lignes, clé étrangère en cascade) et `budget_regles` (commerçant unique → statut et catégorie). Pour poser cette clé étrangère, SQLite a dû **reconstruire** `budget_lignes` ; au moment de la suppression de l'ancienne table, il remet à vide les `origine_id` qui la désignent : sans danger tant qu'aucune ligne n'a d'origine, à ne pas refaire une fois des lignes importées. Détail des colonnes : spec du budget §5.

**Budget (MB2, migration `0013`)** : `budget_reservations`, une ligne par réservation à venir (plateforme, montant et devise, estimation en euros au taux du jour, catégorie, pays, date de prélèvement, note). `ligne_id` la relie à la ligne qui l'a payée (ligne importée associée, ou saisie de « Payée sur place ») ; vide = « à venir ». Si cette ligne disparaît (import annulé, saisie supprimée), `ligne_id` est mis à vide et la réservation redevient à venir.

Better Auth a ses propres tables (migration `0003`) : `user` (le propriétaire, une seule ligne possible), `session` (connexions en cours), `account` (moyens de connexion) et `verification` (liens et codes en attente, stockés sous forme d'empreinte). Noms anglais imposés par la bibliothèque.

### Cloudflare R2 — binding `PHOTOS`

- **Type** : stockage d'objets compatible S3. Bucket `travel-journal-photos`, région `weur`.
- **Contenu** : les fichiers photo, deux par photo : `etapes/<slug>/<uuid>.webp` (2 560 px) et `etapes/<slug>/<uuid>-mini.webp` (800 px), ou `.jpg` si le navigateur ne produit pas de WebP. Compressés et débarrassés des métadonnées (GPS) dans le navigateur avant l'envoi ; le serveur revérifie format, poids et dimensions. Vide en ligne pour l'instant (M4).
- **Accès** : uniquement via le Worker, pas d'adresse R2 publique. Lecture : `/photos/...` (en-tête `nosniff`) ; écriture : envoi d'une photo depuis l'administration ; effacement : suppression d'une photo ou d'une étape (`env.PHOTOS.delete`), en gardant les fichiers encore utilisés ailleurs.

### Autres bindings

L'adaptateur Astro crée aussi un KV `SESSION` et un binding `IMAGES`. Ils n'apparaissent pas
dans `wrangler.jsonc` et **ne sont pas utilisés** dans le code.

## 5. Services externes

| Service | Rôle | Méthode | État |
|---|---|---|---|
| **OpenFreeMap** | Fond de carte vectoriel de la carte du pays (style Positron) | Tuiles chargées par le navigateur, sans clé ni compte ; crédits OpenMapTiles / OpenStreetMap affichés | ✅ En place |
| **Cloudflare** (Workers, D1, R2, DNS) | Hébergement, base, photos, domaine `exemple.com` | Bindings Workers, Wrangler | ✅ En place |
| **GitHub** | Code source (`nguillemars/travel-journal`, public) | git | ✅ En place |
| **Open-Meteo** | Météo de la dernière étape ; géocodage des villes dans la fiche d'étape (suggestions) | Appels HTTP depuis le navigateur, sans clé | ✅ En place |
| **Better Auth** | Connexion du propriétaire par lien magique ou code | Bibliothèque dans le Worker, tables dans D1 | ✅ En place (en ligne depuis M4, 20/11) |
| **Resend** | Envoi des e-mails en production (plan gratuit, 100 par jour) : connexion du propriétaire, demandes et liens d'accès des lecteurs. Expéditeur `carnet@exemple.com` (DKIM/SPF vérifiés). Remplace ZeptoMail, devenu payant | API HTTP | ✅ En place (M4, 20/11) |
| **Frankfurter** | Taux de change de référence (BCE, sinon moyenne de banques centrales) pour les saisies du budget en devise | Appel HTTP **par le Worker** (`/v2/rate/EUR/<devise>?date=…`), sans clé ; seules la devise et la date partent, jamais le montant ; délai de 4 s, sinon « taux en attente » | ✅ En place (MB0, 28/11) |
| **Mailpit** | Boîte de réception locale pour le développement | API HTTP `localhost:8025/api/v1/send`, interface `localhost:8025` (`brew services start mailpit`) | ✅ En place (local) |

Cloudflare injecte aussi son script de statistiques (Web Analytics, `beacon.min.js`), que le
navigateur bloque (empreinte d'intégrité invalide). Ce n'est pas notre code et le site n'en souffre pas.

## 6. Déploiement et infrastructure

- **Fournisseur** : Cloudflare. D1 et R2 en Europe de l'Ouest, près des lecteurs en France.
- **Exécution** : un Worker `travel-journal`, domaines personnalisés `exemple.com` et
  `www.exemple.com` (DNS et certificats HTTPS créés par Cloudflare). `www` est redirigé
  vers `exemple.com` par le middleware.
- **Adresses désactivées** : `workers_dev: false` et `preview_urls: false`. Le site n'est
  accessible que par son domaine.
- **Drapeau de compatibilité** : `global_fetch_strictly_public` (un `fetch` sortant ne peut
  pas viser une adresse interne).
- **Docker** : non utilisé.
- **Mise en production** : manuelle, depuis le Mac, après fusion de `development` dans `main`.

  ```bash
  npm test                    # logique du parcours, de la connexion, des photos et de la fiche d'étape
  npm run db:migrate:remote   # si le schéma a changé
  npm run deploy              # astro build && wrangler deploy
  ```

- **CI/CD** : aucune (pas de `.github/workflows`).
- **Observabilité** : `observability.enabled: true` dans `wrangler.jsonc` (journaux du
  Worker dans le tableau de bord Cloudflare).

### Environnements

| | Local (Mac) | Production |
|---|---|---|
| Lancement | `npm run dev` → `localhost:4321` (`--host` pour le voir depuis un téléphone sur le même Wi-Fi) | Cloudflare Workers → https://exemple.com |
| D1 et R2 | Simulés par Wrangler dans `.wrangler/state` | Vrais services Cloudflare |
| Migrations | `npm run db:migrate:local` | `npm run db:migrate:remote` (en ligne : jusqu'à `0011`, le 28/11) |

## 7. Sécurité

- **Authentification** (propriétaire, en ligne depuis M4) : Better Auth, **lien magique et code à 6 chiffres dans le même e-mail**,
  valables 10 minutes, usage unique, code annulé au 3ᵉ essai faux ; liens et codes stockés sous forme d'empreinte.
  Seule l'adresse `PROPRIETAIRE_EMAIL` reçoit un e-mail ; aucun compte ne peut être créé pour une autre adresse
  (crochet `user.create.before`). Réponse identique **et aussi rapide** pour toutes les adresses : la page n'attend pas
  l'envoi, qui se poursuit en parallèle (`waitUntil`). Session de 30 jours, cookie `httpOnly`, `Secure` forcé en production.
- **Autorisation** : dans `src/middleware.ts`, d'après le **modèle de la page réellement choisie par Astro** (`routePattern`, ex. `/admin/etapes/[id]`), jamais le chemin brut : toute page sous `/admin` (sauf `/admin/connexion`)
  exige une session appartenant au propriétaire (`src/lib/acces.ts`, testé). **Deuxième verrou** : chaque page et adresse d'administration revérifie `locals.proprietaire` ; une seule réponse de refus partagée (`refusSansSession` : JSON « session expirée » pour un script, retour à la connexion pour une page). Vérification permanente : `npm run test:acces` (14 vérifications pour l'administration, dont 11 tentatives d'attaque comme `/%61dmin`, `/%2561dmin`, `//admin` ; faille trouvée et corrigée le 20/11 avant mise en ligne ; 23 pour les adresses techniques de connexion ; 1 pour la redirection de l'ancien journal ; plus 11 pour le carnet privé quand il est actif ; pour le budget, MB0 puis MB1 : 219 en tout) ; les réponses `/admin`, budget compris, ne sont jamais mises en cache (`Cache-Control: private, no-store`), **refus et redirection vers la connexion compris** (correctif MB0 : la redirection partait sans cet en-tête).
- **Adresses techniques de connexion** : seule `GET /api/auth/magic-link/verify` (le lien reçu par e-mail) existe ; la page de connexion et la déconnexion appellent Better Auth directement, côté serveur. Faille trouvée et corrigée le 24/11 (en ligne le jour même) : une route « attrape-tout » (`/api/auth/[...tout]`) ouvrait toute l'API de Better Auth, donc la fabrication de codes à 6 chiffres sans e-mail et sans la limite Q62, avec 3 nouveaux essais à chaque code (la limite de débit de Better Auth est inactive dans le Worker : `NODE_ENV` n'y est pas défini). Sans cette route, les codes ne naissent que dans la page de connexion : 30 par 24 heures, donc 90 essais au plus par 24 heures sur un million de codes possibles. **Ne jamais remettre de route attrape-tout** (vérifié par `npm run test:acces`).
- **Carnet privé (Q77 à Q81)** : réglage `CARNET_PRIVE` (`wrangler.jsonc`, « oui » depuis le 23/11). À « oui », le middleware réserve l'accueil, les pages d'étape **et les photos** (même modèle de page `routePattern`) aux lecteurs acceptés et au propriétaire connecté ; sinon : page de demande (`/acces`) ou 401 pour une photo. L'adresse de l'ancien journal de bord (`/journal-de-bord`) reste publique : elle renvoie vers le journal de l’auteur (Q78). Accès d'un lecteur : cookie `carnet_lecteur` (`httpOnly`, `SameSite=Lax`, `Secure` en production) = numéro + fin de validité + signature HMAC-SHA256 (clé tirée de `BETTER_AUTH_SECRET`), comparée en temps constant, **revérifiée en base à chaque visite** (statut et fin des 120 jours) : retirer un accès est immédiat. Lien d'accès : 32 octets aléatoires, seule l'empreinte est gardée, 7 jours, une seule fois, utilisé seulement au toucher de « Ouvrir le carnet » (formulaire : une messagerie qui « visite » le lien ne le gaspille pas) ; refuser ou retirer annule les liens pas encore utilisés. Demande d'accès : même réponse et même délai pour toutes les adresses (rien n'indique qui a déjà accès), même limite d'envois que la connexion avec un compteur du jour séparé (des demandes ne bloquent jamais l'e-mail de connexion du propriétaire). Pages du carnet en `private, no-cache` (toujours la dernière version, jamais dans un cache partagé) ; photos du carnet privé en `private`.
- **Accès payant (Stripe, réglage `PAIEMENT`)** : prix libre (minimum `PAIEMENT_MINIMUM`), paiement unique sur Stripe Checkout, accès ouvert aussitôt pour 120 jours, sans validation du propriétaire ; les lecteurs invités ou acceptés restent gratuits (colonne `lecteurs.payant`). Stripe est appelé en HTTP, sans bibliothèque (`src/db/paiements.ts`, règles pures et testées dans `src/lib/paiement.ts`). Un paiement est traité par **deux chemins**, le premier arrivé gagne : le webhook `/api/stripe/webhook` (signature HMAC-SHA256 `STRIPE_WEBHOOK_SECRET` vérifiée en temps constant, 5 minutes de tolérance, avant toute lecture en base) et la page de retour `/acces/merci`, qui **relit la session auprès de Stripe** (l'identifiant de l'adresse n'est jamais cru sur parole) et ne pose le cookie que dans les 24 h qui suivent le paiement. **Idempotent** : `paiements.session_stripe` est unique, et l'accès n'est ouvert que dans la même transaction (`db.batch`) que l'enregistrement du paiement : un paiement rejoué ne prolonge jamais l'accès deux fois. Seules les sessions marquées `metadata.carnet = acces-lecteur`, payées, en euros, sont retenues. Un accès payé ne se renouvelle pas gratuitement (ni par « Recevoir mon lien », ni par un lien d'accès, qui ouvre seulement le carnet sur un autre appareil jusqu'à la fin payée). Adresse refusée ou retirée : paiement impossible ; si elle paie quand même (accès fermé pendant le paiement), pas d'accès, paiement « à rembourser » et e-mail au propriétaire. Journaux : codes d'erreur seulement (`paiement:webhook-echec`, `stripe:checkout:401`), jamais d'adresse ni de montant. `npm run test:acces` essaie le webhook sans signature, avec une signature inventée, ancienne ou mal formée, et la page de retour avec des sessions inventées.
- **Budget (MB0)** : finances personnelles, réservées au propriétaire. **Double verrou** : le middleware (premier verrou) et, dans **chaque** page et route de `/admin/budget`, `accesBudget` (`src/lib/proprietaire.ts`), qui exige `locals.proprietaire` **et revérifie la session** auprès de Better Auth. Adresses JSON (`enregistrer`, `annuler`) : `Content-Type: application/json` exigé (415 sinon : un formulaire d'un autre site ne peut pas l'imiter sans passer par CORS), 4 Ko au plus, tout revérifié côté serveur (`src/lib/budget/saisie.ts`). Formulaires de la carte d'une ligne : `checkOrigin` d'Astro, valeurs comparées à des listes fixes. Journaux : un code d'erreur seulement (`budget:taux-en-attente`), jamais de montant ni de libellé. Taux : seules la devise et la date partent chez Frankfurter, adresse fixe. `npm run test:acces` essaie chaque adresse du budget sans connexion, avec un faux cookie de connexion et avec une **vraie session de lecteur** (en local, cookie signé pour le lecteur fictif du faux voyage ; en ligne, `COOKIE_LECTEUR` à fournir), plus des adresses piégées (`/admin%2Fbudget`, `/ADMIN/budget`, `/admin/./budget`…). Le faux voyage (`seed/budget-test.sh`) ne vise que la base locale. **Import (MB1)** : fichier de 2 Mo au plus, envoyé en `multipart` (bloqué s'il vient d'un autre site : `checkOrigin`), lu **en mémoire** puis oublié (jamais dans R2, D1 ni Git) ; les lignes partent en une requête paramétrée (`json_each(?)`, texte SQL fixe) ; les libellés du relevé ne sont affichés qu'échappés (Astro, `textContent`).
- **Suppression d'une étape** : base d'abord (cascade sur ses photos), puis fichiers R2 non utilisés par une autre étape (un échec n'affiche pas d'erreur : fichiers orphelins sans gravité) ; le départ est protégé (pas de bouton, refus côté serveur) ; un numéro d'étape bricolé dans l'adresse est refusé proprement. Les formulaires venant d'un autre site sont bloqués par Astro (`checkOrigin`).
- **Limites connues** (acceptées) : un code et un lien du même e-mail sont chacun à usage unique, mais utiliser
  l'un ne désactive pas l'autre ; seul le dernier code demandé est valable. Limite au nombre de
  demandes de code (Q62) : 5 e-mails par quart d'heure **par appareil** et 30 par jour en tout (table `envois_connexion` : heure d'envoi et empreinte SHA-256 salée de l'adresse IP, jamais l'IP ; effacées après un jour). Compter et noter se font en une seule instruction SQL, donc des demandes simultanées ne dépassent pas la limite. Un envoi réservé compte même si l'e-mail échoue. Quelqu'un qui connaît l'adresse du propriétaire peut encore le **gêner** (pas entrer) : annuler son code par trois essais faux (le lien du même e-mail marche toujours), ou épuiser les 30 e-mails du jour depuis plusieurs connexions internet (une session déjà ouverte n'est pas touchée).
- **Visibilité** : le carnet est caché des moteurs de recherche de trois façons :
  balise `<meta name="robots">`, en-tête `X-Robots-Tag` (`src/middleware.ts`) et
  `public/robots.txt`. Le dépôt public ne contient que des données d'exemple (`seed/`) : les vraies étapes et photos, qui diraient où se trouve le voyageur, ne vivent que dans la base et le stockage de chaque installation.
- **Transport** : HTTPS obligatoire. Certificat géré et renouvelé par Cloudflare. En
  production, le middleware redirige (301) toute requête `http://` ou sur `www.exemple.com`
  vers `https://exemple.com`, en conservant le chemin, et ajoute l'en-tête
  `Strict-Transport-Security: max-age=31536000` (HSTS). Les fichiers statiques de `public/`
  sont servis directement par Cloudflare, sans passer par le middleware.
- **Injection** : les textes saisis (ville, récit) sont insérés avec `textContent` côté navigateur
  et échappés par Astro côté serveur ; le JSON des photos est protégé contre `</script>`.
- **Secrets** : `BETTER_AUTH_SECRET`, `PROPRIETAIRE_EMAIL`, `MAILPIT_URL` (local) et `RESEND_API_KEY`
  (production). `BETTER_AUTH_URL` n'est pas secret : `https://exemple.com` dans `wrangler.jsonc` (`vars`), remplacé en local par `.dev.vars`. En local dans `.dev.vars` (ignoré par git, lisible par le seul propriétaire du Mac) ; en
  production via `wrangler secret put` (M4). Sans clé Resend, l'envoi échoue clairement en production.
- **File d'envoi qui survit (Q75)** : les photos choisies sont rangées dans IndexedDB (base `carnet-envois`) avant compression et envoi ; retirées une fois arrivées ; reprise à l'ouverture de toute page d'administration, au retour du réseau (`online`) et au retour sur l'application. `issueDeLEnvoi` (src/lib/photos.ts, testé) décide : arrivée, attendre le réseau, attendre la reconnexion, ou mettre de côté (refus, ou 5 pannes du serveur ; une coupure de réseau ne compte pas). Chaque photo porte une clé d'envoi (UUID) : colonne `photos.cle_envoi` unique (migration `0008`), le serveur renvoie la photo déjà reçue au lieu d'en créer une deuxième.
- **Cache des photos** : `/photos/<clé>` garde une copie dans le cache Cloudflare le plus proche du visiteur (`caches.default`, M5), **valable 24 h** (`src/db/cache-photos.ts`) : une photo supprimée cesse d'être visible partout au bout de 24 h au plus ; la suppression efface aussi tout de suite la copie du centre le plus proche du propriétaire. En-tête `X-Carnet-Cache: HIT` ou `MISS`.
- **Photos** : réencodées dans le navigateur avant l'envoi (`src/scripts/compression-photo.ts`), ce qui
  efface les métadonnées (position GPS, appareil). Le serveur revérifie format (WebP ou JPEG), poids et
  dimensions ; le type enregistré dans R2 vient du serveur, jamais du navigateur. Un envoi qui ne répond plus
  est abandonné au bout de 2 minutes ; une session expirée est signalée en JSON (pas de redirection).
- **Dépendances** : nouvelles bibliothèques installées dans une version publiée depuis plus de
  deux semaines, et figées.

## 8. Développement et tests

### Prérequis

- Node.js ≥ 22.23.4 (champ `engines`), npm.
- Un compte Cloudflare connecté à Wrangler pour les commandes `--remote`.

### Démarrage local

```bash
npm install
npm run db:migrate:local
npm run db:etapes-reelles:local   # les vraies étapes (ou db:seed:local : parcours de test + photos)
brew services start mailpit       # boîte aux lettres locale : http://localhost:8025
# .dev.vars : BETTER_AUTH_SECRET, BETTER_AUTH_URL, PROPRIETAIRE_EMAIL, MAILPIT_URL (voir §7)
astro dev --background            # ou npm run dev ; gérer avec astro dev stop|status|logs
```

### Commandes utiles

| Commande | Rôle |
|---|---|
| `npm run verifier` | **Avant chaque mise en ligne** : types (`astro check`), lint (`eslint .`) puis tests ; s'arrête à la première erreur |
| `npm test` | 204 tests : logique du parcours (dont les retours), connexion, photos, identifiants, fiche d'étape, accès, lecteurs, paiement, rechargement, météo, lieux, budget (`node --test`) |
| `npm run check` / `npm run lint` | Types seuls / lint seul |
| `npm run test:acces` | Vérification de sécurité contre le serveur démarré (`BASE=https://exemple.com` pour le site en ligne) |
| `npm run db:generate` | Génère une migration à partir de `src/db/schema.ts` |
| `npm run db:migrate:local` / `:remote` | Applique les migrations |
| `npm run db:seed:local` / `:remote` | Parcours de test + 6 photos (vide les tables avant) |
| `npm run db:etapes-reelles:local` / `:remote` | Vraies étapes (vide les tables avant ; plus en ligne après M3) |
| `npm run db:budget-test:local` | Faux voyage du budget (étapes de test + dépenses inventées), **local seulement** ; remplace les étapes locales |
| `npm run generate-types` | Régénère `worker-configuration.d.ts` après un changement de `wrangler.jsonc` |
| `npm run deploy` | Compile et déploie le Worker |

### Tests et qualité

- **CI** (GitHub Actions, `.github/workflows/verifications.yml`) : sur chaque pull request et chaque envoi dans `main`, `npm run verifier` et `npm run build` sous Node 22 et 26, puis `npm run test:acces` contre un serveur local d'essai (base locale, faux voyage, réglages et clés Stripe factices). Aucun secret, aucun déploiement ; actions figées par empreinte de commit.
- **Tests** : 204 tests unitaires (`parcours`, `connexion`, `photos`, `identifiants`, `fiche-etape`, `acces`, `lecteurs`, `paiement`, `rechargement`, `meteo`, `lieux`, et pour le budget `rattachement`, `tableau`, `saisie`, `montants`, `taux`, `requete`, `releves`, `commercant`, `classement`, `reservations`, `export`, `hors-ligne`), avec l'outil intégré à Node (aucune dépendance), et `npm run test:acces` (vérification de sécurité, serveur démarré).
- **Scénarios du budget** : `~/.cache/carnet-tests/test-budget.mjs` (MB0 : Tableau, liste, carte, Saisir, Annuler, réessai après réponse perdue, clé en double, envois bricolés, reclasser, rattacher, montant débité, supprimer) et `test-budget-mb1.mjs` (MB1 : import des faux relevés, aperçu, réimport « rien de nouveau », À classer, règle « à chaque fois », intermédiaire, plateforme, modifier et supprimer une règle, annuler un import), sur iPhone simulé et le faux voyage.
- **Scénario de connexion** : script puppeteer qui lit les e-mails dans Mailpit (adresse inconnue, bon et mauvais code, lien, lien réutilisé, déconnexion).
- **Vérification visuelle** : captures « iPhone » (390 × 844, émulation mobile) avec puppeteer-core, puis test sur un vrai téléphone.
- **Lint** (depuis le 22/11) : ESLint 10 avec les règles recommandées de `@eslint/js`, `typescript-eslint` et `eslint-plugin-astro` ; seul réglage : les espaces insécables de la typographie française sont acceptés dans les textes. Pas de formatage automatique (Prettier) : il reformaterait tout le projet d'un coup.
- **Typage** : TypeScript strict via `astro/tsconfigs/strict`, vérifié par `astro check` (`@astrojs/check`, `typescript`, `@types/node` pour les tests). **Avant le 22/11, TypeScript n'était pas installé** : aucune vérification des types n'avait réellement tourné ; la première a trouvé 52 erreurs, aucune n'était un bug (conflit des dictionnaires Workers / navigateur, formes de réponses à décrire). Conflit connu : le dictionnaire des Workers masque `append`, `before` et `caches.default` du navigateur ; utiliser `appendChild`, `replaceChildren`, `insertAdjacentElement` et `cacheCloudflare()`. Même conflit pour `HTMLSelectElement` (son `remove()`) : le typer à la main (`HTMLElement & { value: string }`, voir `saisir.astro`).

## 9. Évolutions prévues

| Jalon | Contenu |
|---|---|
| ~~M2 : pages visiteur~~ | ✅ En ligne le 19/11 |
| **M3 : administration (mobile d'abord)** ✅ (connexion, tableau de bord, fiche rapide, photos) | Better Auth + Mailpit, pages `/admin` pensées pour le téléphone : ajout d'une destination (géocodage Open-Meteo, transport), récit, photos compressées dans le navigateur (WebP, 2 560 px + miniature) et envoyées une par une vers R2 |
| **M4 : mise en ligne de l'administration** ✅ 20/11 | Resend vérifié (DKIM/SPF), secrets et migrations 0003-0006 en ligne, limite d'envois par appareil, revue de sécurité et relecture en deux axes ; validé sur l'iPhone du propriétaire |
| **Budget MB0 : Saisir et Tableau** ✅ en ligne le 28/11 | Saisie d'une dépense (JSON, clé d'envoi, taux Frankfurter), Tableau par pays, lignes d'une catégorie, carte d'une ligne |
| **Budget MB1 : Import et À classer** ✅ en ligne le 28/11 (reste le premier import réel) | Import Fortuneo et Revolut (aperçu, historique, annulation), À classer, règles apprises ; se termine par le premier import réel. Puis MB2 (réservations, export), MB3 (saisie hors ligne) : spec du budget §7 |
| **M5 : finitions** (en cours) | Réglages fins à partir des retours du propriétaire et de la liste « À peaufiner » de la spec (§7) ; accès des lecteurs (Q77 à Q81) |

Dette technique visible :

- Le globe pèse environ 530 Ko compressés (three.js) : depuis le 20/11 (M5), il est chargé après le reste de la page ; le poids lui-même reste.
- Les photos de test (sans miniature) s'affichent en grande version dans la frise ; les vraies photos ont leur miniature.
- `npm audit` : 4 alertes « modérées » venant d'`esbuild` dans `drizzle-kit` (outil de migrations, absent du site en ligne), et depuis le 24/11 8 de plus venant de `minimatch` dans les outils de lint (`eslint`, `typescript-eslint` : lenteur possible sur des motifs de fichiers piégés, sur le Mac seulement) ; à revoir en M5.

## 10. Glossaire

| Terme | Sens dans ce projet |
|---|---|
| **Étape** | Un lieu du voyage (ville, pays, date d'arrivée, transport, récit, photos). Table `etapes` |
| **Départ** | Le point de départ du voyage (Paris), `est_depart = 1`. Pas une étape : pas de page, pas compté dans les pays |
| **Dernière étape** | L'étape dont la date d'arrivée est la plus récente : point lumineux, heure et météo |
| **Trajet** | Le déplacement qui mène à une étape : transport + km depuis le point précédent |
| **Pastille** | Le rond posé sur la ligne de la frise, avec l'icône du transport (variante C du prototype) |
| **Récit** | Le court texte d'une étape (2 000 caractères maximum prévus) |
| **Slug** | Identifiant d'URL d'une étape, tiré de la ville (`kyoto`, `kyoto-2`). Ne change plus |
| **Fuseau** | Fuseau horaire IANA de l'étape (`Asia/Tokyo`), pour l'heure locale |
| **Clé R2** (`cle_r2`) | Adresse d'une photo dans le bucket R2, ex. `etapes/osaka/1.webp` |
| **Frise** | Liste verticale des étapes, de la plus récente à la plus ancienne (design D) |
| **Design D** | Variante « Globe + frise » retenue (prototype sur la branche `prototype/design`, supprimée le 23/11) |
| **Jalon (M0 … M5)** | *Milestone* : point d'arrivée où le projet est utilisable et vérifiable. Regroupe des fonctionnalités et des fondations, parfois seulement des fondations (M0, M1). Détail dans la spec §7 et dans le journal de l’auteur (une page par jalon) |
| **SDLC** | *Software Development Life Cycle* : les 7 phases d'un logiciel (planification, besoins, conception, développement, tests, déploiement, maintenance). Ici parcourues en boucles, une par jalon (méthode itérative) |
| **Fonctionnalité** | Ce que le site fait pour quelqu'un (visiteur ou propriétaire), par opposition aux **fondations** (infrastructure, base, tests, décisions, outils) |
| **Binding** | Lien entre le Worker et une ressource Cloudflare, exposé dans `env` (`DB`, `PHOTOS`, `ASSETS`) |
| **Worker** | Programme exécuté sur le réseau Cloudflare. Ici, l'application Astro entière |
| **Propriétaire** | La seule personne qui publie des étapes. Les autres sont des **visiteurs** |
| **Lecteur** | Visiteur dont l'accès a été accepté (ou qui a été invité) : il voit le carnet privé pendant 120 jours sur l'appareil où il a ouvert son lien |
| **Carnet privé** | Réglage `CARNET_PRIVE` = « oui » : accueil, étapes et photos réservés aux lecteurs et au propriétaire |
| **Lien magique / code** | Les deux façons de se connecter, envoyées dans le même e-mail : un lien à toucher, ou 6 chiffres à taper (indispensable dans le raccourci d'écran d'accueil de l'iPhone, qui ne partage pas les cookies de Safari) |

### Budget (module spécifié : `docs/budget/spec-budget.md`, décisions dans `docs/budget/grill-me-budget.md` et la carte « Carte : module Budget V1 » des issues GitHub)

| Terme | Sens dans ce projet |
|---|---|
| **Ligne** | Tout mouvement d'argent connu du budget : ligne importée d'un relevé ou saisie manuelle |
| **Statut** | Ce qu'est une ligne : **Dépense**, **Transfert** ou **Exclu**. Seules les dépenses comptent dans les totaux |
| **Commerçant** | Le nom tiré du libellé d'une ligne, sans la date, la ville, les numéros ni le montant (« CARTE 12/11 LAWSON TOKYO 580,00 JPY » → « LAWSON ») |
| **Règle** | « Ce commerçant → cette catégorie » (ou → Transfert, → Exclu), apprise à chaque correction ; vaut pour toutes ses lignes, passées et futures, sauf celles corrigées une par une |
| **Intermédiaire** | Commerçant qui en cache un autre (RAKUTENPAY, SQ*…) : jamais de règle, toujours « À classer » |
| **Plateforme** | Site de réservation (Booking.com, Trip.com, Agoda) : une suggestion de catégorie, jamais de règle automatique |
| **Rattachement** | Le pays où compte une ligne, ou le budget du voyage. Déduit de la date d'achat et des étapes du carnet, ou fixé à la main |
| **Date d'achat** | Le jour où le propriétaire a payé : la seule date qui sert au rattachement |
| **Date de débit** | Le jour où la banque a prélevé, souvent 1 à 4 jours après l'achat |
| **Jour de bascule** | Le jour où l'on quitte un pays pour un autre : il appartient aux deux |
| **Réservation à venir** | Dépense engagée mais pas encore prélevée ; associée à la ligne importée quand le prélèvement arrive |
| **Budget du voyage** | Les dépenses comptées hors pays : la catégorie Voyage (vols, assurance, eSIM) |
| **À classer** | Les lignes dont la catégorie ou le statut attend une décision du propriétaire |
| **Import** | Un fichier de relevé lu une fois, noté (date, banque, nombre de lignes) et annulable ; le fichier lui-même n'est jamais gardé |
| **Recharge** | Argent envoyé de Fortuneo vers Revolut : toujours un Transfert, des deux côtés |
| **Catégories** | 5 depuis le 30/11 (B74, B75, B76) : Voyage (vols, assurance, eSIM ; hors pays), Hébergement, Transport, Nourriture et vie sur place (retraits d'espèces et frais compris), Shopping (dans le total du pays, pas dans sa moyenne par nuit) |

## 11. Identification

| | |
|---|---|
| Projet | `carnet-de-voyage` (v0.0.1) |
| Dépôt | https://github.com/nguillemars/travel-journal |
| Production | https://exemple.com |
| Propriétaire | `nguillemars` |
| Branches | `main` (production), `development` (intégration). Branches de prototype supprimées le 23/11 (toutes tranchées) |
| Dernière mise à jour | 20 novembre 2026 (M4 terminé : administration en ligne, validée sur iPhone) |
