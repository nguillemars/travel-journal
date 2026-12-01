// Structure de la base de données, décrite avec Drizzle.
// À partir de ce fichier, Drizzle génère les migrations SQL (dossier drizzle/).
import { sql } from 'drizzle-orm';
import { integer, real, sqliteTable, text, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

// La liste des transports vit dans src/lib/transports.ts (chargeable par les tests)
import { TRANSPORTS } from '../lib/transports';
import { STATUTS_LECTEUR } from '../lib/lecteurs';

export const etapes = sqliteTable('etapes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  titre: text('titre').notNull(),
  ville: text('ville').notNull(),
  pays: text('pays').notNull(),
  // Code ISO du pays sur 2 lettres (« JP », « KR », « FR »), pour afficher son drapeau.
  // Fourni par le géocodage Open-Meteo (champ country_code). Vide = pas de drapeau.
  codePays: text('code_pays'),
  dateDebut: text('date_debut').notNull(), // format AAAA-MM-JJ
  dateFin: text('date_fin'), // facultative : vide = étape en cours
  recit: text('recit'),
  latitude: real('latitude').notNull(),
  longitude: real('longitude').notNull(),
  fuseau: text('fuseau').notNull(), // ex. "Asia/Tokyo"
  // Comment on est arrivé à cette étape. Vide pour le point de départ.
  transport: text('transport', { enum: TRANSPORTS }),
  // Vrai pour le point de départ du voyage (Paris) : une seule ligne concernée.
  estDepart: integer('est_depart', { mode: 'boolean' }).notNull().default(false),
  // Retour à un lieu déjà visité (Q73) : le numéro de l'étape d'origine (ex. Kanazawa), vide pour un lieu nouveau.
  // Un retour n'a que sa date et son transport ; le reste (nom, récit, photos) est celui de l'origine.
  // Si l'étape d'origine est supprimée, ses retours le sont aussi (cascade).
  retourDe: integer('retour_de').references((): AnySQLiteColumn => etapes.id, { onDelete: 'cascade' }),
  creeLe: text('cree_le').notNull().default(sql`(CURRENT_TIMESTAMP)`),
  modifieLe: text('modifie_le').notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export const photos = sqliteTable('photos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  // Chaque photo appartient à une étape ; si l'étape est supprimée, ses photos aussi (cascade)
  etapeId: integer('etape_id')
    .notNull()
    .references(() => etapes.id, { onDelete: 'cascade' }),
  cleR2: text('cle_r2').notNull(), // adresse de la grande version dans R2 (2 560 px, pour le plein écran)
  // Adresse de la miniature (800 px, pour la frise et la galerie). Vide pour les anciennes photos : on prend alors la grande.
  cleMiniature: text('cle_miniature'),
  largeur: integer('largeur').notNull(),
  hauteur: integer('hauteur').notNull(),
  position: integer('position').notNull().default(0),
  // Clé tirée au hasard par le téléphone pour chaque photo de sa file d'envoi (Q75) : si la même photo arrive deux fois
  // (réponse perdue, deux onglets), le serveur reconnaît la clé et ne l'enregistre pas en double. Vide pour les anciennes.
  cleEnvoi: text('cle_envoi').unique(),
  creeLe: text('cree_le').notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export type Etape = typeof etapes.$inferSelect;
export type Photo = typeof photos.$inferSelect;

// ---------- Accès des lecteurs (Q77 à Q81) ----------
// Horodatages en millisecondes (comme les tables de connexion) : comparaisons simples avec Date.now()
const instant = (nom: string) => integer(nom, { mode: 'timestamp_ms' });

// Les personnes qui ont demandé (ou reçu) l'accès au carnet. Une ligne par adresse e-mail.
export const lecteurs = sqliteTable('lecteurs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  prenom: text('prenom').notNull(),
  email: text('email').notNull().unique(), // toujours en minuscules
  statut: text('statut', { enum: STATUTS_LECTEUR }).notNull().default('en-attente'),
  demandeLe: instant('demande_le').notNull(),
  decideLe: instant('decide_le'), // accepté, refusé ou retiré le…
  accesJusquau: instant('acces_jusquau'), // fin des 120 jours ; vide tant que le lien n'a pas été utilisé
  derniereVisite: instant('derniere_visite'),
  nbVisites: integer('nb_visites').notNull().default(0),
  // Accès obtenu en payant (Stripe) : à sa fin, le lecteur repaie. Faux pour un lecteur invité ou accepté par le propriétaire (gratuit).
  payant: integer('payant', { mode: 'boolean' }).notNull().default(false),
});

// Paiements Stripe des lecteurs (prix libre) : une ligne par session Checkout payée. Gardés même si le lecteur est effacé
// (trace des sommes reçues). « a-rembourser » : payé alors que le propriétaire avait refusé ou retiré l'accès.
export const paiements = sqliteTable('paiements', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sessionStripe: text('session_stripe').notNull().unique(), // cs_live_… : un même paiement n'est jamais compté deux fois
  lecteurId: integer('lecteur_id').references(() => lecteurs.id, { onDelete: 'set null' }),
  prenom: text('prenom').notNull(),
  email: text('email').notNull(),
  centimes: integer('centimes').notNull(),
  statut: text('statut', { enum: ['paye', 'a-rembourser'] }).notNull(),
  payeLe: instant('paye_le').notNull(),
});

// Liens d'accès envoyés par e-mail : seule l'EMPREINTE du jeton est gardée ; valables 7 jours, une seule fois
export const liensLecteurs = sqliteTable('liens_lecteurs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  lecteurId: integer('lecteur_id').notNull().references(() => lecteurs.id, { onDelete: 'cascade' }),
  empreinte: text('empreinte').notNull().unique(),
  expireLe: instant('expire_le').notNull(),
  utiliseLe: instant('utilise_le'),
});

// Visites du carnet par les lecteurs (Q80) : une ligne par visite (une même personne revenue dans la demi-heure = une visite)
export const visites = sqliteTable('visites', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  lecteurId: integer('lecteur_id').notNull().references(() => lecteurs.id, { onDelete: 'cascade' }),
  le: instant('le').notNull(),
});

export type Lecteur = typeof lecteurs.$inferSelect;
export type Paiement = typeof paiements.$inferSelect;
