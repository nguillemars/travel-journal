// Rechargement automatique au retour dans l'application (Q83) : règles pures, testées dans rechargement.test.ts.
// Utilisées par src/scripts/rafraichir-au-retour.ts (tableau de bord et page « Lecteurs »).

export const ABSENCE_MINIMALE_MS = 30_000; // en dessous, on n'est pas vraiment « parti » : pas de rechargement

// Faut-il recharger en revenant ? Seulement après une vraie absence, et jamais si l'on perdrait quelque chose :
// un envoi de photos en cours, du texte en cours de saisie, une question de confirmation ouverte.
export function doitRecharger(etat: { absenceMs: number; envoiEnCours: boolean; saisieEnCours: boolean; dialogueOuvert: boolean }) {
  return etat.absenceMs >= ABSENCE_MINIMALE_MS && !etat.envoiEnCours && !etat.saisieEnCours && !etat.dialogueOuvert;
}

// L'adresse à recharger : la page SANS ses paramètres. Sinon « ?fait=invite&id=3 » réafficherait des heures plus tard
// « Paul est invité… » comme une action toute fraîche ; et recharger la réponse d'un formulaire le renverrait.
export function adresseARecharger(adresseActuelle: string) {
  return new URL(adresseActuelle).pathname;
}
