#!/usr/bin/env bash
# Charge le FAUX VOYAGE du budget (jalon MB0) sur le Mac : étapes de test (seed/etapes-test.sql) + dépenses inventées
# (seed/budget-test.sql). LOCAL SEULEMENT : aucune option pour la base en ligne, c'est voulu (spec du budget §6, B70).
# ⚠️ Remplace les étapes de la base locale (vraies étapes comprises) : npm run db:etapes-reelles:local pour les remettre.
#   npm run db:budget-test:local
set -euo pipefail
cd "$(dirname "$0")"
npx wrangler d1 execute carnet-de-voyage --local --file etapes-test.sql
npx wrangler d1 execute carnet-de-voyage --local --file budget-test.sql
