// Budget : lecture et vérification d'une saisie reçue par l'adresse d'enregistrement (JSON). Spec §3 « Saisir », §9 point 7.
// Fonctions pures, testées dans saisie.test.ts. Rien ici ne fait confiance au téléphone : tout est revérifié.
import { dateValide as dateValideTexte } from '../fiche-etape.ts';
import { cleEnvoiValide as clePhotoValide } from '../photos.ts';
import { BUDGET_DU_VOYAGE, type Categorie, estCategorie } from './categories.ts';
import { estCodePays, estDeviseConnue } from './devises.ts';
import { lireMontant } from './montants.ts';
import { cleAcceptee, type Rattachement, type Voyage } from './rattachement.ts';

export const NOTE_MAX = 200;
// Garde-fou contre une faute de frappe énorme (ou un envoi bricolé) : 10 milliards d'unités de devise
export const MONTANT_MAX = 1_000_000_000_000;

export type Saisie = {
  cleEnvoi: string;
  montantOrigine: number; // centièmes
  devise: string;
  categorie: Categorie;
  dateAchat: string;
  pays: string | null; // pays choisi dans le formulaire (code à 2 lettres ou « voyage »), vide = déduit
  note: string | null;
};
export type ErreursSaisie = Partial<Record<'cle' | 'montant' | 'devise' | 'categorie' | 'date' | 'pays' | 'note', string>>;

// Même forme que la clé des photos (Q75) : un identifiant tiré au hasard par le téléphone (crypto.randomUUID)
export const cleEnvoiValide = (cle: unknown): cle is string => typeof cle === 'string' && clePhotoValide(cle);

export const dateValide = (texte: unknown): texte is string => typeof texte === 'string' && dateValideTexte(texte);

export function lendemain(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export const paysValide = (pays: unknown): pays is string => pays === BUDGET_DU_VOYAGE || estCodePays(pays);

// Une note : texte court, sans caractères de contrôle (retours à la ligne compris) ; vide = pas de note
export function lireNote(texte: unknown): string | null | undefined {
  if (texte === undefined || texte === null) return null;
  if (typeof texte !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex -- on retire justement les caractères de contrôle
  const note = texte.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (note.length > NOTE_MAX) return undefined;
  return note || null;
}

// aujourdhui : la date du jour à l'heure de l'étape en cours. Une date jusqu'à demain est acceptée (marge des fuseaux,
// comme Q60), sans borne basse (l'assurance payée avant le départ, spec §9 point 2).
export function lireSaisie(corps: unknown, aujourdhui: string): { ok: true; saisie: Saisie } | { ok: false; erreurs: ErreursSaisie } {
  const c = (typeof corps === 'object' && corps !== null ? corps : {}) as Record<string, unknown>;
  const erreurs: ErreursSaisie = {};

  if (!cleEnvoiValide(c.cle_envoi)) erreurs.cle = 'Clé d’envoi manquante : recharge la page.';
  const montant = lireMontant(c.montant);
  if (montant === null || montant <= 0 || montant > MONTANT_MAX) erreurs.montant = 'Indique un montant plus grand que zéro.';
  if (!estCategorie(c.categorie)) erreurs.categorie = 'Choisis une catégorie.';
  const devise = c.devise;
  if (!estDeviseConnue(devise)) erreurs.devise = 'Devise inconnue.';
  if (!dateValide(c.date)) erreurs.date = 'Date invalide.';
  else if (c.date > lendemain(aujourdhui)) erreurs.date = 'La date ne peut pas être après demain.';
  const pays = c.pays === undefined || c.pays === null || c.pays === '' ? null : c.pays;
  if (pays !== null && !paysValide(pays)) erreurs.pays = 'Pays invalide.';
  const note = lireNote(c.note);
  if (note === undefined) erreurs.note = `La note fait ${NOTE_MAX} caractères au plus.`;

  if (Object.keys(erreurs).length > 0) return { ok: false, erreurs };
  return {
    ok: true,
    saisie: {
      cleEnvoi: (c.cle_envoi as string).toLowerCase(),
      montantOrigine: montant!,
      devise: devise as string,
      categorie: c.categorie as Categorie,
      dateAchat: c.date as string,
      pays: pays as string | null,
      note: note ?? null,
    },
  };
}

// Le pays à ranger avec la saisie (colonne pays_manuel). Le formulaire arrive avec le pays déjà rempli : si c'est
// celui que le calcul déduit tout seul, on ne range RIEN (corriger le carnet corrigera la ligne, B33). On ne range le
// pays que s'il a été changé, ou si le calcul hésite (jour de bascule…) : une saisie n'atterrit jamais dans À classer.
export function paysARanger(paysChoisi: string | null, deduit: Rattachement): string | null {
  if (paysChoisi === null) return null;
  if (deduit.type === 'pays' && deduit.cle === paysChoisi) return null;
  if (deduit.type === 'voyage' && paysChoisi === BUDGET_DU_VOYAGE) return null;
  return paysChoisi;
}

// « Rattacher à… » depuis la carte d'une ligne : un pays (ou le budget du voyage) et/ou une autre date d'achat.
// Vide = revenir au calcul. Même borne de date qu'une saisie : au plus tard demain.
export function lireRattachement(pays: string, date: string, voyage: Voyage, aujourdhui: string):
  { ok: true; paysManuel: string | null; dateManuelle: string | null } | { ok: false; erreur: string } {
  if (pays !== '' && !cleAcceptee(pays, voyage)) return { ok: false, erreur: 'Pays inconnu.' };
  if (date !== '' && (!dateValide(date) || date > lendemain(aujourdhui))) return { ok: false, erreur: 'Date invalide (au plus tard demain).' };
  return { ok: true, paysManuel: pays || null, dateManuelle: date || null };
}
