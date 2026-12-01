# Contribuer au Carnet de voyage

Merci de votre intérêt ! Les signalements de bugs, les idées et les pull requests sont les bienvenus.

Le Carnet de voyage est né d'un besoin personnel : il est pensé d'abord pour un voyageur qui publie depuis son téléphone. Pour éviter de travailler pour rien, lisez la section « Avant de commencer ».

Les échanges se font en français. L'anglais est accepté. Ils suivent le [code de conduite](CODE_OF_CONDUCT.md).

## Avant de commencer

- **Petite correction** (faute, bug évident, texte) : ouvrez directement une pull request.
- **Nouvelle fonctionnalité ou gros changement** : ouvrez d'abord une issue pour en discuter. On vérifie ensemble que l'idée correspond au projet avant que vous écriviez du code.
- **Faille de sécurité** : n'ouvrez **pas** d'issue publique. Utilisez l'onglet **Security** du dépôt, puis « Report a vulnerability ».

## Installer le projet

Suivez la section « Démarrer en local » du [README](README.md). Il faut Node.js 22.23.4 ou plus récent, et [Mailpit](https://mailpit.axllent.org) pour recevoir l'e-mail de connexion à l'administration.

Pour comprendre comment le projet est organisé, lisez [ARCHITECTURE.md](ARCHITECTURE.md), en particulier les sections « Sécurité » et « Développement et tests ».

## Proposer une modification

1. Faites un fork du dépôt, puis créez une branche à partir de `main` (exemple : `correction-meteo-fuseau`).
2. Faites vos modifications. **Un seul sujet par pull request** : c'est plus facile à relire.
3. Lancez les vérifications (voir ci-dessous). Elles doivent toutes passer.
4. Ouvrez la pull request vers `main` et remplissez le modèle proposé.

La branche `main` est protégée : toute modification passe par une pull request relue par le mainteneur.

## Vérifications

```sh
npm run verifier
```

Cette commande lance la vérification des types (`astro check`), le lint (ESLint) puis les tests. Elle s'arrête à la première erreur.

Les mêmes vérifications, plus la compilation et `npm run test:acces`, tournent automatiquement sur chaque pull request (onglet **Checks**). Une pull request dont les vérifications échouent n'est pas fusionnée.

Selon ce que vous modifiez :

- **Logique dans `src/lib/`** : ajoutez ou complétez un test à côté du fichier (`src/lib/mon-module.test.ts`). Les tests utilisent l'outil intégré à Node (`node --test`), sans bibliothèque supplémentaire.
- **Accès, connexion, middleware, pages `/admin` ou carnet privé** : lancez aussi la vérification de sécurité, avec le serveur local démarré :
  ```sh
  npm run test:acces
  ```
- **Interface** : vérifiez sur un écran de téléphone (390 px de large, par exemple avec l'émulation mobile du navigateur). Ajoutez une capture dans la pull request.

## Règles du projet

### Code

- Le code, les noms de fichiers et les commentaires sont en **français**, comme le reste du projet.
- TypeScript strict. Ne désactivez pas une vérification pour faire taire une erreur.
- Pas de formatage automatique (Prettier) : ne reformatez pas des fichiers que vous ne modifiez pas, la relecture deviendrait impossible.
- Les textes saisis par l'utilisateur sont affichés avec `textContent` dans le navigateur (jamais `innerHTML`). Côté serveur, Astro les échappe.

### Base de données

- Après une modification de `src/db/schema*.ts`, générez la migration avec `npm run db:generate` et ajoutez le fichier créé dans `drizzle/` à votre pull request.
- Ne modifiez jamais une migration existante : ajoutez-en une nouvelle.

### Dépendances

- Évitez d'ajouter une dépendance quand quelques lignes de code suffisent.
- Si une dépendance est nécessaire : expliquez pourquoi dans la pull request, choisissez une version **publiée depuis plus de deux semaines**, et notez-la **exactement** dans `package.json` (sans `^`).
- Le projet utilise npm : gardez `package-lock.json` à jour.
- Les scripts d'installation des dépendances sont refusés par défaut (`allowScripts` dans `package.json`). Si npm en signale un nouveau, ne l'autorisez pas sans expliquer pourquoi dans la pull request.

### Sécurité

- Toute page ou adresse sous `/admin` revérifie le propriétaire (`locals.proprietaire`), même si le middleware le fait déjà.
- N'ajoutez jamais de route « attrape-tout » sous `/api/auth` : elle ouvrirait toute l'API de connexion (voir ARCHITECTURE.md, section « Sécurité »).
- Ne commitez jamais de secrets (`.dev.vars`) ni vos propres réglages Cloudflare : `wrangler.jsonc` doit garder les valeurs d'exemple (`exemple.com`, identifiants fictifs).

## Licence

En proposant une contribution, vous acceptez qu'elle soit publiée sous la [licence MIT](LICENSE) du projet.
