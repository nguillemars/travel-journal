// Type d'un lieu proposé par le géocodage Open-Meteo (Q72) : affiché dans les suggestions de la fiche
// d'étape (« Hokkaidō · île · Japon »), pour qu'on voie qu'une île ou une région se choisit aussi.
// Les codes viennent de GeoNames (https://www.geonames.org/export/codes.html). Fonction pure, testée dans lieux.test.ts.
const TYPES: [prefixe: string, type: string][] = [
  ['PPL', 'ville'], // PPL, PPLA, PPLC… : villes et villages
  ['ISLS', 'îles'],
  ['ISL', 'île'],
  ['ADM', 'région'], // ADM1, ADM2… : préfectures, provinces, départements
  ['RGN', 'région'],
  ['MTS', 'montagnes'],
  ['MT', 'montagne'],
  ['PRK', 'parc'],
  ['AIRP', 'aéroport'],
];

// Un lieu proposé par la recherche de lieux d'Open-Meteo (seulement les champs utilisés par la fiche d'étape)
export type LieuOpenMeteo = {
  name: string; latitude: number; longitude: number;
  country?: string; country_code?: string; admin1?: string; timezone?: string; feature_code?: string;
};
// Un lieu « complet » : pays et fuseau connus (les seuls proposés, sinon le serveur refuserait l'étape)
export type LieuComplet = LieuOpenMeteo & { country: string; timezone: string };
export const estLieuComplet = (lieu: LieuOpenMeteo): lieu is LieuComplet => Boolean(lieu.country && lieu.timezone);

export function typeDeLieu(code: string | undefined) {
  if (!code) return 'lieu';
  return TYPES.find(([prefixe]) => code.startsWith(prefixe))?.[1] ?? 'lieu';
}
