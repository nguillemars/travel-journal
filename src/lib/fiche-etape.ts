// Fiche « étape » de l'administration : adresse de la page (slug), vérification du formulaire, bornes des dates.
// Fonctions pures, testées dans fiche-etape.test.ts. Le serveur vérifie TOUJOURS, même si le navigateur a déjà aidé.
import type { Etape } from '../db/schema';
import { TRANSPORTS, type Transport } from './transports.ts';

export const RECIT_MAX = 2000; // un court récit, pas un roman (spec §6)
const TEXTE_COURT_MAX = 100; // ville, pays : largement assez pour « Saint-Jean-d'Angély »

// Adresse de la page d'une étape, tirée de la ville : « Kyōto » → « kyoto », « Hội An » → « hoi-an ».
// Si elle existe déjà, on ajoute -2, -3… Elle ne change plus ensuite (les liens partagés restent valables).
export function creerSlug(ville: string, slugsExistants: string[]) {
  const base =
    ville
      .normalize('NFD') // sépare les lettres de leurs accents…
      .replace(/\p{M}/gu, '') // …puis retire les accents
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-') // tout le reste devient un tiret
      .replace(/^-+|-+$/g, '') || 'etape'; // ville sans lettres latines (東京) : adresse générique
  const pris = new Set(slugsExistants);
  if (!pris.has(base)) return base;
  let n = 2;
  while (pris.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

// Une date AAAA-MM-JJ qui existe vraiment (refuse « 2026-02-30 »)
// Une vraie date AAAA-MM-JJ (refuse le 31 février). Partagée avec le budget (src/lib/budget/saisie.ts).
export function dateValide(texte: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texte)) return false;
  const [a, m, j] = texte.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
}

// « 2026-11-30 » + 1 jour → « 2026-12-01 »
export function ajouterJours(date: string, jours: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}

// « 2026-11-07 » → « 7 nov. », pour les messages d'erreur
const jourCourt = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function fuseauValide(fuseau: string) {
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau });
    return fuseau !== '';
  } catch {
    return false;
  }
}

export type FicheEtape = {
  ville: string;
  pays: string;
  codePays: string | null;
  latitude: number;
  longitude: number;
  fuseau: string;
  dateDebut: string;
  transport: Transport;
  recit: string | null;
};

// Les champs du formulaire qui peuvent porter un message d'erreur
export type ChampFiche = 'ville' | 'date' | 'transport' | 'recit';
export type ErreursFiche = Partial<Record<ChampFiche, string>>;
// Les valeurs du formulaire, telles qu'affichées dans les champs (texte)
export type ValeursFiche = Record<string, string>;

export type ResultatFiche = { ok: true; donnees: FicheEtape } | { ok: false; erreurs: ErreursFiche; valeurs: ValeursFiche };

// Bornes de la date d'arrivée (Q60) : pas avant le départ, pas après « demain » (marge pour les fuseaux horaires).
// « avantLe » : pour un lieu qui a des retours (Q73), sa première arrivée doit rester avant le premier retour.
export type BornesDate = { min: string | null; max: string; avantLe?: string };

// Date d'arrivée (Q60) : valide, pas avant le départ, pas après « demain ». Renvoie le message d'erreur, ou null.
function erreurDateArrivee(date: string, bornes: BornesDate) {
  if (!dateValide(date)) return 'Indique une date d’arrivée valide.';
  if (bornes.min && date < bornes.min) return `La date doit être après le départ (${jourCourt(bornes.min)}).`;
  if (date > bornes.max) return 'La date ne peut pas être dans le futur.';
  return null;
}

const transportValide = (t: string): t is Transport => (TRANSPORTS as readonly string[]).includes(t);

// Lit et vérifie le formulaire « nouvelle étape » / « modifier ». En cas d'erreur, renvoie aussi les valeurs
// saisies, pour réafficher le formulaire sans rien faire retaper.
export function lireFicheEtape(formulaire: FormData, bornes: BornesDate): ResultatFiche {
  const champ = (nom: string) => String(formulaire.get(nom) ?? '').trim();
  const valeurs: ValeursFiche = Object.fromEntries(
    ['ville', 'pays', 'code_pays', 'latitude', 'longitude', 'fuseau', 'date', 'transport', 'recit'].map((n) => [n, champ(n)]),
  );
  // Les navigateurs envoient les retours à la ligne en « \r\n » : on garde « \n », compté 1 fois comme dans le compteur
  valeurs.recit = valeurs.recit.replace(/\r\n?/g, '\n');
  const erreurs: ErreursFiche = {};

  // Ville : les champs cachés (pays, coordonnées, fuseau) ne sont remplis que si on a choisi une suggestion
  const latitude = Number(valeurs.latitude);
  const longitude = Number(valeurs.longitude);
  const coordonneesOk = valeurs.latitude !== '' && valeurs.longitude !== '' && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  if (!valeurs.ville) erreurs.ville = 'Indique le lieu (ville, île, région…).';
  else if (valeurs.ville.length > TEXTE_COURT_MAX || valeurs.pays.length > TEXTE_COURT_MAX) erreurs.ville = 'Nom du lieu ou du pays trop long.';
  else if (!valeurs.pays || !coordonneesOk || !fuseauValide(valeurs.fuseau)) erreurs.ville = 'Choisis le lieu dans la liste des suggestions.';

  const erreurDate = erreurDateArrivee(valeurs.date, bornes);
  if (erreurDate) erreurs.date = erreurDate;
  else if (bornes.avantLe && valeurs.date >= bornes.avantLe) erreurs.date = `Tu reviens ici le ${jourCourt(bornes.avantLe)} : la première arrivée doit être avant ce retour.`;
  if (!transportValide(valeurs.transport)) erreurs.transport = 'Choisis comment tu es arrivé.';
  if (valeurs.recit.length > RECIT_MAX) erreurs.recit = `Le récit dépasse ${RECIT_MAX} caractères (${valeurs.recit.length}).`;

  if (Object.keys(erreurs).length > 0) return { ok: false, erreurs, valeurs };
  return {
    ok: true,
    donnees: {
      ville: valeurs.ville,
      pays: valeurs.pays,
      codePays: /^[a-z]{2}$/i.test(valeurs.code_pays) ? valeurs.code_pays.toUpperCase() : null,
      latitude,
      longitude,
      fuseau: valeurs.fuseau,
      dateDebut: valeurs.date,
      transport: valeurs.transport as Transport,
      recit: valeurs.recit || null,
    },
  };
}

// Retour à un lieu déjà visité (Q73) : seulement le lieu (une étape existante), la date d'arrivée et le transport.
// « lieux » : les étapes d'origine où l'on peut revenir, avec la date de leur PREMIÈRE arrivée.
// « sejours » : le parcours à plat, dans l'ordre (le lieu de chaque séjour et sa date), sans le retour qu'on modifie :
// juste avant le retour, il faut avoir été AILLEURS (sinon ce n'est pas un retour, et la frise montrerait 0 km).
export type SejourPlat = { lieu: number; date: string };
export type FicheRetour = { retourDe: number; dateDebut: string; transport: Transport };
export type ResultatRetour = { ok: true; donnees: FicheRetour } | { ok: false; erreurs: ErreursFiche; valeurs: ValeursFiche };

export function lireRetour(sejours: SejourPlat[], formulaire: FormData, lieux: { id: number; dateDebut: string }[], bornes: BornesDate): ResultatRetour {
  const champ = (nom: string) => String(formulaire.get(nom) ?? '').trim();
  const valeurs: ValeursFiche = { retour_de: champ('retour_de'), date: champ('date'), transport: champ('transport') };
  const erreurs: ErreursFiche = {};

  const lieu = /^[1-9][0-9]*$/.test(valeurs.retour_de) ? lieux.find((l) => l.id === Number(valeurs.retour_de)) : undefined;
  if (!lieu) erreurs.ville = 'Choisis le lieu où tu reviens dans la liste.';

  const erreurDate = erreurDateArrivee(valeurs.date, bornes);
  if (erreurDate) erreurs.date = erreurDate;
  else if (lieu && valeurs.date <= lieu.dateDebut) erreurs.date = `Le retour doit être après ta première arrivée (${jourCourt(lieu.dateDebut)}).`;
  else if (lieu) {
    // Le séjour juste avant (à date égale, le retour passe après ceux du même jour, comme une nouvelle étape : Q61)
    const avant = sejours.filter((x) => x.date <= valeurs.date).at(-1);
    if (avant?.lieu === lieu.id) erreurs.date = 'À cette date, tu es déjà là : choisis le jour où tu y es revenu, après être allé ailleurs.';
  }

  if (!transportValide(valeurs.transport)) erreurs.transport = 'Choisis comment tu es arrivé.';

  if (!lieu || Object.keys(erreurs).length > 0) return { ok: false, erreurs, valeurs };
  return { ok: true, donnees: { retourDe: lieu.id, dateDebut: valeurs.date, transport: valeurs.transport as Transport } };
}

// Le départ ne se modifie que pour sa date (Q59), au plus tard le jour de la première étape (Q60)
export function lireDateDepart(formulaire: FormData, bornes: { max: string }): { ok: true; dateDebut: string } | { ok: false; erreur: string } {
  const date = String(formulaire.get('date') ?? '').trim();
  if (!dateValide(date)) return { ok: false, erreur: 'Indique une date de départ valide.' };
  if (date > bornes.max) return { ok: false, erreur: `Le départ doit être au plus tard le jour de la première étape (${jourCourt(bornes.max)}).` };
  return { ok: true, dateDebut: date };
}

// Une étape enregistrée → les valeurs à afficher dans la fiche « Modifier »
export function valeursDepuisEtape(etape: Etape): ValeursFiche {
  return {
    ville: etape.ville,
    pays: etape.pays,
    code_pays: etape.codePays ?? '',
    latitude: String(etape.latitude),
    longitude: String(etape.longitude),
    fuseau: etape.fuseau,
    date: etape.dateDebut,
    transport: etape.transport ?? '',
    recit: etape.recit ?? '',
  };
}
