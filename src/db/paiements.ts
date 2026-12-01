// Accès payant au carnet (Stripe) : appels à l'API Stripe, enregistrement des paiements, ouverture de l'accès.
// Règles pures (montant, signature des webhooks, e-mails) : src/lib/paiement.ts.
//
// Un paiement est traité par DEUX chemins, le premier arrivé gagne : la page de retour de Stripe (/acces/merci, qui
// relit la session auprès de Stripe) et le webhook (/api/stripe/webhook, signé). L'enregistrement est idempotent :
// la session Stripe est unique en base, et l'accès n'est ouvert que dans la même transaction que cet enregistrement.
import { env } from 'cloudflare:workers';
import { desc, eq, sql } from 'drizzle-orm';
import { envoyerEmail } from '../lib/email';
import { accesValide } from '../lib/lecteurs';
import {
  corpsSessionCheckout, emailPaiementConfirme, emailPaiementProprietaire, finAccesPaye, lireSessionPayee, MARQUE_STRIPE, minimumEuros, paiementActif,
  retourEncoreValable, suiteDuPaiement, type PaiementStripe,
} from '../lib/paiement';
import { db } from '.';
import { nouveauLien } from './lecteurs';
import { lecteurs, paiements } from './schema';

const API_STRIPE = 'https://api.stripe.com/v1';

// Les secrets Stripe n'existent que là où le paiement est configuré, d'où ce type élargi (comme RESEND_API_KEY)
const reglages = () => env as typeof env & { PAIEMENT?: string; PAIEMENT_MINIMUM?: string; STRIPE_SECRET_KEY?: string; STRIPE_WEBHOOK_SECRET?: string };
export const paiementPropose = () => paiementActif(reglages());
export const montantMinimum = () => minimumEuros(reglages().PAIEMENT_MINIMUM);
export const secretWebhook = () => reglages().STRIPE_WEBHOOK_SECRET ?? '';

async function appelStripe(chemin: string, corps?: URLSearchParams) {
  const reponse = await fetch(`${API_STRIPE}${chemin}`, {
    method: corps ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${reglages().STRIPE_SECRET_KEY}`, ...(corps ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: corps,
  });
  // Journal : le code d'erreur Stripe seulement, jamais l'adresse ni le montant
  if (!reponse.ok) throw new Error(`stripe:${chemin.split('/')[1]}:${reponse.status}`);
  return reponse.json() as Promise<Record<string, unknown>>;
}

// ---------- Avant le paiement ----------
// Crée la session Checkout et renvoie l'adresse de la page de paiement Stripe.
// null : adresse refusée ou retirée par le propriétaire (pas de paiement possible).
export async function creerSessionPaiement({ prenom, email, centimes }: { prenom: string; email: string; centimes: number }) {
  const [existant] = await db.select({ statut: lecteurs.statut }).from(lecteurs).where(eq(lecteurs.email, email));
  if (existant && suiteDuPaiement(existant.statut) === 'a-rembourser') return null;
  const session = await appelStripe('/checkout/sessions', corpsSessionCheckout({ prenom, email, centimes, adresseSite: env.BETTER_AUTH_URL }));
  if (typeof session.url !== 'string' || !session.url.startsWith('https://checkout.stripe.com/')) throw new Error('stripe:session-sans-adresse');
  return session.url;
}

// ---------- Après le paiement ----------
// Relit une session auprès de Stripe (page de retour : l'identifiant vient de l'adresse, donc on ne le croit pas sur parole).
// « attente » : session du carnet pas encore payée (paiement différé) ; « inconnue » : introuvable, ou pas un paiement du carnet.
export async function relireSession(id: string): Promise<{ paiement: PaiementStripe } | 'attente' | 'inconnue'> {
  let session: Record<string, unknown>;
  try {
    session = await appelStripe(`/checkout/sessions/${encodeURIComponent(id)}`);
  } catch (erreur) {
    if (/:404$/.test((erreur as Error).message)) return 'inconnue';
    throw erreur;
  }
  const paiement = lireSessionPayee(session);
  if (paiement) return { paiement };
  return (session.metadata as Record<string, unknown> | null)?.carnet === MARQUE_STRIPE ? 'attente' : 'inconnue';
}

// Drizzle enveloppe l'erreur de D1 : le message d'origine est dans « cause »
const estDoublon = (erreur: unknown) => /UNIQUE constraint failed: paiements\.session_stripe/.test(`${erreur} ${(erreur as { cause?: unknown })?.cause ?? ''}`);

// Enregistre le paiement et ouvre (ou prolonge) l'accès, une seule fois par session Stripe.
// Renvoie « nouveau » si c'est ce passage qui l'a traité (les e-mails partent alors), « deja » sinon.
export async function enregistrerPaiement(p: PaiementStripe): Promise<'nouveau' | 'deja'> {
  const [deja] = await db.select({ id: paiements.id }).from(paiements).where(eq(paiements.sessionStripe, p.session));
  if (deja) return 'deja';

  const maintenant = Date.now();
  const [existant] = await db.select().from(lecteurs).where(eq(lecteurs.email, p.email));
  const suite = suiteDuPaiement(existant?.statut ?? null);
  const fin = finAccesPaye(existant?.accesJusquau ?? null, maintenant);
  // Un lecteur invité (gratuit) qui paie quand même, pour soutenir : il reste gratuit, son accès est seulement prolongé
  const payant = !(existant?.statut === 'accepte' && !existant.payant);
  const ligne = {
    sessionStripe: p.session,
    lecteurId: sql`(SELECT id FROM lecteurs WHERE email = ${p.email})`,
    prenom: p.prenom,
    email: p.email,
    centimes: p.centimes,
    statut: suite === 'ouvrir' ? ('paye' as const) : ('a-rembourser' as const),
    payeLe: new Date(maintenant),
  };
  try {
    if (suite === 'ouvrir') {
      // Une seule transaction : accès ouvert ET paiement noté. Si le paiement est déjà noté (l'autre chemin est passé entre-temps),
      // tout est annulé : l'accès n'est jamais prolongé deux fois pour un même paiement.
      await db.batch([
        db
          .insert(lecteurs)
          .values({ prenom: p.prenom, email: p.email, statut: 'accepte', demandeLe: new Date(maintenant), decideLe: new Date(maintenant), accesJusquau: new Date(fin), payant })
          .onConflictDoUpdate({ target: lecteurs.email, set: { statut: 'accepte', decideLe: new Date(maintenant), accesJusquau: new Date(fin), payant } }),
        db.insert(paiements).values(ligne),
      ]);
    } else {
      await db.insert(paiements).values(ligne);
    }
  } catch (erreur) {
    if (estDoublon(erreur)) return 'deja';
    throw erreur;
  }

  // E-mails : un échec n'annule pas le paiement (déjà noté), il est seulement journalisé
  const lienAdmin = `${env.BETTER_AUTH_URL}/admin/lecteurs`;
  const envois: Promise<unknown>[] = [
    envoyerEmail({ destinataire: env.PROPRIETAIRE_EMAIL, ...emailPaiementProprietaire({ ...p, aRembourser: suite !== 'ouvrir', lienAdmin }) }),
  ];
  if (suite === 'ouvrir') {
    const [lecteur] = await db.select({ id: lecteurs.id, prenom: lecteurs.prenom }).from(lecteurs).where(eq(lecteurs.email, p.email));
    if (lecteur) {
      envois.push(
        nouveauLien(lecteur.id).then((lien) =>
          envoyerEmail({ destinataire: p.email, ...emailPaiementConfirme({ prenom: lecteur.prenom, centimes: p.centimes, fin, lien }) }),
        ),
      );
    }
  }
  for (const resultat of await Promise.allSettled(envois)) {
    if (resultat.status === 'rejected') console.error('paiement:email-non-envoye', String(resultat.reason));
  }
  return 'nouveau';
}

// Page de retour : le lecteur à qui ouvrir le carnet sur cet appareil, si le paiement de cette session est récent
// et que son accès est bien ouvert. null sinon (paiement à rembourser, accès retiré depuis, adresse de retour trop ancienne).
export async function lecteurDuPaiement(session: string) {
  const [ligne] = await db
    .select({ payeLe: paiements.payeLe, statutPaiement: paiements.statut, lecteur: lecteurs })
    .from(paiements)
    .innerJoin(lecteurs, eq(lecteurs.id, paiements.lecteurId))
    .where(eq(paiements.sessionStripe, session));
  if (!ligne || ligne.statutPaiement !== 'paye' || !retourEncoreValable(ligne.payeLe) || !accesValide(ligne.lecteur)) return null;
  return ligne.lecteur;
}

// ---------- Côté propriétaire ----------
export async function derniersPaiements(nombre = 30) {
  return db.select().from(paiements).orderBy(desc(paiements.payeLe)).limit(nombre);
}
