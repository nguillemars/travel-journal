// Règles sur les fichiers photo (fonctions pures, testées dans photos.test.ts).

// Quand on supprime une étape, on efface ses fichiers du stockage R2… sauf ceux qu'une AUTRE étape utilise
// encore (cas des photos de test partagées). Sans doublon, pour ne pas demander deux fois le même effacement.
export function clesASupprimer(clesDeLEtape: string[], clesUtiliseesAilleurs: string[]) {
  const ailleurs = new Set(clesUtiliseesAilleurs);
  return [...new Set(clesDeLEtape)].filter((cle) => !ailleurs.has(cle));
}

// « aucune photo », « 1 photo », « 6 photos » : utilisé par le tableau de bord ET sa fenêtre de confirmation.
export function nombrePhotos(n: number) {
  if (n === 0) return 'aucune photo';
  return `${n} photo${n > 1 ? 's' : ''}`;
}

// Tailles décidées au cadrage (Q30, Q52) : grande version pour le plein écran, miniature pour la frise et la galerie
export const TAILLE_GRANDE = 2560;
export const TAILLE_MINIATURE = 800;
const POIDS_MAX_GRANDE = 10_000_000; // 10 Mo : une photo compressée pèse plutôt 0,5 à 2 Mo
const POIDS_MAX_MINIATURE = 2_000_000;

// Ramène le plus grand côté à « max » pixels en gardant les proportions ; une photo déjà petite reste telle quelle.
export function dimensionsReduites(largeur: number, hauteur: number, max: number) {
  const echelle = Math.min(1, max / Math.max(largeur, hauteur));
  return { largeur: Math.round(largeur * echelle), hauteur: Math.round(hauteur * echelle) };
}

// Les deux formats acceptés, et leur extension de fichier : UNE seule correspondance pour tout le projet
const FORMATS = { 'image/webp': 'webp', 'image/jpeg': 'jpg' } as const;
export type TypePhoto = keyof typeof FORMATS;
export type ExtensionPhoto = (typeof FORMATS)[TypePhoto];

export function extensionDuType(type: string): ExtensionPhoto | null {
  return FORMATS[type as TypePhoto] ?? null;
}

export function typeDeLExtension(extension: ExtensionPhoto): TypePhoto {
  return extension === 'webp' ? 'image/webp' : 'image/jpeg';
}

// Une photo prête à partir (ou à enregistrer) : la grande version, la miniature et les dimensions de la grande
export type PhotoPreparee = { grande: Blob; miniature: Blob; largeur: number; hauteur: number };

// Tous les fichiers d'une liste de photos : grandes versions ET miniatures (les anciennes photos n'en ont pas)
export function clesDesPhotos(liste: { cleR2: string; cleMiniature: string | null }[]) {
  return liste.flatMap((p) => [p.cleR2, p.cleMiniature]).filter((cle): cle is string => !!cle);
}

// Noms des fichiers dans le stockage R2 : rangés par étape, la miniature à côté de la grande.
// « id » est un identifiant aléatoire : deux photos ne peuvent pas porter le même nom.
export function clesPhoto(slug: string, id: string, extension: ExtensionPhoto) {
  return { grande: `etapes/${slug}/${id}.${extension}`, miniature: `etapes/${slug}/${id}-mini.${extension}` };
}

// Vérifications côté serveur d'une photo envoyée (le navigateur l'a déjà compressée ; on ne lui fait pas confiance)
export type EnvoiPhoto = { typeGrande: string; poidsGrande: number; typeMiniature: string; poidsMiniature: number; largeur: number; hauteur: number };

export function verifierEnvoiPhoto(e: EnvoiPhoto): { ok: true; extension: ExtensionPhoto } | { ok: false; erreur: string } {
  const extension = extensionDuType(e.typeGrande);
  if (!extension || e.typeMiniature !== e.typeGrande) return { ok: false, erreur: 'Format d’image non prévu (WebP ou JPEG attendu).' };
  if (e.poidsGrande <= 0 || e.poidsMiniature <= 0) return { ok: false, erreur: 'Fichier vide.' };
  if (e.poidsGrande > POIDS_MAX_GRANDE || e.poidsMiniature > POIDS_MAX_MINIATURE) return { ok: false, erreur: 'Photo trop lourde.' };
  const dimensionOk = (n: number) => Number.isInteger(n) && n > 0 && n <= TAILLE_GRANDE;
  if (!dimensionOk(e.largeur) || !dimensionOk(e.hauteur)) return { ok: false, erreur: 'Dimensions de la photo invalides.' };
  return { ok: true, extension };
}

// File d'envoi qui survit (Q75) : après une tentative d'envoi, que faire de la photo ?
// - 'envoyee'            : arrivée, on la retire du téléphone ;
// - 'attendre-connexion' : session expirée, tout s'arrête, les photos attendent qu'on se reconnecte ;
// - 'attendre-reseau'    : réseau coupé ou réponse illisible, on réessaiera plus tard (rien n'est perdu) ;
// - 'mettre-de-cote'     : refusée par le serveur (format, poids, étape supprimée), les autres continuent.
// - reseau : coupure, délai dépassé, envoi interrompu (Wi-Fi de gare ou d'hôtel…) : on attend, sans jamais abandonner ;
// - serveur : le serveur a répondu par une panne (5xx) ou une réponse illisible. Si cela se répète ESSAIS_MAX fois
//   pour la même photo, elle est mise de côté (avec « Réessayer » et « Retirer ») : sinon elle bloquerait les suivantes.
export const ESSAIS_MAX = 5;
export type IssueEnvoi = 'envoyee' | 'attendre-connexion' | 'attendre-reseau' | 'mettre-de-cote';
export function issueDeLEnvoi(
  reponse: { ok: boolean; sessionExpiree?: boolean; reseau?: boolean; serveur?: boolean },
  { essais = 1 }: { essais?: number } = {},
): IssueEnvoi {
  if (reponse.ok) return 'envoyee';
  if (reponse.sessionExpiree) return 'attendre-connexion';
  if (reponse.serveur) return essais >= ESSAIS_MAX ? 'mettre-de-cote' : 'attendre-reseau';
  if (reponse.reseau) return 'attendre-reseau';
  return 'mettre-de-cote';
}

// Clé d'envoi d'une photo (Q75) : un identifiant aléatoire standard (UUID), tiré par le téléphone
export function cleEnvoiValide(cle: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cle);
}

// L'annonce « état des photos » de la file d'envoi (src/scripts/file-envoi.ts), écoutée par la fiche d'étape
// (attendre la fin de l'envoi avant d'enregistrer) et par le rechargement au retour (ne pas couper un envoi).
// parEtape : photos encore à envoyer, par numéro d'étape ; enMarche : la file tourne ; enPause : elle attend (réseau, connexion).
export const EVENEMENT_ETAT_PHOTOS = 'photos:etat';
export type EtatPhotos = { parEtape: Record<number, number>; enMarche: boolean; enPause: boolean };
