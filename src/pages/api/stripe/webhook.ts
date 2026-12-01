// Webhook Stripe : Stripe y annonce chaque paiement terminé. Adresse publique, mais rien n'est fait sans une signature
// valide (secret STRIPE_WEBHOOK_SECRET) : un faux appel est refusé (400) avant toute lecture en base.
// Événements traités : checkout.session.completed (carte : déjà payé) et checkout.session.async_payment_succeeded
// (moyens de paiement différés). Le reste est ignoré (200, pour que Stripe ne réessaie pas).
// Réponses : 200 traité ou ignoré, 400 signature absente ou fausse, 413 trop gros, 500 erreur (Stripe réessaiera).
import type { APIRoute } from 'astro';
import { enregistrerPaiement, secretWebhook } from '../../../db/paiements';
import { lireSessionPayee, verifierSignatureStripe } from '../../../lib/paiement';

const TAILLE_MAX = 256 * 1024; // un événement Checkout pèse quelques Ko
const TRAITES = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);

export const POST: APIRoute = async ({ request }) => {
  if (Number(request.headers.get('content-length') ?? 0) > TAILLE_MAX) return new Response('Trop gros', { status: 413 });
  const corps = await request.text(); // le texte exact reçu : la signature porte sur lui, octet pour octet
  if (corps.length > TAILLE_MAX) return new Response('Trop gros', { status: 413 });

  if (!(await verifierSignatureStripe(corps, request.headers.get('stripe-signature'), secretWebhook()))) {
    return new Response('Signature invalide', { status: 400 });
  }

  let evenement: { type?: unknown; data?: { object?: unknown } };
  try {
    evenement = JSON.parse(corps);
  } catch {
    return new Response('Corps illisible', { status: 400 });
  }
  if (typeof evenement.type !== 'string' || !TRAITES.has(evenement.type)) return new Response('Ignoré', { status: 200 });

  // Pas payée (paiement différé pas encore arrivé), ou pas un paiement du carnet : rien à faire
  const paiement = lireSessionPayee(evenement.data?.object);
  if (!paiement) return new Response('Ignoré', { status: 200 });

  try {
    await enregistrerPaiement(paiement);
  } catch (erreur) {
    console.error('paiement:webhook-echec', String(erreur));
    return new Response('Erreur', { status: 500 }); // Stripe réessaiera ; l'enregistrement est idempotent
  }
  return new Response('OK', { status: 200 });
};
