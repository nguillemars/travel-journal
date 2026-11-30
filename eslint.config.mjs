// Lint (ESLint) : repère les erreurs de code et les pièges classiques (variable inutilisée, import oublié…).
// Règles recommandées telles quelles : JavaScript, TypeScript (typescript-eslint) et fichiers .astro.
// À lancer : npm run lint   (fait partie de npm run verifier, avant chaque mise en ligne)
import js from '@eslint/js';
import astro from 'eslint-plugin-astro';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default [
  // Fichiers générés ou fournis tels quels : on ne les relit pas
  { ignores: ['dist/', '.astro/', '.wrangler/', 'node_modules/', 'public/', 'worker-configuration.d.ts', '.claude/'] }, // .claude/ : réglages et copies de travail des sessions Claude, hors Git
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...astro.configs.recommended,
  // Le code tourne à la fois dans le navigateur (scripts des pages) et sur le serveur / Node (Worker, tests, scripts)
  { languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  // Seul réglage : les espaces insécables de la typographie française (« ? », « : », « 120 jours ») sont voulus
  // dans les TEXTES ; ils restent signalés s'ils se glissent dans le code lui-même.
  { rules: { 'no-irregular-whitespace': ['error', { skipStrings: true, skipTemplates: true, skipJSXText: true, skipComments: true }] } },
  // Dans un fichier .astro, le lecteur d'Astro voit le contenu des <script> comme du texte brut (sans savoir où sont
  // les chaînes) : la règle y signalerait chaque espace insécable des messages. Le code de ces <script> est relu à part,
  // avec la règle ci-dessus.
  { files: ['**/*.astro'], rules: { 'no-irregular-whitespace': 'off' } },
];
