// Budget : les listes fixes (catégories, statuts, sources), une seule fois pour la base, les pages et les tests.
// Spec : docs/budget/spec-budget.md §4 (catégories) et §5 (colonnes de budget_lignes).
// Dans la base, une catégorie est rangée sous son NOM COURT (« vie ») : on peut changer son libellé affiché
// (« Nourriture et vie sur place ») sans toucher aux lignes déjà enregistrées.
// Décision B74 (29/11) : 4 catégories au lieu de 13. Le détail (restaurants, courses, shopping…) ne servait pas ; on garde
// ce qui compare vraiment les pays : où l'on dort, comment on se déplace, et la vie sur place.
// Décision B75 (30/11) : les eSIM vont dans Voyage. Décision B76 (30/11) : Shopping revient, à part dans chaque pays, pour ne pas
// gonfler le coût de la vie ; il compte dans le total du pays mais pas dans sa moyenne par nuit.

export const CATEGORIES = [
  // Budget du voyage (hors pays) : vols, assurance, eSIM
  'voyage',
  // Par pays
  'hebergement', 'transport', 'vie', 'shopping',
] as const;
export type Categorie = (typeof CATEGORIES)[number];

export const CATEGORIES_VOYAGE: readonly Categorie[] = ['voyage'];
export const CATEGORIES_PAYS: readonly Categorie[] = CATEGORIES.filter((c) => !CATEGORIES_VOYAGE.includes(c));
// Comptées dans le total du pays, mais pas dans sa moyenne par nuit (B76) : la moyenne compare le coût de la vie
export const CATEGORIES_HORS_PAR_NUIT: readonly Categorie[] = ['shopping'];

export const LIBELLES_CATEGORIE: Record<Categorie, string> = {
  voyage: 'Voyage (vols, assurance, eSIM)',
  hebergement: 'Hébergement',
  transport: 'Transport',
  vie: 'Nourriture et vie sur place',
  shopping: 'Shopping',
};

// Pastille de couleur de chaque catégorie
export const COULEURS_CATEGORIE: Record<Categorie, string> = {
  voyage: '#1d4ed8',
  hebergement: '#0f172a',
  transport: '#0ea5e9',
  vie: '#f43f5e',
  shopping: '#a855f7',
};

export const estCategorie = (valeur: unknown): valeur is Categorie => typeof valeur === 'string' && (CATEGORIES as readonly string[]).includes(valeur);

// D'où vient une ligne : un relevé importé (MB1) ou une saisie à la main
export const SOURCES = ['fortuneo', 'revolut', 'saisie'] as const;
export type Source = (typeof SOURCES)[number];
export const LIBELLES_SOURCE: Record<Source, string> = { fortuneo: 'Fortuneo', revolut: 'Revolut', saisie: 'Saisie' };
// Les banques dont on importe les relevés (MB1)
export const BANQUES = ['fortuneo', 'revolut'] as const;
export type Banque = (typeof BANQUES)[number];

// Ce qu'est une ligne. Seules les dépenses comptent dans les totaux.
export const STATUTS = ['depense', 'transfert', 'exclu'] as const;
export type Statut = (typeof STATUTS)[number];

// Qui a classé la ligne : l'import (retrait, recharge…), une règle apprise, ou le propriétaire à la main
export const CLASSES_PAR = ['import', 'regle', 'main'] as const;

// D'où vient le montant en euros d'une saisie en devise : taux de la BCE, moyenne de plusieurs banques centrales
// (devise que la BCE ne publie pas), ou montant réellement débité, recopié à la main depuis le relevé
export const SOURCES_TAUX = ['bce', 'moyenne', 'debite'] as const;
export type SourceTaux = (typeof SOURCES_TAUX)[number];
export const LIBELLES_SOURCE_TAUX: Record<SourceTaux, string> = { bce: 'taux BCE', moyenne: 'moyenne de banques centrales', debite: 'montant débité recopié' };

// Ce qu'on peut choisir pour une ligne : une catégorie (elle devient une dépense), Transfert ou Exclu
export type Choix = Categorie | 'transfert' | 'exclu';
export const estChoix = (valeur: unknown): valeur is Choix => estCategorie(valeur) || valeur === 'transfert' || valeur === 'exclu';
export const valeursDe = (choix: Choix): { statut: Statut; categorie: Categorie | null } =>
  choix === 'transfert' || choix === 'exclu' ? { statut: choix, categorie: null } : { statut: 'depense', categorie: choix };

// Rattachement choisi à la main : un code pays à 2 lettres, ou le budget du voyage
export const BUDGET_DU_VOYAGE = 'voyage';
