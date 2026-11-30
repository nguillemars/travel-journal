// Limite des e-mails de connexion (Q62) : 5 par quart d'heure et par appareil, 30 par jour en tout.
// Les demandes d'accès des lecteurs (Q77) ont la même limite, mais leur propre compteur du jour : 30 demandes
// envoyées par des inconnus ne doivent jamais empêcher le propriétaire de recevoir son e-mail de connexion.
// Réglages dans src/lib/connexion.ts (LIMITE_ENVOIS).
import { lt, sql } from 'drizzle-orm';
import { LIMITE_ENVOIS } from '../lib/connexion';
import { db } from '.';
import { envoisConnexion } from './schema-auth';

const MINUTE = 60 * 1000;
const JOUR = 24 * 60 * MINUTE;

// Réserve un envoi s'il reste de la place, et dit si c'est le cas.
// Compter puis noter en deux temps laisserait passer plusieurs demandes arrivées au même instant (chacune
// compterait « 4 » avant que les autres soient notées). Ici, la base compte ET note en UNE seule instruction :
// elle traite les écritures l'une après l'autre, donc la 6e demande voit forcément les 5 premières.
// Un envoi réservé compte même si l'e-mail échoue ensuite : c'est voulu, la limite reste une limite.
// famille « lecteurs » : l'empreinte est préfixée par « l: » (les empreintes de connexion sont en hexadécimal, sans « : »)
export async function reserverEnvoi(empreinteAppareil: string, maintenant = Date.now(), famille: 'connexion' | 'lecteurs' = 'connexion') {
  const empreinte = famille === 'lecteurs' ? `l:${empreinteAppareil}` : empreinteAppareil;
  const memeFamille = famille === 'lecteurs' ? sql`empreinte_appareil LIKE 'l:%'` : sql`empreinte_appareil NOT LIKE 'l:%'`;
  // Ménage : on ne garde rien au-delà d'un jour
  await db.delete(envoisConnexion).where(lt(envoisConnexion.envoyeLe, new Date(maintenant - JOUR)));

  const depuisQuartDHeure = maintenant - LIMITE_ENVOIS.fenetreMinutes * MINUTE;
  const depuisUnJour = maintenant - JOUR;
  const resultat = await db.run(sql`
    INSERT INTO envois_connexion (envoye_le, empreinte_appareil)
    SELECT ${maintenant}, ${empreinte}
    WHERE (SELECT count(*) FROM envois_connexion WHERE empreinte_appareil = ${empreinte} AND envoye_le >= ${depuisQuartDHeure}) < ${LIMITE_ENVOIS.parAppareil}
      AND (SELECT count(*) FROM envois_connexion WHERE envoye_le >= ${depuisUnJour} AND ${memeFamille}) < ${LIMITE_ENVOIS.parJour}`);
  return resultat.meta.changes === 1; // 1 ligne ajoutée = envoi autorisé ; 0 = limite atteinte
}
