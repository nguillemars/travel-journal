// File des dépenses saisies sans réseau (budget, MB3 ; spec §6 « Saisie hors ligne »). Code exécuté dans le navigateur.
//
// Les dépenses attendent dans une petite base du téléphone (IndexedDB), rangées par le formulaire hors ligne
// (public/hors-ligne/saisie.html) ou par l'écran Saisir quand le réseau manque. Elles partent, une par une et dans l'ordre,
// à l'ouverture de l'application, au retour du réseau (online), au retour dans l'application (visibilitychange) et dès
// qu'une dépense est gardée, comme les photos (file-envoi.ts). Safari n'envoie rien en arrière-plan : il faut que
// l'application soit ouverte. Chaque dépense garde sa clé d'envoi : le serveur ne l'enregistre jamais deux fois.
// « Annuler » ne l'efface pas tout de suite : il la marque, et la file demande au serveur de la supprimer (au cas où elle
// y serait arrivée malgré une réponse perdue), puis l'efface. Règles : src/lib/budget/hors-ligne.ts, testées.
import {
  aTraiter, BASE_SAISIES, corpsDEnvoi, estGardee, issueDeLAnnulation, issueDeLEnvoi, MAGASIN_SAISIES, type SaisieEnAttente, VERSION_BASE_SAISIES,
} from '../lib/budget/hors-ligne';

export type EtatSaisies = { enAttente: number; refusees: number; pause: 'reseau' | 'connexion' | null; enMarche: boolean };

function ouvrirBase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const demande = indexedDB.open(BASE_SAISIES, VERSION_BASE_SAISIES);
    demande.onupgradeneeded = () => {
      if (!demande.result.objectStoreNames.contains(MAGASIN_SAISIES)) demande.result.createObjectStore(MAGASIN_SAISIES, { keyPath: 'cle' });
    };
    demande.onsuccess = () => resolve(demande.result);
    demande.onerror = () => reject(demande.error);
  });
}

// Une opération dans une transaction : terminée quand tout est écrit, en erreur si elle est annulée (téléphone plein :
// l'erreur précise est notée quand elle survient, l'annulation qui suit la transmet)
async function operation<T>(mode: IDBTransactionMode, faire: (magasin: IDBObjectStore) => IDBRequest<T> | void) {
  const base = await ouvrirBase();
  return new Promise<T | undefined>((resolve, reject) => {
    const transaction = base.transaction(MAGASIN_SAISIES, mode);
    const demande = faire(transaction.objectStore(MAGASIN_SAISIES));
    let erreurDemande: DOMException | null = null;
    transaction.onerror = (ev) => {
      erreurDemande ??= (ev.target as IDBRequest).error;
    };
    transaction.oncomplete = () => {
      base.close();
      resolve(demande ? demande.result : undefined);
    };
    transaction.onabort = () => {
      base.close();
      reject(erreurDemande ?? transaction.error ?? new Error('Transaction annulée'));
    };
  });
}

const toutes = async () => ((await operation<SaisieEnAttente[]>('readonly', (m) => m.getAll())) ?? []).sort((a, b) => a.gardeeLe - b.gardeeLe);
// Réécrit une dépense SEULEMENT si elle est encore là (annulée ou retirée pendant son envoi : elle ne doit pas revenir)
const reecrire = (cle: string, changer: (s: SaisieEnAttente) => SaisieEnAttente) =>
  operation('readwrite', (m) => {
    const lecture = m.get(cle);
    lecture.onsuccess = () => lecture.result && m.put(changer(lecture.result as SaisieEnAttente));
  });
const effacer = (cle: string) => operation('readwrite', (m) => m.delete(cle));

// Garder une dépense (écran Saisir sans réseau), et tenter tout de suite de l'envoyer : un réseau qui flanche une seconde
// ne déclenche aucun évènement « online », il ne faut pas attendre le prochain retour dans l'application
export async function garder(s: SaisieEnAttente) {
  await operation('readwrite', (m) => m.put(s));
  await annoncer();
  void lancer();
}
export const estEnAttente = async (cle: string) => {
  const s = await operation<SaisieEnAttente | undefined>('readonly', (m) => m.get(cle));
  return !!s && !s.annulee;
};
// « Annuler » une dépense encore sur le téléphone : marquée, puis la file s'en occupe (voir en tête)
export async function annuler(cle: string) {
  await reecrire(cle, (s) => ({ ...s, annulee: true }));
  await annoncer();
  void lancer();
}
// Les dépenses refusées par le serveur (mises de côté) : retirées du téléphone à la demande
export async function retirerRefusees() {
  for (const s of await toutes()) if (s.refusee) await effacer(s.cle);
  await annoncer();
}
// Déconnexion (téléphone prêté ou perdu) : tout effacer, à la demande
export const nombreEnAttente = async () => (await toutes()).filter(estGardee).length;
export async function viderFile() {
  await operation('readwrite', (m) => m.clear());
  await annoncer();
}

// ---------- État, pour les bandeaux ----------
let enMarche = false;
let pause: EtatSaisies['pause'] = null;
const abonnes = new Set<(e: EtatSaisies) => void>();
export function suivre(fonction: (e: EtatSaisies) => void) {
  abonnes.add(fonction);
  void annoncer();
}
async function annoncer() {
  const liste = await toutes().catch(() => [] as SaisieEnAttente[]);
  const etat = { enAttente: liste.filter(estGardee).length, refusees: liste.filter((s) => s.refusee).length, pause, enMarche };
  abonnes.forEach((f) => f(etat));
}

// ---------- Envoi ----------
async function poster(adresse: string, corps: object) {
  try {
    const reponse = await fetch(adresse, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(corps) });
    const json = (await reponse.json().catch(() => ({}))) as { ok?: unknown; sessionExpiree?: boolean; erreur?: string; erreurs?: Record<string, string> };
    return { statut: reponse.status, ...json, motif: Object.values(json.erreurs ?? {})[0] ?? json.erreur };
  } catch {
    return { reseau: true as const };
  }
}

// Une tournée : la plus ancienne dépense à traiter, relue à chaque tour (elle a pu être annulée entre-temps), jusqu'à ce
// qu'il n'en reste plus, ou au premier manque de réseau ou session expirée (tout reste en attente, dans l'ordre).
// Une seule tournée à la fois.
export async function lancer() {
  if (enMarche) return;
  enMarche = true;
  pause = null;
  try {
    for (;;) {
      const s = (await toutes()).find(aTraiter);
      if (!s) break;
      await annoncer();
      if (s.annulee) {
        const r = await poster('/admin/budget/annuler', { cle_envoi: s.cle });
        const issue = issueDeLAnnulation(r);
        if (issue !== 'faite') {
          pause = issue === 'attendre-connexion' ? 'connexion' : 'reseau';
          break;
        }
        await effacer(s.cle);
        continue;
      }
      const r = await poster('/admin/budget/enregistrer', corpsDEnvoi(s));
      const issue = issueDeLEnvoi(r);
      if (issue === 'envoyee') {
        // Annulée pendant l'envoi ? Elle reste (marquée) : le tour suivant demandera au serveur de la supprimer
        const encore = await operation<SaisieEnAttente | undefined>('readonly', (m) => m.get(s.cle));
        if (!encore?.annulee) await effacer(s.cle);
      } else if (issue === 'refusee') {
        await reecrire(s.cle, (x) => ({ ...x, refusee: ('motif' in r && r.motif) || 'refusée par le serveur' }));
      } else {
        pause = issue === 'attendre-connexion' ? 'connexion' : 'reseau';
        break;
      }
    }
  } catch {
    console.warn('budget:file-saisies-echec'); // base du téléphone illisible (navigation privée…) : rien à envoyer
  } finally {
    enMarche = false;
    await annoncer();
  }
}

// Déclencheurs : ouverture (appel de demarrer()), retour du réseau, retour dans l'application
let demarree = false;
export function demarrer() {
  if (demarree) return;
  demarree = true;
  void lancer();
  window.addEventListener('online', () => void lancer());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void lancer();
  });
}
