// Déconnexion : Better Auth supprime la session et efface le cookie, puis retour à la page de connexion.
// (Pas de verrou ici : se déconnecter sans être connecté ne fait rien de mal.)
import type { APIRoute } from 'astro';
import { PAGE_CONNEXION } from '../../lib/acces';
import { creerAuth } from '../../lib/auth';
import { redirigerAvecCookies } from '../../lib/redirection';

export const POST: APIRoute = async ({ request }) => {
  // 1. Better Auth ferme la session ; sa réponse contient le cookie « effacé »
  const reponseAuth = await creerAuth().api.signOut({ headers: request.headers, asResponse: true });
  // 2. On renvoie vers la page de connexion en transmettant ce cookie au navigateur
  return redirigerAvecCookies(reponseAuth, PAGE_CONNEXION);
};
