// @ts-check
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';

// https://astro.build/config
export default defineConfig({
  // Toutes les pages sont générées à la demande (les données changent à chaque nouvelle étape)
  output: 'server',
  // Barre d'outils de développement d'Astro masquée
  devToolbar: { enabled: false },

  adapter: cloudflare(),
});