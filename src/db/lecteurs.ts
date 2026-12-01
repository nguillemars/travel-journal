// Accès des lecteurs (Q77 à Q81) : lectures et écritures en base, envoi des e-mails.
// Règles pures (durées, cookie signé, e-mails) : src/lib/lecteurs.ts.
import { env } from 'cloudflare:workers';
import { and, count, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { envoyerEmail } from '../lib/email';
import {
  ACCES_JOURS, LIEN_JOURS, accesValide, cookieLecteur, emailLienAcces, emailNouvelleDemande, empreinte, estNouvelleVisite,
  lireCookieLecteur, nouveauJeton, suiteDeLaDemande,
} from '../lib/lecteurs';
import { db } from '.';
import { lecteurs, liensLecteurs, visites, type Lecteur } from './schema';

const JOUR = 24 * 60 * 60 * 1000;
const adresseDuSite = () => env.BETTER_AUTH_URL; // https://exemple.com en ligne, http://localhost:4321 sur le Mac

// ---------- Les liens d'accès ----------
// Un nouveau lien d'accès (jeton aléatoire ; seule son empreinte est gardée) : renvoie l'adresse à mettre dans l'e-mail
export async function nouveauLien(lecteurId: number) {
  const jeton = nouveauJeton();
  await db.insert(liensLecteurs).values({ lecteurId, empreinte: await empreinte(jeton), expireLe: new Date(Date.now() + LIEN_JOURS * JOUR) });
  return `${adresseDuSite()}/acces/lien?jeton=${jeton}`;
}

// Un nouveau lien, envoyé par e-mail
async function envoyerLien(lecteur: Pick<Lecteur, 'id' | 'prenom' | 'email'>) {
  const lien = await nouveauLien(lecteur.id);
  await envoyerEmail({ destinataire: lecteur.email, ...emailLienAcces({ prenom: lecteur.prenom, lien }) });
}

// Le lecteur à qui appartient un lien encore valable (pour la page « Ouvrir le carnet », sans encore l'utiliser)
export async function lecteurDuLien(jeton: string) {
  const [ligne] = await db
    .select({ prenom: lecteurs.prenom, statut: lecteurs.statut })
    .from(liensLecteurs)
    .innerJoin(lecteurs, eq(lecteurs.id, liensLecteurs.lecteurId))
    .where(and(eq(liensLecteurs.empreinte, await empreinte(jeton)), isNull(liensLecteurs.utiliseLe), gt(liensLecteurs.expireLe, new Date())));
  return ligne?.statut === 'accepte' ? ligne : null;
}

// Utilise un lien (une seule fois) : ouvre l'accès pour 120 jours et renvoie la valeur du cookie à poser.
// Accès PAYÉ : le lien ouvre le carnet sur un autre appareil jusqu'à la fin déjà payée, sans la repousser.
export async function utiliserLien(jeton: string) {
  const maintenant = Date.now();
  // « Utilisé » marqué dans la même instruction que la vérification : deux touchers simultanés ne passent pas tous les deux
  const [lien] = await db
    .update(liensLecteurs)
    .set({ utiliseLe: new Date(maintenant) })
    .where(and(eq(liensLecteurs.empreinte, await empreinte(jeton)), isNull(liensLecteurs.utiliseLe), gt(liensLecteurs.expireLe, new Date(maintenant))))
    .returning({ lecteurId: liensLecteurs.lecteurId });
  if (!lien) return null;
  const [payant] = await db
    .select({ id: lecteurs.id, accesJusquau: lecteurs.accesJusquau })
    .from(lecteurs)
    .where(and(eq(lecteurs.id, lien.lecteurId), eq(lecteurs.statut, 'accepte'), eq(lecteurs.payant, true)));
  if (payant) {
    const finPayee = payant.accesJusquau?.getTime() ?? 0;
    if (finPayee <= maintenant) return null; // accès payé terminé : il faut repayer
    return { cookie: await cookieLecteur(payant.id, finPayee, env.BETTER_AUTH_SECRET), fin: finPayee };
  }
  const fin = maintenant + ACCES_JOURS * JOUR;
  const [lecteur] = await db
    .update(lecteurs)
    .set({ accesJusquau: new Date(fin) })
    .where(and(eq(lecteurs.id, lien.lecteurId), eq(lecteurs.statut, 'accepte'), eq(lecteurs.payant, false)))
    .returning({ id: lecteurs.id });
  if (!lecteur) return null; // retiré entre l'envoi du lien et son utilisation
  return { cookie: await cookieLecteur(lecteur.id, fin, env.BETTER_AUTH_SECRET), fin };
}

// ---------- Côté visiteur ----------
// Le lecteur reconnu par son cookie, s'il a encore accès (revérifié en base : un accès retiré cesse aussitôt)
export async function lecteurDuCookie(valeur: string | undefined) {
  const lu = await lireCookieLecteur(valeur, env.BETTER_AUTH_SECRET);
  if (!lu) return null;
  const [lecteur] = await db.select().from(lecteurs).where(eq(lecteurs.id, lu.lecteurId));
  return lecteur && accesValide(lecteur) ? lecteur : null;
}

// Une demande d'accès (prénom + adresse). La page répond toujours pareil ; ce qui se passe dépend de l'adresse.
export async function demanderAcces(prenom: string, email: string) {
  const [existant] = await db.select().from(lecteurs).where(eq(lecteurs.email, email));
  // Accès payé et terminé : pas de nouveau lien gratuit (il faut repayer) ; la page répond pareil
  const payantExpire = !!existant?.payant && !accesValide(existant);
  const suite = suiteDeLaDemande(existant?.statut ?? null, payantExpire);
  if (suite === 'nouvelle-demande') {
    const [cree] = await db.insert(lecteurs).values({ prenom, email, statut: 'en-attente', demandeLe: new Date() }).onConflictDoNothing().returning({ id: lecteurs.id });
    if (!cree) return; // même demande envoyée deux fois au même instant
    // Seul le propriétaire est prévenu (Q82) : le lecteur a déjà le message de la page, et ne recevra qu'un e-mail,
    // celui de son lien, une fois accepté
    await envoyerEmail({ destinataire: env.PROPRIETAIRE_EMAIL, ...emailNouvelleDemande({ prenom, email, lienAdmin: `${adresseDuSite()}/admin/lecteurs` }) });
  } else if (suite === 'envoyer-lien' && existant) {
    await envoyerLien(existant); // renouvellement simple (Q79) : déjà accepté, un nouveau lien part directement
  }
}

// Une visite (Q80) : une nouvelle ligne si la précédente date de plus d'une demi-heure ; dernière visite toujours à jour
export async function noterVisite(lecteur: Lecteur) {
  const maintenant = new Date();
  if (estNouvelleVisite(lecteur.derniereVisite)) {
    await db.batch([
      db.insert(visites).values({ lecteurId: lecteur.id, le: maintenant }),
      db.update(lecteurs).set({ derniereVisite: maintenant, nbVisites: sql`${lecteurs.nbVisites} + 1` }).where(eq(lecteurs.id, lecteur.id)),
    ]);
  } else {
    await db.update(lecteurs).set({ derniereVisite: maintenant }).where(eq(lecteurs.id, lecteur.id));
  }
}

// ---------- Côté propriétaire (page « Lecteurs ») ----------
// Pour la barre « Lecteurs » du tableau de bord
export async function nbDemandesEnAttente() {
  const [{ n }] = await db.select({ n: count() }).from(lecteurs).where(eq(lecteurs.statut, 'en-attente'));
  return n;
}

export async function listeDesLecteurs() {
  // Ménage : on ne garde pas les visites au-delà de la durée d'un accès
  await db.delete(visites).where(lt(visites.le, new Date(Date.now() - ACCES_JOURS * JOUR)));
  const [tous, recentes] = await Promise.all([
    db.select().from(lecteurs).orderBy(desc(lecteurs.demandeLe)),
    db
      .select({ prenom: lecteurs.prenom, le: visites.le })
      .from(visites)
      .innerJoin(lecteurs, eq(lecteurs.id, visites.lecteurId))
      .orderBy(desc(visites.le))
      .limit(50),
  ]);
  return { tous, visitesRecentes: recentes };
}

// Accepté par le propriétaire = accès gratuit (même pour un ancien lecteur payant)
export async function accepter(id: number) {
  const [lecteur] = await db.update(lecteurs).set({ statut: 'accepte', decideLe: new Date(), payant: false }).where(eq(lecteurs.id, id)).returning();
  if (lecteur) await envoyerLien(lecteur);
  return lecteur ?? null;
}

// Refuser ou retirer : accès fermé ET liens pas encore utilisés annulés (sinon, réaccepté dans les 7 jours,
// un ancien lien remarcherait). Retirer a un effet immédiat : le cookie est revérifié en base à chaque visite.
async function fermer(id: number, statut: 'refuse' | 'retire') {
  const [[lecteur]] = await db.batch([
    db.update(lecteurs).set({ statut, decideLe: new Date(), accesJusquau: null }).where(eq(lecteurs.id, id)).returning(),
    db.delete(liensLecteurs).where(and(eq(liensLecteurs.lecteurId, id), isNull(liensLecteurs.utiliseLe))),
  ]);
  return lecteur ?? null;
}
export const refuser = (id: number) => fermer(id, 'refuse');
export const retirer = (id: number) => fermer(id, 'retire');

export async function renvoyerLien(id: number) {
  const [lecteur] = await db.select().from(lecteurs).where(and(eq(lecteurs.id, id), eq(lecteurs.statut, 'accepte')));
  if (lecteur) await envoyerLien(lecteur);
  return lecteur ?? null;
}

// Inviter (Q80) : la personne est acceptée d'office et reçoit son lien, sans rien demander. Un invité ne paie pas.
export async function inviter(prenom: string, email: string) {
  const [lecteur] = await db
    .insert(lecteurs)
    .values({ prenom, email, statut: 'accepte', demandeLe: new Date(), decideLe: new Date(), payant: false })
    .onConflictDoUpdate({ target: lecteurs.email, set: { prenom, statut: 'accepte', decideLe: new Date(), payant: false } })
    .returning();
  await envoyerLien(lecteur);
  return lecteur;
}

// Effacer un lecteur (ses liens et ses visites partent avec lui)
export async function effacer(id: number) {
  const [lecteur] = await db.delete(lecteurs).where(eq(lecteurs.id, id)).returning();
  return lecteur ?? null;
}
