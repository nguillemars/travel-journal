// Tables de la connexion, imposées par la bibliothèque Better Auth (d'où leurs noms anglais).
// Liste obtenue auprès de Better Auth elle-même (getAuthTables), pas recopiée à la main.
//   user         : le propriétaire (une seule ligne)
//   session      : les connexions en cours (durée : DUREE_SESSION_JOURS, dans src/lib/connexion.ts)
//   account      : les moyens de connexion liés au compte (ici, seulement l'e-mail)
//   verification : les liens et codes envoyés par e-mail, en attente d'utilisation (durée : DUREE_LIEN_MINUTES)
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const horodatage = (nom: string) => integer(nom, { mode: 'timestamp_ms' }).notNull();

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: horodatage('created_at'),
  updatedAt: horodatage('updated_at'),
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: horodatage('expires_at'),
  token: text('token').notNull().unique(),
  createdAt: horodatage('created_at'),
  updatedAt: horodatage('updated_at'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
  scope: text('scope'),
  password: text('password'),
  createdAt: horodatage('created_at'),
  updatedAt: horodatage('updated_at'),
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: horodatage('expires_at'),
  createdAt: horodatage('created_at'),
  updatedAt: horodatage('updated_at'),
});

// Heures d'envoi des e-mails de connexion, pour limiter leur nombre (5 par quart d'heure).
// Table à nous (pas à Better Auth) ; on n'y garde que l'heure, et les lignes de plus d'un jour sont effacées.
export const envoisConnexion = sqliteTable('envois_connexion', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  envoyeLe: horodatage('envoye_le'),
  // Empreinte de l'appareil (jamais l'adresse IP elle-même) : voir empreinteAppareil, src/lib/connexion.ts
  empreinteAppareil: text('empreinte_appareil').notNull().default(''),
});
