// Le lien de connexion reçu par e-mail : la SEULE adresse technique de Better Auth ouverte au public.
//
// Ne jamais remettre une route « attrape-tout » (/api/auth/[...tout]) : elle ouvrait toute l'API de Better Auth, dont la
// fabrication de codes à 6 chiffres sans limite ni e-mail (faille corrigée le 24/11). La page de connexion et la
// déconnexion appellent Better Auth directement, côté serveur : elles n'ont pas besoin d'autres adresses.
// Vérification permanente : npm run test:acces.
import type { APIRoute } from 'astro';
import { creerAuth } from '../../../../lib/auth';

export const GET: APIRoute = ({ request }) => creerAuth().handler(request);
