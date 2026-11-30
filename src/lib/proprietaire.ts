// La session du propriétaire, vérifiée auprès de Better Auth (et de la base). Utilisée par le middleware (premier verrou)
// et, une seconde fois, par chaque page et chaque route du budget (second verrou, spec §6 « Sécurité ») : même si le
// middleware sautait, une page du budget ne s'ouvrirait pas sans une vraie session du propriétaire.
import { env } from 'cloudflare:workers';
import { creerAuth } from './auth';
import { estProprietaire } from './connexion';

// L'adresse du propriétaire si sa session est valide (et appartient bien à son adresse, par prudence), sinon null
export async function proprietaireConnecte(entetes: Headers) {
  const session = await creerAuth().api.getSession({ headers: entetes });
  return session && estProprietaire(session.user.email, env.PROPRIETAIRE_EMAIL) ? session.user.email : null;
}

// Second verrou du budget : le middleware a reconnu le propriétaire ET sa session est revérifiée ici
export async function accesBudget(locals: App.Locals, entetes: Headers) {
  return !!locals.proprietaire && (await proprietaireConnecte(entetes)) !== null;
}
