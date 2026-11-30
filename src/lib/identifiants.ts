// Lecture sûre des numéros (d'étape, de photo) reçus dans une adresse (fonction pure, testée dans identifiants.test.ts).

// Accepte seulement un entier positif écrit en chiffres (« 3 ») ; refuse « abc », « 1.5 », « 0x3 », « 1e3 »…
// Une adresse bricolée donne alors un message « introuvable » au lieu d'une erreur.
export function lireIdentifiant(texte: string | undefined): number | null {
  if (!texte || !/^[1-9][0-9]*$/.test(texte)) return null;
  return Number(texte);
}
