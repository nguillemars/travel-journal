// Budget : lecture prudente du corps d'une requête : JSON (enregistrer, annuler une saisie) et fichier de relevé (import).
// Testé dans requete.test.ts.
//  - Content-Type « application/json » exigé : un formulaire d'un autre site ne peut pas l'imiter sans être bloqué
//    par le navigateur (CORS), une protection de plus contre les envois bricolés ;
//  - 4 Ko au plus : une saisie tient en quelques centaines d'octets.
const TAILLE_MAX = 4096;

export type CorpsLu = { ok: true; valeur: unknown } | { ok: false; statut: 400 | 413 | 415; erreur: string };

export async function lireCorpsJson(requete: Request): Promise<CorpsLu> {
  const type = requete.headers.get('Content-Type') ?? '';
  if (!/^application\/json(\s*;|$)/i.test(type)) return { ok: false, statut: 415, erreur: 'Format attendu : JSON.' };
  const annonce = Number(requete.headers.get('Content-Length') ?? 0);
  if (annonce > TAILLE_MAX) return { ok: false, statut: 413, erreur: 'Envoi trop gros.' };
  const texte = await requete.text().catch(() => null);
  if (texte === null) return { ok: false, statut: 400, erreur: 'Envoi illisible.' };
  if (new TextEncoder().encode(texte).length > TAILLE_MAX) return { ok: false, statut: 413, erreur: 'Envoi trop gros.' };
  try {
    return { ok: true, valeur: JSON.parse(texte) };
  } catch {
    return { ok: false, statut: 400, erreur: 'Envoi illisible.' };
  }
}

// ---------- Fichier de relevé (import, MB1) ----------
// Formulaire « multipart » avec un champ « fichier » de 2 Mo au plus, lu en texte (UTF-8), en mémoire seulement.
// Astro bloque les formulaires venant d'un autre site (checkOrigin).
// reponses : le champ texte « reponses » envoyé avec « Importer » (réponses aux questions de l'aperçu, MB2), vide sinon
export type FichierLu = { ok: true; texte: string; reponses: string | null } | { ok: false; statut: 400 | 413 | 415; erreur: string };

export async function lireFichierEnvoye(requete: Request, tailleMax: number): Promise<FichierLu> {
  const trop = { ok: false as const, statut: 413 as const, erreur: `Fichier trop gros : ${Math.round(tailleMax / 1024 / 1024)} Mo au plus.` };
  if (!/^multipart\/form-data\s*;/i.test(requete.headers.get('Content-Type') ?? '')) return { ok: false, statut: 415, erreur: 'Envoi inattendu.' };
  if (Number(requete.headers.get('Content-Length') ?? 0) > tailleMax + 64 * 1024) return trop;
  const formulaire = await requete.formData().catch(() => null);
  const fichier = formulaire?.get('fichier');
  if (!(fichier instanceof File) || fichier.size === 0) return { ok: false, statut: 400, erreur: 'Aucun fichier reçu.' };
  if (fichier.size > tailleMax) return trop;
  const reponses = formulaire?.get('reponses');
  return { ok: true, texte: await fichier.text(), reponses: typeof reponses === 'string' ? reponses : null };
}
