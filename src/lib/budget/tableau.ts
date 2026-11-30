// Budget : les chiffres de l'écran Tableau (spec §3 « Tableau », variante A). Fonctions pures, testées dans tableau.test.ts.
// Rien de tout cela n'est rangé en base (spec §5) : totaux, nuits et moyennes sont recalculés à chaque affichage
// (environ 1 500 lignes sur quatre mois, le calcul est léger).
import { BUDGET_DU_VOYAGE, CATEGORIES_HORS_PAR_NUIT, CATEGORIES_VOYAGE, type Categorie, estCategorie } from './categories.ts';
import { cleDuRattachement, type LignePourRattachement, nomDe, paysEnCours, rattacher, type Voyage } from './rattachement.ts';

// Ce dont le Tableau a besoin d'une ligne (colonnes de budget_lignes)
export type LignePourTableau = LignePourRattachement & {
  statut: string | null;
  montantEur: number | null; // vide = « taux en attente »
  factureEnEur: boolean;
};

export type TotalCategorie = { categorie: Categorie; total: number; nb: number };
export type TotalPays = {
  cle: string;
  nom: string;
  total: number;
  nuits: number;
  shopping: number; // la part du total hors moyenne par nuit (B76)
  parNuit: number | null; // hors shopping ; null tant qu'aucune nuit n'est passée dans le pays
  enCours: boolean;
  categories: TotalCategorie[]; // de la plus grosse à la plus petite
};
export type Tableau = {
  total: number; // pays + budget du voyage
  totalPays: number;
  nuits: number;
  pays: TotalPays[]; // dans l'ordre du voyage
  voyage: { total: number; categories: TotalCategorie[] }; // catégorie Voyage (vols, assurance, eSIM)
  factureEnEur: number; // nombre d'achats facturés en € à l'étranger (B22)
  tauxEnAttente: number; // saisies sans montant en euros : hors totaux (B62)
  aClasser: number; // lignes sans statut, sans catégorie ou sans pays sûr : hors totaux
};

const joursEntre = (debut: string, fin: string) => Math.round((Date.parse(fin) - Date.parse(debut)) / 86_400_000);

// Les nuits passées dans chaque pays, jusqu'à aujourd'hui pour le pays en cours (et jamais au-delà)
export function nuitsParPays({ sejours }: Voyage, aujourdhui: string) {
  const nuits = new Map<string, number>();
  for (const s of sejours) {
    const fin = s.fin && s.fin < aujourdhui ? s.fin : aujourdhui;
    nuits.set(s.cle, (nuits.get(s.cle) ?? 0) + Math.max(0, joursEntre(s.debut, fin)));
  }
  return nuits;
}

function totauxParCategorie(lignes: { categorie: Categorie; montantEur: number }[]): TotalCategorie[] {
  const parCategorie = new Map<Categorie, TotalCategorie>();
  for (const l of lignes) {
    const t = parCategorie.get(l.categorie) ?? { categorie: l.categorie, total: 0, nb: 0 };
    t.total += l.montantEur;
    t.nb += 1;
    parCategorie.set(l.categorie, t);
  }
  return [...parCategorie.values()].sort((a, b) => b.total - a.total);
}

const somme = (cats: TotalCategorie[]) => cats.reduce((s, c) => s + c.total, 0);

export function calculerTableau(lignes: LignePourTableau[], voyage: Voyage, aujourdhui: string): Tableau {
  let aClasser = 0;
  let tauxEnAttente = 0;
  let factureEnEur = 0;
  const parCle = new Map<string, { categorie: Categorie; montantEur: number }[]>();

  // Une ligne compte dans les totaux si c'est une dépense, avec une catégorie, un pays sûr et un montant en euros
  for (const l of lignes) {
    if (l.statut === 'transfert' || l.statut === 'exclu') continue;
    const cle = cleDuRattachement(rattacher(l, voyage));
    if (l.statut !== 'depense' || !estCategorie(l.categorie) || cle === null) {
      aClasser++;
      continue;
    }
    if (l.montantEur === null) {
      tauxEnAttente++;
      continue;
    }
    if (l.factureEnEur) factureEnEur++;
    parCle.set(cle, [...(parCle.get(cle) ?? []), { categorie: l.categorie, montantEur: l.montantEur }]);
  }

  const nuits = nuitsParPays(voyage, aujourdhui);
  const enCours = paysEnCours(voyage);
  // Les pays du carnet d'abord (ordre du voyage, même sans dépense), puis ceux choisis à la main hors carnet
  const cles = [...voyage.pays.map((p) => p.cle), ...[...parCle.keys()].filter((c) => c !== BUDGET_DU_VOYAGE && !voyage.pays.some((p) => p.cle === c))];
  const pays = cles.map((cle): TotalPays => {
    const categories = totauxParCategorie(parCle.get(cle) ?? []);
    const total = somme(categories);
    const shopping = somme(categories.filter((c) => CATEGORIES_HORS_PAR_NUIT.includes(c.categorie)));
    const n = nuits.get(cle) ?? 0;
    return { cle, nom: nomDe(cle, voyage), total, shopping, nuits: n, parNuit: n > 0 ? Math.round((total - shopping) / n) : null, enCours: cle === enCours, categories };
  });

  // Le budget du voyage montre toujours ses deux catégories, même à zéro
  const duVoyage = totauxParCategorie(parCle.get(BUDGET_DU_VOYAGE) ?? []);
  const categoriesVoyage = [
    ...CATEGORIES_VOYAGE.map((c) => duVoyage.find((t) => t.categorie === c) ?? { categorie: c, total: 0, nb: 0 }),
    // Une catégorie des pays rattachée à la main au budget du voyage (rare) reste visible
    ...duVoyage.filter((t) => !CATEGORIES_VOYAGE.includes(t.categorie)),
  ];
  const totalVoyage = somme(categoriesVoyage);
  const totalPays = pays.reduce((s, p) => s + p.total, 0);

  return {
    total: totalPays + totalVoyage,
    totalPays,
    nuits: [...nuits.values()].reduce((s, n) => s + n, 0),
    pays,
    voyage: { total: totalVoyage, categories: categoriesVoyage },
    factureEnEur,
    tauxEnAttente,
    aClasser,
  };
}

// L'adresse de la liste des lignes d'une catégorie dans un pays (ou le budget du voyage)
export const adresseListe = (cle: string, categorie: Categorie) => `/admin/budget/lignes?${new URLSearchParams({ pays: cle, categorie })}`;

// Les lignes d'une catégorie dans un pays (ou le budget du voyage), de la plus récente à la plus ancienne.
// Les saisies « taux en attente » y figurent (elles appartiennent bien à la catégorie), sans compter dans le total.
export function lignesDeCategorie<L extends LignePourTableau & { id: number }>(lignes: L[], voyage: Voyage, cle: string, categorie: Categorie) {
  return lignes
    .filter((l) => l.statut === 'depense' && l.categorie === categorie && cleDuRattachement(rattacher(l, voyage)) === cle)
    .sort((a, b) => (b.dateManuelle ?? b.dateAchat).localeCompare(a.dateManuelle ?? a.dateAchat) || b.id - a.id);
}
