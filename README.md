# Carnet de voyage

Un carnet de voyage en ligne, à alimenter étape par étape depuis son téléphone pendant le voyage, et à partager avec sa famille et ses amis.

- **Pages visiteur** : le parcours sur un globe et sur une carte, une page par étape (récit, photos, météo, heure locale).
- **Administration depuis le téléphone** (`/admin`, installable sur l'écran d'accueil) : créer et modifier les étapes, envoyer les photos (avec miniatures et file d'envoi qui résiste aux coupures de réseau).
- **Carnet privé** (réglage `CARNET_PRIVE`) : seuls les lecteurs acceptés par le propriétaire le voient. Un lecteur demande l'accès avec son prénom et son adresse e-mail ; le propriétaire accepte ou refuse depuis l'administration.
- **Budget** (réservé au propriétaire, jamais visible des lecteurs) : saisie des dépenses (même sans réseau), import de relevés Fortuneo (QIF ou CSV) et Revolut (CSV), règles de classement, réservations à venir, export.
- Connexion du propriétaire **sans mot de passe** (lien ou code reçu par e-mail). Interface en français.

## Technologies

| Rôle | Outil |
|---|---|
| Site (pages générées à la demande) | [Astro](https://astro.build) |
| Hébergement | [Cloudflare Workers](https://developers.cloudflare.com/workers/) |
| Base de données | [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite) avec [Drizzle](https://orm.drizzle.team) |
| Photos | [Cloudflare R2](https://developers.cloudflare.com/r2/) |
| Connexion | [Better Auth](https://www.better-auth.com) (lien magique et code par e-mail) |
| E-mails | [Resend](https://resend.com) en ligne, [Mailpit](https://mailpit.axllent.org) en local |
| Globe et cartes | [globe.gl](https://globe.gl), [MapLibre GL](https://maplibre.org) |

## Démarrer en local

Prérequis : [Node.js](https://nodejs.org) 22 ou plus récent, et [Mailpit](https://mailpit.axllent.org) pour recevoir les e-mails de connexion en local.

```sh
npm install
cp wrangler.example.jsonc wrangler.jsonc   # si wrangler.jsonc n'existe pas encore
cp .dev.vars.example .dev.vars             # puis remplir les valeurs (au moins PROPRIETAIRE_EMAIL et BETTER_AUTH_SECRET)
npm run db:migrate:local                    # crée la base locale
npm run db:seed:local                       # étapes et photos d'exemple (facultatif)
npm run dev                                 # http://localhost:4321
```

- L'administration est sur http://localhost:4321/admin : se connecter avec l'adresse de `PROPRIETAIRE_EMAIL`, le lien arrive dans Mailpit (http://localhost:8025).
- `npm run db:budget-test:local` charge des dépenses fictives pour essayer le budget.

## Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur local |
| `npm run verifier` | Types (`astro check`), lint (ESLint) et tests : **avant chaque mise en ligne** |
| `npm test` | Tests automatiques |
| `npm run test:acces` | Vérification de sécurité de l'administration et du carnet privé (serveur démarré ; `BASE=https://exemple.com npm run test:acces` pour le site en ligne) |
| `npm run db:generate` | Génère une migration après une modification de `src/db/schema*.ts` |
| `npm run deploy` | Mise en ligne |

## Mettre en ligne (Cloudflare)

Il faut un compte Cloudflare, un domaine géré par Cloudflare et un compte Resend (domaine d'envoi vérifié).

1. Se connecter : `npx wrangler login`.
2. Créer la base et le stockage des photos :
   ```sh
   npx wrangler d1 create travel-journal        # recopier l'identifiant dans database_id (wrangler.jsonc)
   npx wrangler r2 bucket create travel-journal-photos
   ```
3. Dans `wrangler.jsonc`, remplacer `exemple.com` par votre domaine (`routes`, `BETTER_AUTH_URL`, `EXPEDITEUR_EMAIL`).
4. Ajouter les secrets :
   ```sh
   npx wrangler secret put BETTER_AUTH_SECRET     # longue chaîne aléatoire : openssl rand -base64 32
   npx wrangler secret put PROPRIETAIRE_EMAIL     # la seule adresse autorisée dans /admin
   npx wrangler secret put RESEND_API_KEY
   ```
5. Créer les tables puis mettre en ligne :
   ```sh
   npm run db:migrate:remote
   npm run deploy
   ```
6. Pour rendre le carnet privé : inviter ses lecteurs depuis `/admin/lecteurs`, passer `CARNET_PRIVE` à `"oui"` dans `wrangler.jsonc`, puis `npm run deploy`.

`public/robots.txt` demande aux moteurs de recherche de ne pas indexer le site.

## Accès payant (Stripe, facultatif)

Avec le carnet privé, les lecteurs peuvent payer pour lire tout de suite, sans attendre votre accord. Ils choisissent leur montant (prix libre, avec un minimum) sur la page `/acces`, paient sur la page sécurisée de Stripe, et le carnet s'ouvre aussitôt pour 120 jours. À la fin, ils repaient. Les lecteurs que vous invitez ou acceptez restent gratuits.

1. Créer un compte [Stripe](https://stripe.com) et récupérer la clé secrète (Développeurs → Clés API).
2. Créer le webhook (Développeurs → Webhooks → Ajouter une destination) :
   - adresse : `https://exemple.com/api/stripe/webhook`
   - événements : `checkout.session.completed` et `checkout.session.async_payment_succeeded`
   - puis recopier la clé de signature (`whsec_…`).
3. Ajouter les secrets :
   ```sh
   npx wrangler secret put STRIPE_SECRET_KEY        # sk_live_…
   npx wrangler secret put STRIPE_WEBHOOK_SECRET    # whsec_…
   ```
4. Dans `wrangler.jsonc` : `CARNET_PRIVE` et `PAIEMENT` à `"oui"`, `PAIEMENT_MINIMUM` au montant minimum en euros. Puis `npm run db:migrate:remote` et `npm run deploy`.

**Essayer en local**, sans argent réel, avec un bac à sable Stripe et la [CLI Stripe](https://docs.stripe.com/stripe-cli) (`brew install stripe/stripe-cli/stripe`) :

1. Clé secrète de test (`sk_test_…`, page [Clés API de test](https://dashboard.stripe.com/test/apikeys)) dans `.dev.vars`, avec `CARNET_PRIVE=oui` et `PAIEMENT=oui` (voir `.dev.vars.example`).
2. `stripe login`, sur le même compte ou bac à sable que la clé.
3. `stripe listen --print-secret` affiche la clé `whsec_…` à mettre dans `STRIPE_WEBHOOK_SECRET`.
4. Laisser tourner, dans un autre terminal (les événements doivent être nommés) :
   ```sh
   stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded --forward-to localhost:4321/api/stripe/webhook
   ```
5. `npm run dev`, puis payer sur http://localhost:4321/acces avec la carte de test `4242 4242 4242 4242`, une date future et n'importe quel code. Les e-mails arrivent dans Mailpit.

Si le serveur démarre sur un autre port que 4321, mettre ce port dans `BETTER_AUTH_URL` (`.dev.vars`) et dans la commande `stripe listen` : c'est l'adresse de retour après le paiement.

Les paiements apparaissent dans `/admin/lecteurs`. Une personne dont vous avez refusé ou retiré l'accès ne peut pas payer. Si elle a payé pendant que vous fermiez son accès, le paiement est marqué « à rembourser » et vous êtes prévenu par e-mail : le remboursement se fait depuis le tableau de bord Stripe.

## Contribuer

Les signalements et propositions sont les bienvenus par les issues et les pull requests. Avant de proposer une modification, lire le [guide de contribution](CONTRIBUTING.md) et lancer `npm run verifier`. Les échanges suivent le [code de conduite](CODE_OF_CONDUCT.md).

Pour signaler une faille de sécurité, merci de ne pas ouvrir d'issue publique : utiliser l'onglet **Security** du dépôt (« Report a vulnerability »).

## Licence

[MIT](LICENSE). Les photos d'exemple de `seed/photos-test/` viennent de [Lorem Picsum](https://picsum.photos) (photos Unsplash).
