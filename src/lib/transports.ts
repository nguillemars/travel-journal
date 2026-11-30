// Les moyens de transport possibles pour arriver à une étape (liste unique pour la base, les formulaires et les tests).
// La liste sert de garde-fou : TypeScript refuse toute autre valeur.
export const TRANSPORTS = ['avion', 'train', 'bus', 'bateau', 'voiture', 'autre'] as const;
export type Transport = (typeof TRANSPORTS)[number];
