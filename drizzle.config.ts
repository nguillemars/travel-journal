// Configuration de Drizzle Kit : où lire le schéma, où écrire les migrations SQL.
// Les migrations sont ensuite appliquées par Wrangler (voir les scripts db:* de package.json).
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: ['./src/db/schema.ts', './src/db/schema-auth.ts', './src/db/schema-budget.ts'], // étapes et photos, connexion, budget
  out: './drizzle',
});
