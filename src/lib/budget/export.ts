// Budget : l'export en tableur (spec §3 « Export », B9, MB2). Fonctions pures, testées dans export.test.ts.
// Un fichier CSV, une ligne par dépense (transferts et exclus en option). Dates AAAA-MM-JJ, décimales avec un point.
// Fabriqué à la demande, téléchargé, jamais stocké.
import { estCategorie, LIBELLES_CATEGORIE, LIBELLES_SOURCE, type Source } from './categories.ts';
import { cleDuRattachement, type LignePourRattachement, nomDe, rattacher, type Voyage } from './rattachement.ts';

export type LigneExport = LignePourRattachement & {
  id: number;
  source: Source;
  statut: string | null;
  montantEur: number | null;
  montantOrigine: number | null;
  libelle: string | null;
  note: string | null;
};

export const COLONNES = ['date', 'pays', 'categorie', 'montant_eur', 'montant_origine', 'devise', 'libelle', 'source', 'statut'];
const STATUTS_EN_CLAIR: Record<string, string> = { depense: 'dépense', transfert: 'transfert', exclu: 'exclu' };

// 1234 centièmes → « 12.34 » ; -333 → « -3.33 »
export const decimal = (centiemes: number | null) => (centiemes === null ? '' : `${centiemes < 0 ? '-' : ''}${Math.floor(Math.abs(centiemes) / 100)}.${String(Math.abs(centiemes) % 100).padStart(2, '0')}`);

// Une cellule de texte : entre guillemets si elle contient une virgule, un guillemet ou un retour à la ligne ; et jamais
// lue comme une formule par un tableur (un libellé qui commence par « = », « + », « - » ou « @ » est précédé d'une apostrophe)
export function cellule(texte: string) {
  const sur = /^[=+\-@\t\r]/.test(texte) ? `'${texte}` : texte;
  return /[",\r\n]/.test(sur) ? `"${sur.replace(/"/g, '""')}"` : sur;
}

export function fabriquerCsv(lignes: LigneExport[], voyage: Voyage, { avecTransfertsExclus = false } = {}) {
  const gardees = lignes
    .filter((l) => l.statut === 'depense' || (avecTransfertsExclus && (l.statut === 'transfert' || l.statut === 'exclu')))
    .map((l) => ({ l, date: l.dateManuelle ?? l.dateAchat }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.l.id - b.l.id);
  const rangs = gardees.map(({ l, date }) => {
    const cle = cleDuRattachement(rattacher(l, voyage));
    const texte = [cle ? nomDe(cle, voyage) : '', estCategorie(l.categorie) ? LIBELLES_CATEGORIE[l.categorie] : '', l.libelle ?? l.note ?? '', LIBELLES_SOURCE[l.source], STATUTS_EN_CLAIR[l.statut ?? ''] ?? ''];
    return [date, cellule(texte[0]), cellule(texte[1]), decimal(l.montantEur), decimal(l.montantOrigine), l.devise ?? '', cellule(texte[2]), cellule(texte[3]), cellule(texte[4])].join(',');
  });
  // BOM : les tableurs (Numbers, Excel) reconnaissent alors l'UTF-8 et affichent bien les accents
  return `\uFEFF${[COLONNES.join(','), ...rangs].join('\r\n')}\r\n`;
}

export const nomDuFichier = (aujourdhui: string) => `budget-${aujourdhui}.csv`;
