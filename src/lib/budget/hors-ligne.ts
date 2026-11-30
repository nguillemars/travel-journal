// Budget : saisie sans réseau (spec §6 « Saisie hors ligne », B4, B65, MB3). Fonctions pures, testées dans hors-ligne.test.ts.
//
// Trois morceaux travaillent ensemble, et partagent les noms ci-dessous :
//  - public/sw-admin.js : le service worker. Si une page de l'administration ne se charge pas faute de réseau, il affiche
//    le formulaire vide. C'est le SEUL fichier qu'il garde (il ne contient aucune donnée) ;
//  - public/hors-ligne/saisie.html : ce formulaire, autonome (style et script dedans). Il range la dépense sur le téléphone ;
//  - src/scripts/file-saisies.ts : la file, qui envoie les dépenses gardées dès que l'application revoit le réseau.
// Les deux fichiers de public/ sont écrits en JavaScript simple (ils ne passent pas par Astro) : un test vérifie qu'ils
// reprennent bien ces noms.

// La petite base du téléphone (IndexedDB) où attendent les dépenses, et son magasin
export const BASE_SAISIES = 'carnet-budget';
export const VERSION_BASE_SAISIES = 1;
export const MAGASIN_SAISIES = 'saisies';
// Le souvenir du dernier pays et de la dernière devise (localStorage) : JAMAIS un montant ni une note
export const CLE_SOUVENIR = 'carnet-budget-dernier';
// Le formulaire hors ligne et le cache du service worker (numéroté : chaque nouvelle version efface l'ancien)
// Sans « .html » : en ligne, Cloudflare redirige « saisie.html » vers « saisie » (307), et un service worker ne peut pas
// garder une page redirigée. Le serveur du Mac sert les deux adresses.
export const FORMULAIRE_HORS_LIGNE = '/hors-ligne/saisie';
export const CACHE_HORS_LIGNE = 'saisie-hors-ligne-v2';

// Une dépense gardée sur le téléphone, telle que le formulaire hors ligne (ou l'écran Saisir sans réseau) la range.
// Le montant reste le texte tapé : le serveur le relit et le vérifie comme une saisie en ligne.
export type SaisieEnAttente = {
  cle: string; // clé d'envoi tirée au hasard : le serveur n'enregistre jamais deux fois la même dépense
  montant: string;
  devise: string;
  categorie: string;
  date: string; // date du paiement (le taux est demandé à l'envoi, pour cette date)
  paysPropose: string | null; // le dernier pays connu du téléphone (ou celui choisi en ligne)
  devisePays: string | null; // la devise de ce pays : si la dépense est dans une autre devise, le pays n'est pas envoyé
  note: string | null;
  gardeeLe: number; // horodatage, pour l'ordre d'envoi
  paysChoisi?: boolean; // pays choisi sur l'écran Saisir en ligne : envoyé tel quel, quelle que soit la devise
  refusee?: string; // refusée par le serveur (montant illisible…) : mise de côté, plus envoyée
  annulee?: boolean; // « Annuler » touché : la file prévient le serveur (si elle y était arrivée), puis l'efface
};

// Ce que la file a encore à faire d'une dépense (envoyer, ou annuler) ; ce que les bandeaux comptent comme « gardée »
export const aTraiter = (s: SaisieEnAttente) => !s.refusee;
export const estGardee = (s: SaisieEnAttente) => !s.refusee && !s.annulee;

// Le pays envoyé avec la dépense : le dernier pays connu, seulement si la dépense est dans sa devise. Sinon rien : le
// serveur le déduit de la devise et de la date (spec §6 : une devise sans rapport avec le pays envoie la saisie dans
// À classer quand le calcul hésite).
export function paysAEnvoyer(s: Pick<SaisieEnAttente, 'paysPropose' | 'devisePays' | 'devise' | 'paysChoisi'>) {
  if (s.paysChoisi) return s.paysPropose;
  return s.paysPropose && s.devisePays && s.devise === s.devisePays ? s.paysPropose : null;
}

// Le corps envoyé à /admin/budget/enregistrer : le même que celui de l'écran Saisir en ligne
export function corpsDEnvoi(s: SaisieEnAttente) {
  return { cle_envoi: s.cle, montant: s.montant, devise: s.devise, categorie: s.categorie, date: s.date, pays: paysAEnvoyer(s), note: s.note ?? '' };
}

// Ce qu'on fait d'une dépense après une tentative d'envoi
export type IssueSaisie = 'envoyee' | 'attendre-connexion' | 'attendre-reseau' | 'refusee';
export function issueDeLEnvoi(r: { reseau: true } | { statut: number; ok?: unknown; sessionExpiree?: boolean }): IssueSaisie {
  if ('reseau' in r) return 'attendre-reseau'; // pas de réponse : on réessaiera au retour du réseau
  // Arrivée seulement si le SERVEUR le dit (200 = déjà enregistrée, réponse perdue la dernière fois). Un « 200 » sans
  // { ok: true } vient d'ailleurs : la page de connexion d'un Wi-Fi d'hôtel ou d'aéroport. On garde la dépense.
  if (r.statut === 200 || r.statut === 201) return r.ok === true ? 'envoyee' : 'attendre-reseau';
  if (r.statut === 401 || r.sessionExpiree) return 'attendre-connexion'; // elle reste en attente jusqu'à la reconnexion
  if (r.statut >= 500 || r.statut === 429) return 'attendre-reseau'; // serveur indisponible : plus tard
  return 'refusee'; // 400, 413, 415 : la renvoyer ne changerait rien
}

// Une dépense annulée (« Annuler » alors qu'elle attendait sur le téléphone) : la file demande au serveur de la supprimer,
// au cas où elle y serait arrivée (réponse perdue). 404 = elle n'y était pas : c'est fait aussi.
export type IssueAnnulation = 'faite' | 'attendre-connexion' | 'attendre-reseau';
export function issueDeLAnnulation(r: { reseau: true } | { statut: number; ok?: unknown; sessionExpiree?: boolean }): IssueAnnulation {
  if ('reseau' in r) return 'attendre-reseau';
  if (r.statut === 401 || r.sessionExpiree) return 'attendre-connexion';
  if ((r.statut === 200 || r.statut === 404) && typeof r.ok === 'boolean') return 'faite'; // réponse du serveur, pas d'un portail Wi-Fi
  return 'attendre-reseau';
}

// ---------- Le souvenir « dernier pays, dernière devise » ----------
export type Souvenir = { pays: string | null; nomPays: string | null; devise: string; devisePays: string | null };

// Relu prudemment : localStorage peut contenir n'importe quoi (vieille version, autre script). Seulement des codes et un
// nom de pays court ; tout le reste est ignoré.
export function lireSouvenir(texte: string | null): Souvenir | null {
  if (!texte || texte.length > 300) return null;
  let v: unknown;
  try {
    v = JSON.parse(texte);
  } catch {
    return null;
  }
  const s = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const code = (x: unknown, n: number) => (typeof x === 'string' && new RegExp(`^[A-Z]{${n}}$`).test(x) ? x : null);
  const devise = code(s.devise, 3);
  if (!devise) return null;
  const pays = s.pays === 'voyage' ? 'voyage' : code(s.pays, 2);
  const nomPays = pays && typeof s.nomPays === 'string' && s.nomPays.length <= 60 ? s.nomPays : null;
  return { pays, nomPays, devise, devisePays: code(s.devisePays, 3) };
}

export const ecrireSouvenir = (s: Souvenir) => JSON.stringify({ pays: s.pays, nomPays: s.nomPays, devise: s.devise, devisePays: s.devisePays });
