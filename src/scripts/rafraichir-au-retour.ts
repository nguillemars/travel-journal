// Recharge la page quand on revient dans l'application après une absence (Q83). Code exécuté dans le navigateur.
//
// Pourquoi : l'application de l'écran d'accueil (iPhone) n'a ni bouton ↻ ni geste « tirer pour recharger » ;
// en la rouvrant, iOS remontre la page telle qu'elle était, parfois depuis des heures (nouvelles demandes d'accès
// invisibles). Utilisé seulement par le tableau de bord et la page « Lecteurs » : jamais sur une fiche d'étape,
// où une saisie en cours serait perdue. Règles (durée, garde-fous, adresse) : src/lib/rechargement.ts.
import { EVENEMENT_ETAT_PHOTOS, type EtatPhotos } from '../lib/photos';
import { adresseARecharger, doitRecharger } from '../lib/rechargement';

let cacheeDepuis: number | null = null;
let envoiEnCours = false;

// La file d'envoi des photos annonce son état (src/scripts/file-envoi.ts)
document.addEventListener(EVENEMENT_ETAT_PHOTOS, (ev) => {
  envoiEnCours = Boolean((ev as CustomEvent<EtatPhotos>).detail?.enMarche);
});

// Du texte dans un champ marqué data-garder-saisie (« Inviter quelqu'un ») ?
const saisieEnCours = () =>
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-garder-saisie] input:not([type=hidden]), [data-garder-saisie] textarea')].some(
    (champ) => champ.value.trim() !== '',
  );

function auRetour() {
  const absenceMs = cacheeDepuis === null ? 0 : Date.now() - cacheeDepuis;
  cacheeDepuis = null;
  const dialogueOuvert = document.querySelector('dialog[open]') !== null; // « Supprimer Osaka ? » encore affiché
  if (doitRecharger({ absenceMs, envoiEnCours, saisieEnCours: saisieEnCours(), dialogueOuvert })) location.replace(adresseARecharger(location.href));
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') cacheeDepuis ??= Date.now();
  else auRetour();
});
// Page remontrée depuis la mémoire du navigateur (bouton « retour », réouverture) : même règle
addEventListener('pagehide', () => (cacheeDepuis ??= Date.now()));
addEventListener('pageshow', (ev) => ev.persisted && auRetour());
