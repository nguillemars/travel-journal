// Budget : classement automatique des lignes importées, remboursements, « facturé en € », et appartenance à À classer
// (spec §6 « Import : classement automatique », B40 à B44, B22, B56). Fonctions pures, testées dans classement.test.ts.
import { type Categorie, estCategorie, type Statut } from './categories.ts';
import { regleAutorisee } from './commercant.ts';
import { DEVISE_DU_PAYS } from './devises.ts';
import { cleDuRattachement, type LignePourRattachement, rattacher, type Voyage } from './rattachement.ts';
import type { LigneLue } from './releves.ts';

export type Regle = { commercant: string; statut: Statut; categorie: Categorie | null };
// « main » : une ligne associée à une réservation à venir (MB2), décrite par le propriétaire en réservant
export type ClassePar = 'import' | 'regle' | 'main';

// Une ligne déjà en base, telle que le classement en a besoin (pour retrouver la dépense d'origine d'un remboursement)
export type LigneExistante = LignePourRattachement & {
  id: number; source: string; classePar: string | null; commercant: string | null; montantEur: number | null; statut: string | null; origineId: number | null;
};

export type Classement = {
  statut: Statut | null; // vide = À classer
  categorie: Categorie | null;
  classePar: ClassePar | null;
  paysManuel: string | null; // le pays de la dépense d'origine, pour un remboursement retrouvé (B20, B43)
  factureEnEur: boolean;
  origine: { existante: number } | { fichier: number } | null; // dépense d'origine (remboursement) ou achat (frais Revolut)
};

export type LigneAClasser = LigneLue & { commercant: string | null };
// connues : positions, dans le fichier, des lignes déjà en base (réimport) : pour elles, c'est la copie en base qui compte
type Contexte = { regles: Regle[]; dateDepart: string | null; voyage: Voyage; existantes: LigneExistante[]; connues?: Set<number> };

const UN_JOUR = 86_400_000;
const joursAvant = (date: string, jours: number) => new Date(Date.parse(`${date}T00:00:00Z`) - jours * UN_JOUR).toISOString().slice(0, 10);

// « Facturé en € » (B22) : une ligne Fortuneo dont le libellé finit par « EUR », dans un pays dont la devise n'est pas l'euro
export function estFactureEnEur(ligne: Pick<LigneLue, 'banque' | 'devise' | 'dateAchat'>, voyage: Voyage) {
  if (ligne.banque !== 'fortuneo' || ligne.devise !== 'EUR') return false;
  const r = rattacher({ paysManuel: null, categorie: null, dateManuelle: null, dateAchat: ligne.dateAchat, devise: 'EUR' }, voyage);
  const pays = r.type === 'pays' ? [r.cle] : r.type === 'a-classer' && r.raison === 'bascule' ? r.pays : [];
  return pays.some((cle) => DEVISE_DU_PAYS[cle] !== undefined && DEVISE_DU_PAYS[cle] !== 'EUR');
}

// Une ligne de frais Revolut déjà en base : importée, reliée à son achat, montant sorti (un remboursement relié, lui, est
// négatif). Même définition, mot pour mot, que la requête synchroniserFrais (src/db/budget.ts).
export const estLigneDeFrais = (l: { source: string; classePar: string | null; origineId: number | null; montantEur: number | null }) =>
  l.source === 'revolut' && l.classePar === 'import' && l.origineId !== null && l.montantEur !== null && l.montantEur > 0;

const RIEN: Omit<Classement, 'factureEnEur'> = { statut: null, categorie: null, classePar: null, paysManuel: null, origine: null };
const parImport = (statut: Statut, categorie: Categorie | null = null) => ({ ...RIEN, statut, categorie, classePar: 'import' as const });

export function classerReleve(lignes: LigneAClasser[], { regles, dateDepart, voyage, existantes, connues = new Set() }: Contexte): Classement[] {
  const regleDe = new Map(regles.map((r) => [r.commercant, r]));
  const resultats: Classement[] = [];

  lignes.forEach((l, i) => {
    const factureEnEur = estFactureEnEur(l, voyage);
    const finir = (c: Omit<Classement, 'factureEnEur'>) => resultats.push({ ...c, factureEnEur });

    // Avant le départ ou le jour du départ : Exclu (seulement pour les lignes importées, spec §9 point 2)
    if (dateDepart && l.dateAchat <= dateDepart) return finir(parImport('exclu'));
    // Frais Revolut et retraits d'espèces : « Nourriture et vie sur place » (B74 : plus de catégories Frais ni Liquide)
    if (l.genre === 'frais') return finir({ ...parImport('depense', 'vie'), origine: l.fraisDe !== null ? { fichier: l.fraisDe } : null });
    if (l.genre === 'retrait') return finir(parImport('depense', 'vie'));
    if (l.genre === 'recharge' || l.genre === 'virement' || l.genre === 'change') return finir(parImport('transfert'));

    // Remboursement (argent rentré sur un paiement), cherché AVANT la règle : retrouvé, il prend la catégorie ET le pays
    // de la dépense d'origine (B20, B43). La dépense d'origine du même commerçant, d'un montant supérieur ou
    // égal (un remboursement peut être partiel), datant de 90 jours au plus ; la plus récente si plusieurs conviennent
    if (l.montantEur < 0 && l.commercant) {
      const depuis = joursAvant(l.dateAchat, 90);
      const convient = (o: { commercant: string | null; montantEur: number | null; statut: string | null; categorie: string | null; dateAchat: string; estFrais: boolean }) =>
        // jamais une ligne de frais (même commerçant que l'achat, mais ce n'est pas lui qu'on rembourse)
        !o.estFrais && o.commercant === l.commercant && o.statut === 'depense' && estCategorie(o.categorie) && o.montantEur !== null &&
        o.montantEur >= -l.montantEur && o.dateAchat >= depuis && o.dateAchat <= l.dateAchat;
      const candidats = [
        ...existantes.map((o) => ({ ...o, estFrais: estLigneDeFrais(o) })).filter(convient).map((o) => ({ ligne: o, origine: { existante: o.id } as const })),
        ...lignes.slice(0, i).map((o, j) => ({ ligne: { ...o, ...resultats[j], estFrais: o.genre === 'frais' }, origine: { fichier: j } as const, j }))
          .filter((c) => !connues.has(c.j) && convient(c.ligne)),
      ].sort((a, b) => b.ligne.dateAchat.localeCompare(a.ligne.dateAchat));
      const trouve = candidats[0];
      if (trouve) {
        const categorie = trouve.ligne.categorie as Categorie;
        const o = trouve.ligne;
        const pays = cleDuRattachement(rattacher({ paysManuel: o.paysManuel, categorie, dateManuelle: 'dateManuelle' in o ? o.dateManuelle : null, dateAchat: o.dateAchat, devise: o.devise }, voyage));
        return finir({ ...parImport('depense', categorie), paysManuel: pays, origine: trouve.origine });
      }
    }
    // Un commerçant qui a une règle prend sa catégorie, ou son statut (Transfert, Exclu)
    const regle = regleAutorisee(l.commercant) ? regleDe.get(l.commercant) : undefined;
    if (regle) return finir({ ...RIEN, statut: regle.statut, categorie: regle.statut === 'depense' ? regle.categorie : null, classePar: 'regle' });
    finir(RIEN); // À classer
  });
  return resultats;
}

// ---------- À classer (B56 : recalculé à chaque affichage, jamais rangé) ----------
export type LignePourAClasser = LignePourRattachement & { statut: string | null };

// Une ligne est À classer quand il lui manque son statut, sa catégorie (pour une dépense) ou un pays sûr
export function estAClasser(l: LignePourAClasser, voyage: Voyage) {
  if (l.statut === null) return true;
  if (l.statut !== 'depense') return false;
  if (!estCategorie(l.categorie)) return true;
  return cleDuRattachement(rattacher(l, voyage)) === null;
}

// La file d'À classer : de la plus ancienne à la plus récente (une ligne à la fois, spec §3 « À classer »)
export function fileAClasser<L extends LignePourAClasser & { id: number }>(lignes: L[], voyage: Voyage): L[] {
  return lignes.filter((l) => estAClasser(l, voyage)).sort((a, b) => a.dateAchat.localeCompare(b.dateAchat) || a.id - b.id);
}

// Les AUTRES lignes qu'une règle sur le commerçant de cette ligne réécrirait (nombre rappelé par « à chaque fois »),
// ou null si la question ne se pose pas (saisie, intermédiaire, plateforme)
export function autresLignesDuCommercant<L extends { id: number; commercant: string | null; classePar: string | null; source: string }>(ligne: L, toutes: L[]) {
  if (ligne.source === 'saisie' || !regleAutorisee(ligne.commercant)) return null;
  return toutes.filter((l) => l.id !== ligne.id && toucheeParRegle(l, ligne.commercant!)).length;
}

// Les lignes touchées par une règle sur ce commerçant : celles classées par une règle, ou pas encore classées.
// JAMAIS celles classées à la main (« cette ligne seulement ») ni par l'import, ni les saisies (B55).
export const toucheeParRegle = (l: { commercant: string | null; classePar: string | null; source: string }, commercant: string) =>
  l.source !== 'saisie' && l.commercant === commercant && (l.classePar === 'regle' || l.classePar === null);

// L'aperçu d'un import, avant tout enregistrement (spec §3 « Import »)
export type Apercu = {
  banque: LigneLue['banque'];
  periode: { debut: string; fin: string } | null;
  nouvelles: number;
  classees: number; // classées automatiquement (import ou règle) en dépense
  aClasser: number;
  transferts: number;
  exclues: number;
  totalNouvellesDepenses: number; // centimes : dépenses classées et lignes à classer (hors transferts et exclues)
  connues: number; // déjà importées : ignorées, leur classement est gardé
  enCours: number; // Revolut, pas encore « TERMINÉ »
  illisibles: number;
};

export function resumerApercu(
  releve: { banque: LigneLue['banque']; lignes: LigneLue[]; illisibles: number; enCours: number },
  nouvelles: { ligne: LigneLue; classement: Classement }[],
  voyage: Voyage,
): Apercu {
  const dates = releve.lignes.map((l) => l.dateAchat).sort();
  // Une ligne classée en dépense reste À classer si son pays n'est pas sûr (jour de bascule, devise d'un pays absent du carnet)
  const resteAClasser = (n: { ligne: LigneLue; classement: Classement }) =>
    estAClasser({ ...n.classement, dateManuelle: null, dateAchat: n.ligne.dateAchat, devise: n.ligne.devise }, voyage);
  const compte = (f: (c: Classement) => boolean) => nouvelles.filter((n) => f(n.classement)).length;
  return {
    banque: releve.banque,
    periode: dates.length ? { debut: dates[0], fin: dates.at(-1)! } : null,
    nouvelles: nouvelles.length,
    classees: nouvelles.filter((n) => n.classement.statut === 'depense' && !resteAClasser(n)).length,
    aClasser: nouvelles.filter(resteAClasser).length,
    transferts: compte((c) => c.statut === 'transfert'),
    exclues: compte((c) => c.statut === 'exclu'),
    totalNouvellesDepenses: nouvelles.filter((n) => n.classement.statut === 'depense' || n.classement.statut === null).reduce((s, n) => s + n.ligne.montantEur, 0),
    connues: releve.lignes.length - nouvelles.length,
    enCours: releve.enCours,
    illisibles: releve.illisibles,
  };
}
