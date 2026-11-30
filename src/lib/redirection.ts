// Redirige le navigateur vers une autre page en gardant les cookies posés par Better Auth
// (cookie de session à la connexion, cookie effacé à la déconnexion).
export function redirigerAvecCookies(reponseAuth: Response, vers: string) {
  const entetes = new Headers({ Location: vers });
  reponseAuth.headers.getSetCookie().forEach((cookie) => entetes.append('Set-Cookie', cookie));
  // 303 : « va voir cette page » ; le navigateur la charge en GET, sans renvoyer le formulaire
  return new Response(null, { status: 303, headers: entetes });
}
