#!/usr/bin/env bash
# Charge les données de test, en local ou en ligne.
#   npm run db:seed:local   → base et photos simulées sur le Mac (.wrangler/state)
#   npm run db:seed:remote  → base et photos EN LIGNE (écrase les étapes existantes !)
set -euo pipefail
cible="${1:?Préciser --local ou --remote}"
cd "$(dirname "$0")"

npx wrangler d1 execute carnet-de-voyage "$cible" --file etapes-test.sql
for photo in photos-test/*.jpg; do
  npx wrangler r2 object put "carnet-de-voyage-photos/test/$(basename "$photo")" --file "$photo" --content-type image/jpeg "$cible"
done
