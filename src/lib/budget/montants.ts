// Budget : les montants. Ils sont rangés en NOMBRES ENTIERS (spec §6) : centimes d'euro, et centièmes pour toute
// devise (580 JPY → 58000), pour ne jamais perdre un centime dans un calcul à virgule.
// Fonctions pures, testées dans montants.test.ts.

// Lit un montant tapé au clavier (« 18,50 », « 18.5 », « 1 200 », « 3 000,00 ») en centièmes ; null s'il est illisible.
// Au plus deux décimales. Le signe moins n'est pas accepté : une saisie est toujours de l'argent sorti.
export function lireMontant(texte: unknown): number | null {
  if (typeof texte !== 'string') return null;
  const nettoye = texte.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(nettoye)) return null;
  const [entier, decimales = ''] = nettoye.split('.');
  return Number(entier) * 100 + Number(decimales.padEnd(2, '0'));
}

// Montant en euros d'une somme en devise, avec le taux du jour (unités de devise pour 1 €, comme la BCE l'affiche :
// 1 € = 174,35 JPY). Centièmes ÷ taux = centimes, arrondis au plus proche.
export function convertirEnCentimes(centiemes: number, taux: number) {
  return Math.round(centiemes / taux);
}

// « 1 234 € » (arrondi à l'euro, pour le Tableau) ou « 12,30 € » (au centime, pour une ligne).
// Espaces insécables (format français) : « € » ne passe jamais seul à la ligne.
export function euros(centimes: number, { auCentime = false } = {}) {
  const valeur = centimes / 100;
  const texte = auCentime
    ? valeur.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : Math.round(valeur).toLocaleString('fr-FR');
  return `${texte} €`;
}

// « 580 JPY », « 18,50 MYR » : sans décimales quand il n'y en a pas
export function montantEnDevise(centiemes: number, devise: string) {
  const valeur = centiemes / 100;
  const decimales = Number.isInteger(valeur) ? 0 : 2;
  return `${valeur.toLocaleString('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: 2 })} ${devise}`;
}
