// Connexion du propriétaire avec Better Auth : lien magique ET code à 6 chiffres, dans le même e-mail (Q58).
//
// Better Auth fournit le lien et le code par deux appels séparés. Pour n'envoyer qu'UN e-mail, la page de
// connexion passe un « envoi en préparation » : les deux fonctions d'envoi y déposent le lien et le code, puis
// la page envoie elle-même l'e-mail. Sans envoi en préparation, aucun e-mail ne part.
// Attention : cela n'empêche PAS Better Auth de fabriquer un code (faille corrigée le 24/11). La vraie protection est que
// son API n'est pas ouverte au public : voir src/pages/api/auth/magic-link/verify.ts.
import { env } from 'cloudflare:workers';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { emailOTP, magicLink } from 'better-auth/plugins';
import { db } from '../db';
import * as schemaAuth from '../db/schema-auth';
import { DUREE_LIEN_MINUTES, DUREE_SESSION_JOURS, estProprietaire, type LienEtCode } from './connexion';

export type EnvoiEnPreparation = Partial<LienEtCode>;

const UN_JOUR = 24 * 60 * 60; // en secondes
const DUREE_LIEN_SECONDES = DUREE_LIEN_MINUTES * 60; // Better Auth compte en secondes

export function creerAuth(envoiEnPreparation?: EnvoiEnPreparation) {
  const autorise = (email: string) => estProprietaire(email, env.PROPRIETAIRE_EMAIL);

  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    // D1 ne gère pas les transactions classiques : on les désactive
    database: drizzleAdapter(db, { provider: 'sqlite', schema: schemaAuth, transaction: false }),
    // Pas de mot de passe : seulement le lien et le code par e-mail
    emailAndPassword: { enabled: false },
    // Session de 30 jours. Le cookie expire 30 jours après la connexion : on se reconnecte alors
    // (la prolongation côté base, une fois par jour, n'est pas renvoyée au navigateur, et c'est voulu : simple).
    session: { expiresIn: DUREE_SESSION_JOURS * UN_JOUR, updateAge: UN_JOUR },
    // En production, cookie « Secure » (envoyé seulement en https), sans dépendre d'un autre réglage
    advanced: { useSecureCookies: import.meta.env.PROD },
    // Garde-fou : aucun compte ne peut être créé pour une autre adresse que celle du propriétaire
    databaseHooks: {
      user: {
        create: {
          before: async (utilisateur) => (autorise(utilisateur.email) ? { data: utilisateur } : false),
        },
      },
    },
    plugins: [
      magicLink({
        expiresIn: DUREE_LIEN_SECONDES,
        storeToken: 'hashed', // la base ne garde qu'une empreinte du lien, pas le lien lui-même
        sendMagicLink: async ({ email, url }) => {
          if (envoiEnPreparation && autorise(email)) envoiEnPreparation.lien = url;
        },
      }),
      emailOTP({
        otpLength: 6,
        expiresIn: DUREE_LIEN_SECONDES,
        allowedAttempts: 3, // après 3 essais faux, le code est annulé (même le bon code est alors refusé)
        storeOTP: 'hashed',
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (envoiEnPreparation && type === 'sign-in' && autorise(email)) envoiEnPreparation.code = otp;
        },
      }),
    ],
  });
}
