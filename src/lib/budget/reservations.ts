// Budget : réservations à venir (spec §3 « Réservations à venir », §6 « Réservation à venir », B17, B60, MB2).
// Fonctions pures, testées dans reservations.test.ts : lecture du formulaire, association avec les lignes d'un import,
// classement d'une ligne associée, réponses aux questions de l'aperçu.
import { BUDGET_DU_VOYAGE, CATEGORIES_VOYAGE, type Categorie, estCategorie } from './categories.ts';
import type { Classement } from './classement.ts';
import { PLATEFORMES_CONNUES } from './commercant.ts';
import { estDeviseConnue } from './devises.ts';
import { lireMontant, montantEnDevise } from './montants.ts';
import { cleAcceptee, rattacher, type Voyage } from './rattachement.ts';
import { dateValide, lireNote, MONTANT_MAX, NOTE_MAX, paysARanger } from './saisie.ts';

// Une réservation payée hors plateforme (à l'hôtel, en liquide…) : jamais associée à une ligne importée, seulement
// « Payée sur place » ou supprimée
export const AUTRE_PLATEFORME = 'AUTRE';
export const PLATEFORMES_RESERVATION = [...PLATEFORMES_CONNUES, AUTRE_PLATEFORME];
export const libellePlateforme = (p: string) => (p === AUTRE_PLATEFORME ? 'Autre (payée sur place)' : p === '12GO' ? '12Go' : p.charAt(0) + p.slice(1).toLowerCase());

// Écart toléré entre la réservation et la ligne du relevé (spec §6) : 5 % au plus
export const ECART_MAX = 0.05;

export type NouvelleReservation = {
  plateforme: string;
  montantOrigine: number; // centièmes
  devise: string;
  categorie: Categorie;
  pays: string; // code pays à 2 lettres ou « voyage »
  datePrelevement: string | null;
  note: string | null;
};
export type ErreursReservation = Partial<Record<'plateforme' | 'montant' | 'devise' | 'categorie' | 'pays' | 'date' | 'note', string>>;

// Le formulaire « Ajouter » (champs texte d'un formulaire HTML). Une réservation de la catégorie Voyage va toujours
// dans le budget du voyage, quel que soit le pays choisi.
export function lireReservation(champs: Record<string, string>, voyage: Voyage): { ok: true; reservation: NouvelleReservation } | { ok: false; erreurs: ErreursReservation } {
  const erreurs: ErreursReservation = {};
  const plateforme = champs.plateforme ?? '';
  if (!PLATEFORMES_RESERVATION.includes(plateforme)) erreurs.plateforme = 'Choisis une plateforme.';
  const montant = lireMontant(champs.montant);
  if (montant === null || montant <= 0 || montant > MONTANT_MAX) erreurs.montant = 'Indique un montant plus grand que zéro.';
  const devise = champs.devise ?? '';
  if (!estDeviseConnue(devise)) erreurs.devise = 'Devise inconnue.';
  const categorie = champs.categorie;
  if (!estCategorie(categorie)) erreurs.categorie = 'Choisis une catégorie.';
  const pays = estCategorie(categorie) && CATEGORIES_VOYAGE.includes(categorie) ? BUDGET_DU_VOYAGE : (champs.pays ?? '');
  if (!cleAcceptee(pays, voyage)) erreurs.pays = 'Choisis un pays.';
  const date = champs.date ?? '';
  if (date !== '' && !dateValide(date)) erreurs.date = 'Date invalide.';
  const note = lireNote(champs.note ?? null);
  if (note === undefined) erreurs.note = 'Note trop longue.';
  if (Object.keys(erreurs).length > 0) return { ok: false, erreurs };
  return { ok: true, reservation: { plateforme, montantOrigine: montant!, devise, categorie: categorie as Categorie, pays, datePrelevement: date || null, note: note ?? null } };
}

// ---------- Association à l'import (spec §6) ----------
export type ReservationAVenir = { id: number; plateforme: string; montantOrigine: number; devise: string; montantEurEstime: number | null; categorie: Categorie; pays: string };
// Une ligne nouvelle du relevé, telle que l'association en a besoin
export type LigneCandidate = { empreinte: string; plateforme: string | null; montantEur: number; montantOrigine: number | null; devise: string | null };

// Écart relatif entre une réservation et une ligne : dans la devise de la réservation si le relevé la donne (Fortuneo,
// « 7 880,00 THB »), sinon en euros (estimation du jour de la réservation). null si rien n'est comparable.
export function ecartRelatif(r: ReservationAVenir, l: LigneCandidate): number | null {
  if (l.devise === r.devise && l.montantOrigine !== null) return Math.abs(l.montantOrigine - r.montantOrigine) / r.montantOrigine;
  if (r.devise === 'EUR') return Math.abs(l.montantEur - r.montantOrigine) / r.montantOrigine;
  if (r.montantEurEstime !== null && r.montantEurEstime > 0) return Math.abs(l.montantEur - r.montantEurEstime) / r.montantEurEstime;
  return null;
}

export type Question = { reservation: number; candidates: { empreinte: string; ecart: number | null }[] };
export type Association = { reservation: number; empreinte: string };
// Réponses aux questions de l'aperçu : identifiant de réservation → empreinte de la ligne choisie, ou null (« aucune »)
export type Reponses = Map<number, string | null>;

// Pour chaque réservation à venir, les lignes nouvelles de la même plateforme (sorties d'argent seulement) :
//  - une réponse donnée dans l'aperçu décide ;
//  - sinon, une seule ligne à 5 % au plus (et que personne d'autre ne réclame) : association automatique ;
//  - plusieurs lignes à 5 % au plus, ou seulement des lignes plus éloignées : une question.
// Une ligne n'est jamais associée à deux réservations.
export function associer(reservations: ReservationAVenir[], lignes: LigneCandidate[], reponses: Reponses = new Map()): { associations: Association[]; questions: Question[] } {
  const associations: Association[] = [];
  const prises = new Set<string>();
  const candidatesDe = (r: ReservationAVenir) =>
    lignes
      .filter((l) => r.plateforme !== AUTRE_PLATEFORME && l.plateforme === r.plateforme && l.montantEur > 0 && !prises.has(l.empreinte))
      .map((l) => ({ empreinte: l.empreinte, ecart: ecartRelatif(r, l) }))
      .sort((a, b) => (a.ecart ?? Infinity) - (b.ecart ?? Infinity));

  // 1. Les réponses de l'aperçu d'abord. « Aucune » décide aussi. Une réponse qui n'est plus valable (ligne déjà prise
  // par une autre réponse, ou qui n'est pas une candidate) compte comme pas de réponse : la question revient.
  const decidees = new Set<number>();
  for (const r of reservations) {
    if (!reponses.has(r.id)) continue;
    const choisie = reponses.get(r.id);
    if (choisie === null) decidees.add(r.id);
    else if (choisie !== undefined && candidatesDe(r).some((c) => c.empreinte === choisie)) {
      associations.push({ reservation: r.id, empreinte: choisie });
      prises.add(choisie);
      decidees.add(r.id);
    }
  }
  // 2. Les autres : automatique s'il n'y a aucun doute, sinon une question
  const restantes = reservations.filter((r) => !decidees.has(r.id));
  const proches = new Map(restantes.map((r) => [r.id, candidatesDe(r).filter((c) => c.ecart !== null && c.ecart <= ECART_MAX)]));
  const reclamations = new Map<string, number>();
  for (const liste of proches.values()) if (liste.length === 1) reclamations.set(liste[0].empreinte, (reclamations.get(liste[0].empreinte) ?? 0) + 1);
  const questions: Question[] = [];
  for (const r of restantes) {
    const liste = proches.get(r.id)!;
    if (liste.length === 1 && reclamations.get(liste[0].empreinte) === 1) {
      associations.push({ reservation: r.id, empreinte: liste[0].empreinte });
      prises.add(liste[0].empreinte);
    }
  }
  for (const r of restantes) {
    if (associations.some((a) => a.reservation === r.id)) continue;
    const toutes = candidatesDe(r);
    const liste = proches.get(r.id)!.filter((c) => !prises.has(c.empreinte));
    const aMontrer = liste.length > 0 ? liste : toutes;
    if (aMontrer.length > 0) questions.push({ reservation: r.id, candidates: aMontrer });
  }
  return { associations, questions };
}

// Le pays à ranger pour une ligne née d'une réservation (ligne associée, ou saisie de « Payée sur place ») : celui de la
// réservation, sauf si le calcul le trouve déjà tout seul (même règle qu'une saisie, paysARanger)
export function paysDeLaReservation(r: Pick<ReservationAVenir, 'categorie' | 'pays'>, ligne: { dateAchat: string; devise: string | null }, voyage: Voyage) {
  const deduit = rattacher({ paysManuel: null, categorie: r.categorie, dateManuelle: null, dateAchat: ligne.dateAchat, devise: ligne.devise }, voyage);
  return paysARanger(r.pays, deduit);
}

// Le classement d'une ligne associée : une dépense de la catégorie et du pays de la réservation, classée « à la main »
// (c'est le propriétaire qui l'a décrit en réservant : aucune règle ne la réécrira). Elle compte même si elle a été
// débitée avant le départ (hôtel payé d'avance), contrairement aux autres lignes importées.
export function classementAssocie(
  ligne: { dateAchat: string; devise: string | null },
  r: Pick<ReservationAVenir, 'categorie' | 'pays'>,
  voyage: Voyage,
  avant: Classement,
): Classement {
  return { ...avant, statut: 'depense', categorie: r.categorie, classePar: 'main', paysManuel: paysDeLaReservation(r, ligne, voyage) };
}

// « Payée sur place » : la note et le pays de la saisie du jour qui remplace la réservation
export function saisiePayeeSurPlace(r: Pick<ReservationAVenir, 'plateforme' | 'categorie' | 'pays' | 'devise'> & { note: string | null }, voyage: Voyage, aujourdhui: string) {
  const plateforme = libellePlateforme(r.plateforme);
  return {
    note: (r.note ? `${plateforme} · ${r.note}` : `Réservation ${plateforme}`).slice(0, NOTE_MAX),
    paysManuel: paysDeLaReservation(r, { dateAchat: aujourdhui, devise: r.devise }, voyage),
  };
}

// ---------- Ce que l'aperçu montre (questions et associations), avec ce que la page doit afficher ----------
type ReservationDecrite = Pick<ReservationAVenir, 'id' | 'plateforme' | 'montantOrigine' | 'devise'> & { note: string | null };
type LigneDecrite = { empreinte: string; dateAchat: string; montantEur: number; libelle: string };
const decrireReservation = (r: ReservationDecrite) => ({ id: r.id, plateforme: libellePlateforme(r.plateforme), montant: montantEnDevise(r.montantOrigine, r.devise), note: r.note });
const decrireLigne = (l: LigneDecrite) => ({ empreinte: l.empreinte, date: l.dateAchat, montantEur: l.montantEur, libelle: l.libelle });

export function decrireAssociations(associations: Association[], reservations: ReservationDecrite[], lignes: LigneDecrite[]): AssociationAffichee[] {
  return associations.map((a) => ({
    reservation: decrireReservation(reservations.find((r) => r.id === a.reservation)!),
    ligne: decrireLigne(lignes.find((l) => l.empreinte === a.empreinte)!),
  }));
}

export function decrireQuestions(questions: Question[], reservations: ReservationDecrite[], lignes: LigneDecrite[]): QuestionAffichee[] {
  return questions.map((q) => ({
    reservation: decrireReservation(reservations.find((r) => r.id === q.reservation)!),
    candidates: q.candidates.map((c) => ({ ...decrireLigne(lignes.find((l) => l.empreinte === c.empreinte)!), ecart: c.ecart })),
  }));
}

// Les réponses envoyées avec « Importer » (champ « reponses », JSON) : { "12": "<empreinte>", "13": null }.
// Tout ce qui n'a pas cette forme est ignoré : au pire, une ligne n'est pas associée et reste à classer.
export function lireReponses(texte: unknown): Reponses {
  const reponses: Reponses = new Map();
  if (typeof texte !== 'string' || texte.length > 20_000) return reponses;
  let valeur: unknown;
  try {
    valeur = JSON.parse(texte);
  } catch {
    return reponses;
  }
  if (typeof valeur !== 'object' || valeur === null || Array.isArray(valeur)) return reponses;
  for (const [cle, choix] of Object.entries(valeur).slice(0, 200)) {
    if (!/^\d{1,9}$/.test(cle)) continue;
    if (choix === null || (typeof choix === 'string' && /^[0-9a-f]{64}$/.test(choix))) reponses.set(Number(cle), choix);
  }
  return reponses;
}

// Le total engagé pour la suite (Tableau, liste) : la somme des estimations en euros ; une réservation dont le taux
// n'a pas encore pu être demandé est comptée à part
export function totalEngage(reservations: { montantEurEstime: number | null }[]) {
  return {
    total: reservations.reduce((s, r) => s + (r.montantEurEstime ?? 0), 0),
    nb: reservations.length,
    tauxEnAttente: reservations.filter((r) => r.montantEurEstime === null).length,
  };
}

// Une question de l'aperçu, telle que la page l'affiche : la réservation et les lignes possibles du relevé ; et une
// association automatique, annoncée dans l'aperçu (spec §6) pour être vérifiée avant « Importer »
type ReservationAffichee = { id: number; plateforme: string; montant: string; note: string | null };
type LigneAffichee = { empreinte: string; date: string; montantEur: number; libelle: string };
export type QuestionAffichee = { reservation: ReservationAffichee; candidates: (LigneAffichee & { ecart: number | null })[] };
export type AssociationAffichee = { reservation: ReservationAffichee; ligne: LigneAffichee };
