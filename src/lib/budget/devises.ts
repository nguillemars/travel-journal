// Budget : la table « pays → devise » (spec §9 point 6), pour les pays du voyage et leurs voisins probables.
// C'est elle qui dit si une devise n'est utilisée que par UN pays du voyage (et décide alors du rattachement, spec §6).
// À enrichir sur demande si le voyage passe par un pays absent de la liste.

export const DEVISE_DU_PAYS: Record<string, string> = {
  KR: 'KRW', JP: 'JPY', TW: 'TWD', CN: 'CNY', HK: 'HKD', MO: 'MOP', MN: 'MNT',
  PH: 'PHP', TH: 'THB', VN: 'VND', KH: 'KHR', LA: 'LAK', MM: 'MMK', MY: 'MYR', SG: 'SGD', BN: 'BND', ID: 'IDR', TL: 'USD',
  IN: 'INR', NP: 'NPR', LK: 'LKR', MV: 'MVR', AU: 'AUD', NZ: 'NZD', FJ: 'FJD',
  FR: 'EUR', US: 'USD', GB: 'GBP', CH: 'CHF', CA: 'CAD',
};

// Un code pays à 2 lettres (« JP »)
export const estCodePays = (valeur: unknown): valeur is string => typeof valeur === 'string' && /^[A-Z]{2}$/.test(valeur);

// Ces devises ne disent rien du pays (on paie en euros ou en dollars presque partout) : c'est la date qui décide
export const DEVISES_NON_DECISIVES = ['EUR', 'USD'];

// Toutes les devises acceptées par la saisie (celles de la table, sans doublon)
export const DEVISES_CONNUES = [...new Set(Object.values(DEVISE_DU_PAYS))].sort();
export const estDeviseConnue = (devise: unknown): devise is string => typeof devise === 'string' && DEVISES_CONNUES.includes(devise);

// Les pays de la table qui utilisent une devise (« USD » → États-Unis, Timor oriental)
export const paysDeLaDevise = (devise: string) => Object.keys(DEVISE_DU_PAYS).filter((code) => DEVISE_DU_PAYS[code] === devise);

// La rangée de devises de l'écran Saisir (spec §9 point 5) : celle du pays en cours, EUR, puis celles des autres
// pays du carnet (dans l'ordre du voyage) et USD. Sans doublon.
export function rangeeDevises(paysEnCours: string | null, paysDuCarnet: string[]) {
  const devise = (code: string | null) => (code ? DEVISE_DU_PAYS[code] : undefined);
  const liste = [devise(paysEnCours), 'EUR', ...paysDuCarnet.map(devise), 'USD'].filter((d): d is string => !!d);
  return [...new Set(liste)];
}

// Nom d'un pays en français d'après son code (« JP » → « Japon »), pour un pays absent du carnet
const NOMS = new Intl.DisplayNames(['fr'], { type: 'region' });
export function nomDuPays(code: string) {
  try {
    return NOMS.of(code) ?? code;
  } catch {
    return code;
  }
}
