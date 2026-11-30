// File d'envoi des photos qui SURVIT (Q75, option A du mode hors connexion). Code exécuté dans le navigateur.
//
// Dès qu'on choisit des photos, elles sont rangées dans une petite base du téléphone (IndexedDB), AVANT toute
// compression ou tout envoi. Ensuite, une par une et dans l'ordre choisi (Q55) : compression, envoi, et la photo
// arrivée est retirée du téléphone. Réseau coupé, application fermée, page rechargée, session expirée : rien n'est
// perdu ; l'envoi reprend à la prochaine ouverture de l'administration, ou dès que le réseau revient.
// Limite de Safari sur iPhone : rien ne part en arrière-plan, il faut que l'application soit ouverte.
import { PAGE_CONNEXION } from '../lib/acces';
import { ESSAIS_MAX, EVENEMENT_ETAT_PHOTOS, issueDeLEnvoi, type EtatPhotos } from '../lib/photos';
import { ErreurPhoto, envoyerPhoto, preparerPhoto } from './compression-photo';

// Une photo en attente sur le téléphone.
// - cle : tirée au hasard, envoyée avec la photo : le serveur ne l'enregistre jamais deux fois (réponse perdue…) ;
// - donnees : le fichier lui-même, gardé en octets (plus sûr que le fichier d'origine dans Safari, une fois l'appli rouverte) ;
// - ville : le nom de l'étape au moment du choix, seulement pour l'affichage (bannière) ;
// - essais : envois échoués alors que le réseau semblait marcher ; probleme : refusée ou illisible, mise de côté.
export type EnvoiEnAttente = {
  id: number; cle: string; etapeId: number; ville: string; nom: string; type: string; donnees: ArrayBuffer; essais: number; probleme?: string;
};

// Ce que la file annonce à l'affichage (section photos de la fiche, bannière, fiche de l'étape)
export type EvenementFile =
  | { type: 'liste'; enAttente: EnvoiEnAttente[]; enMarche: boolean } // l'état complet, après chaque changement
  | { type: 'progression'; id: number; etape: 'compression' | 'envoi'; fraction: number }
  | { type: 'envoyee'; envoi: EnvoiEnAttente; photoId: number; miniature: Blob }
  | { type: 'pause'; raison: 'reseau' | 'connexion'; message: string };

// Erreur « attendue » au moment de ranger les photos (téléphone plein, navigation privée), message en français
export class ErreurStockage extends Error {}

// ---------- La base du téléphone (IndexedDB) ----------
const BASE = 'carnet-envois';
const MAGASIN = 'photos';

function ouvrirBase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const demande = indexedDB.open(BASE, 2);
    demande.onupgradeneeded = () => {
      // Version 2 : la photo est gardée en octets (donnees) avec une clé d'envoi ; on repart d'un magasin neuf
      if (demande.result.objectStoreNames.contains(MAGASIN)) demande.result.deleteObjectStore(MAGASIN);
      demande.result.createObjectStore(MAGASIN, { keyPath: 'id', autoIncrement: true });
    };
    demande.onsuccess = () => resolve(demande.result);
    demande.onerror = () => reject(demande.error);
  });
}

// Une opération sur le magasin des photos, dans une transaction : terminée quand tout est bien écrit, ou en
// erreur si elle est annulée (téléphone plein : la transaction est « abandonnée », pas seulement en erreur).
async function operation<T>(mode: IDBTransactionMode, faire: (magasin: IDBObjectStore) => IDBRequest<T> | void) {
  const base = await ouvrirBase();
  return new Promise<T | undefined>((resolve, reject) => {
    const transaction = base.transaction(MAGASIN, mode);
    const demande = faire(transaction.objectStore(MAGASIN));
    transaction.oncomplete = () => {
      base.close();
      resolve(demande ? demande.result : undefined);
    };
    // L'erreur précise (ex. téléphone plein) est notée quand elle survient ; l'annulation qui suit la transmet
    let erreurDemande: DOMException | null = null;
    transaction.onerror = (ev) => {
      erreurDemande ??= (ev.target as IDBRequest).error;
    };
    transaction.onabort = () => {
      base.close();
      reject(erreurDemande ?? transaction.error ?? new Error('Transaction annulée'));
    };
  });
}

// Toutes les photos en attente, dans l'ordre où elles ont été choisies
export async function enAttente() {
  const tout = (await operation<EnvoiEnAttente[]>('readonly', (m) => m.getAll())) ?? [];
  return tout.sort((a, b) => a.id - b.id);
}

// Range les photos choisies sur le téléphone, une par une (lire une photo en octets prend un peu de mémoire :
// une à la fois, pour ne pas saturer le téléphone), puis lance l'envoi.
export async function ajouterPhotos(etapeId: number, ville: string, fichiers: File[]) {
  try {
    for (const fichier of fichiers) {
      const donnees = await fichier.arrayBuffer();
      await operation('readwrite', (m) => m.add({ cle: crypto.randomUUID(), etapeId, ville, nom: fichier.name, type: fichier.type, donnees, essais: 0 }));
    }
  } catch (erreur) {
    annoncerListe();
    const plein = (erreur as DOMException)?.name === 'QuotaExceededError';
    throw new ErreurStockage(plein
      ? 'Plus assez de place sur le téléphone pour garder ces photos : envoie d’abord celles en attente, ou choisis-en moins.'
      : 'Impossible de garder les photos sur le téléphone (navigation privée ?). Réessaie.');
  }
  annoncerListe();
  return lancer();
}

export async function retirer(ids: number[]) {
  await operation('readwrite', (m) => ids.forEach((id) => m.delete(id)));
  annoncerListe();
}

// Efface toutes les photos en attente (à la déconnexion, si le propriétaire le demande)
export async function viderFile() {
  await operation('readwrite', (m) => m.clear());
}

// Met à jour une photo de la file SEULEMENT si elle y est encore : une photo retirée pendant son envoi
// (« Retirer », déconnexion) ne doit pas réapparaître si l'envoi échoue ensuite.
async function enregistrer(envoi: EnvoiEnAttente) {
  await operation('readwrite', (m) => {
    const lecture = m.get(envoi.id);
    lecture.onsuccess = () => lecture.result && m.put(envoi);
  });
}

// « Réessayer » sur une photo mise de côté : elle reprend sa place dans la file, compteur d'essais remis à zéro
export async function reprendre(id: number) {
  await operation('readwrite', (m) => {
    const lecture = m.get(id);
    lecture.onsuccess = () => lecture.result && m.put({ ...lecture.result, probleme: undefined, essais: 0 });
  });
  annoncerListe();
  return lancer();
}

// ---------- Les abonnés (affichage) ----------
const abonnes = new Set<(e: EvenementFile) => void>();
export function suivre(abonne: (e: EvenementFile) => void) {
  abonnes.add(abonne);
}
let enPause = false;
function annoncer(e: EvenementFile) {
  if (e.type === 'pause') enPause = true;
  // Chaque abonné est isolé : une erreur d'affichage ne doit jamais perturber l'envoi (ni relancer une photo arrivée)
  abonnes.forEach((abonne) => {
    try {
      abonne(e);
    } catch (erreur) {
      console.error('File d’envoi : erreur d’affichage', erreur);
    }
  });
  if (e.type === 'liste') {
    // Pour la fiche d'une étape : ses photos encore à envoyer, et si la file tourne ou s'est arrêtée (fin ou pause)
    const parEtape: Record<number, number> = {};
    for (const x of e.enAttente) if (!x.probleme) parEtape[x.etapeId] = (parEtape[x.etapeId] ?? 0) + 1;
    document.dispatchEvent(new CustomEvent<EtatPhotos>(EVENEMENT_ETAT_PHOTOS, { detail: { parEtape, enMarche: e.enMarche, enPause } }));
  }
}
async function annoncerListe() {
  try {
    annoncer({ type: 'liste', enAttente: await enAttente(), enMarche });
  } catch {
    // Base du téléphone indisponible (navigation privée) : rien à afficher
  }
}

// ---------- L'envoi, une photo à la fois ----------
let enMarche = false;
const MESSAGE_RESEAU = 'Réseau indisponible : les photos attendent sur ton téléphone et repartiront dès que possible.';

export async function lancer() {
  if (enMarche) return; // une seule file par page
  if (location.pathname === PAGE_CONNEXION) return; // sans connexion, l'envoi échouerait : on attend d'être connecté
  let liste: EnvoiEnAttente[];
  try {
    liste = await enAttente();
  } catch {
    return; // base du téléphone indisponible : rien n'attend
  }
  if (!liste.some((x) => !x.probleme)) return annoncerListe();
  if (!navigator.onLine) {
    // Hors ligne : inutile de compresser une photo pour rien ; on réessaiera au retour du réseau
    annoncer({ type: 'pause', raison: 'reseau', message: MESSAGE_RESEAU });
    return annoncerListe();
  }
  enMarche = true;
  enPause = false;
  try {
    for (;;) {
      liste = await enAttente();
      annoncer({ type: 'liste', enAttente: liste, enMarche });
      const envoi = liste.find((x) => !x.probleme);
      if (!envoi) break;
      let photo;
      try {
        annoncer({ type: 'progression', id: envoi.id, etape: 'compression', fraction: 0 });
        photo = await preparerPhoto(new Blob([envoi.donnees], { type: envoi.type }));
      } catch (erreur) {
        // Photo illisible ou mémoire saturée : message déjà en français ; les autres photos continuent
        await enregistrer({ ...envoi, probleme: erreur instanceof ErreurPhoto ? erreur.message : 'Photo impossible à préparer.' });
        continue;
      }
      annoncer({ type: 'progression', id: envoi.id, etape: 'envoi', fraction: 0 });
      const reponse = await envoyerPhoto(`/admin/etapes/${envoi.etapeId}/photos`, photo, (fraction) =>
        annoncer({ type: 'progression', id: envoi.id, etape: 'envoi', fraction }), envoi.cle);
      // Seules les pannes du serveur comptent (pas les coupures de réseau : un Wi-Fi capricieux ne fait rien abandonner)
      const essais = envoi.essais + (!reponse.ok && reponse.serveur ? 1 : 0);
      const issue = issueDeLEnvoi(reponse, { essais });
      if (reponse.ok) {
        await operation('readwrite', (m) => m.delete(envoi.id));
        annoncer({ type: 'envoyee', envoi, photoId: reponse.id, miniature: photo.miniature });
      } else if (issue === 'attendre-connexion') {
        annoncer({ type: 'pause', raison: 'connexion', message: 'Ta session a expiré : reconnecte-toi, les photos attendent sur ton téléphone.' });
        break;
      } else if (issue === 'attendre-reseau') {
        await enregistrer({ ...envoi, essais });
        annoncer({ type: 'pause', raison: 'reseau', message: MESSAGE_RESEAU });
        break;
      } else {
        // Refusée par le serveur, ou échec répété alors que le réseau marche : mise de côté, les suivantes passent
        await enregistrer({ ...envoi, essais, probleme: reponse.serveur ? `Envoi impossible après ${ESSAIS_MAX} essais (erreur du serveur).` : reponse.erreur });
      }
    }
  } catch (erreur) {
    console.error('File d’envoi : arrêt inattendu', erreur);
  } finally {
    enMarche = false;
    annoncerListe();
  }
}

// Reprise automatique : quand le réseau revient, et quand on revient sur l'application (téléphone sorti de veille)
addEventListener('online', () => lancer());
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && lancer());
