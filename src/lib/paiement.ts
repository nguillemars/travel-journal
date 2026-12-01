// Accès payant au carnet (Stripe) : règles pures, testées dans paiement.test.ts.
//
// Le lecteur choisit son montant (prix libre, avec un minimum), paie sur la page Stripe Checkout, et son accès s'ouvre
// aussitôt pour ACCES_JOURS (pas de validation par le propriétaire). Les lecteurs invités ou acceptés par le propriétaire
// restent gratuits ; un lecteur qui a payé repaie à la fin de son accès.
// Stripe est appelé directement en HTTP (aucune bibliothèque) : voir src/db/paiements.ts.

import { TITRE_CARNET } from './carnet.ts';
import { echapper } from './connexion.ts';
import { ACCES_JOURS, lireDemandeAcces, type StatutLecteur } from './lecteurs.ts';

const JOUR = 24 * 60 * 60 * 1000;
export const DEVISE = 'eur';
export const MINIMUM_PAR_DEFAUT = 5; // euros, si PAIEMENT_MINIMUM est absent ou illisible
export const MAXIMUM_EUROS = 1000; // garde-fou contre une faute de frappe (« 5000 » au lieu de « 50 »)
export const MARQUE_STRIPE = 'acces-lecteur'; // metadata.carnet : ne traiter que nos paiements, même si le compte Stripe sert ailleurs
export const TOLERANCE_SIGNATURE_S = 300; // un webhook signé il y a plus de 5 minutes est refusé (rejeu)
export const RETOUR_HEURES = 24; // la page de retour de Stripe n'ouvre le carnet que dans les 24 h qui suivent le paiement

// ---------- Réglages ----------
// Le paiement n'est proposé que si le réglage PAIEMENT vaut « oui », que le carnet est privé, et que les deux secrets
// Stripe existent : un réglage à moitié fait laisse le carnet comme avant (demande gratuite seulement).
export function paiementActif(reglages: { PAIEMENT?: string; CARNET_PRIVE?: string; STRIPE_SECRET_KEY?: string; STRIPE_WEBHOOK_SECRET?: string }) {
  return reglages.PAIEMENT === 'oui' && reglages.CARNET_PRIVE === 'oui' && !!reglages.STRIPE_SECRET_KEY && !!reglages.STRIPE_WEBHOOK_SECRET;
}

// Montant minimum en euros (réglage PAIEMENT_MINIMUM), jamais sous 1 € (Stripe refuse les tout petits montants)
export function minimumEuros(reglage: string | undefined) {
  const n = Number(reglage);
  return Number.isInteger(n) && n >= 1 && n <= MAXIMUM_EUROS ? n : MINIMUM_PAR_DEFAUT;
}

// ---------- Le montant choisi ----------
// « 10 », « 10,5 », « 10,50 », « 10.50 » ou « 10 € » → centimes. Au plus deux décimales.
export function lireMontant(texte: string, minimum: number): { ok: true; centimes: number } | { ok: false; erreur: string } {
  const propre = texte.replace(/\s|€/g, '').replace(',', '.');
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(propre)) return { ok: false, erreur: 'Indique un montant en euros, par exemple 10 ou 7,50.' };
  const centimes = Math.round(Number(propre) * 100);
  if (centimes < minimum * 100) return { ok: false, erreur: `Le montant minimum est de ${minimum} €.` };
  if (centimes > MAXIMUM_EUROS * 100) return { ok: false, erreur: `Le montant maximum est de ${MAXIMUM_EUROS} €.` };
  return { ok: true, centimes };
}

type ErreursPaiement = { prenom?: string; email?: string; montant?: string };
export type ResultatPaiement =
  | { ok: true; prenom: string; email: string; centimes: number }
  | { ok: false; erreurs: ErreursPaiement; valeurs: { prenom: string; email: string; montant: string } };

export function lireDemandePaiement(formulaire: FormData, minimum: number): ResultatPaiement {
  const demande = lireDemandeAcces(formulaire);
  const montantSaisi = String(formulaire.get('montant') ?? '').trim();
  const montant = lireMontant(montantSaisi, minimum);
  if (demande.ok && montant.ok) return { ok: true, prenom: demande.prenom, email: demande.email, centimes: montant.centimes };
  const erreurs: ErreursPaiement = demande.ok ? {} : { ...demande.erreurs };
  if (!montant.ok) erreurs.montant = montant.erreur;
  const valeurs = demande.ok ? { prenom: demande.prenom, email: demande.email } : demande.valeurs;
  return { ok: false, erreurs, valeurs: { ...valeurs, montant: montantSaisi } };
}

// 1050 → « 10,50 € » ; 1000 → « 10 € »
export function montantLisible(centimes: number) {
  const euros = centimes / 100;
  return `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: Number.isInteger(euros) ? 0 : 2, maximumFractionDigits: 2 }).format(euros)} €`;
}

// ---------- La session Stripe Checkout ----------
// Corps de la requête « créer une session » (format formulaire, celui de l'API Stripe)
export function corpsSessionCheckout({ prenom, email, centimes, adresseSite }: { prenom: string; email: string; centimes: number; adresseSite: string }) {
  return new URLSearchParams({
    mode: 'payment',
    locale: 'fr',
    customer_email: email,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': DEVISE,
    'line_items[0][price_data][unit_amount]': String(centimes),
    'line_items[0][price_data][product_data][name]': `Accès au carnet « ${TITRE_CARNET} » (${ACCES_JOURS} jours)`,
    'metadata[carnet]': MARQUE_STRIPE,
    'metadata[prenom]': prenom,
    'metadata[email]': email,
    // {CHECKOUT_SESSION_ID} est remplacé par Stripe au moment du retour
    success_url: `${adresseSite}/acces/merci?session={CHECKOUT_SESSION_ID}`,
    cancel_url: `${adresseSite}/acces`,
  });
}

export const sessionPlausible = (id: string) => /^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id);

// Ce qu'on garde d'une session Stripe (renvoyée par l'API ou dans un webhook), une fois vérifiée.
// Refusée (null) si elle n'est pas à nous, pas payée, ou mal formée.
export type PaiementStripe = { session: string; prenom: string; email: string; centimes: number };
export function lireSessionPayee(objet: unknown): PaiementStripe | null {
  if (!objet || typeof objet !== 'object') return null;
  const s = objet as { id?: unknown; object?: unknown; mode?: unknown; payment_status?: unknown; currency?: unknown; amount_total?: unknown; metadata?: Record<string, unknown> | null };
  const meta = s.metadata ?? {};
  if (s.object !== 'checkout.session' || s.mode !== 'payment' || s.payment_status !== 'paid' || s.currency !== DEVISE) return null;
  if (meta.carnet !== MARQUE_STRIPE || typeof s.id !== 'string' || !sessionPlausible(s.id)) return null;
  if (typeof s.amount_total !== 'number' || !Number.isInteger(s.amount_total) || s.amount_total <= 0) return null;
  const relu = new FormData();
  relu.set('prenom', String(meta.prenom ?? ''));
  relu.set('email', String(meta.email ?? ''));
  const demande = lireDemandeAcces(relu);
  if (!demande.ok) return null;
  return { session: s.id, prenom: demande.prenom, email: demande.email, centimes: s.amount_total };
}

// ---------- Signature des webhooks ----------
// En-tête « Stripe-Signature: t=1700000000,v1=abc…,v1=def… » ; signature = HMAC-SHA256(secret, « t.corps »).
// Le corps doit être celui reçu, octet pour octet (pas de JSON relu puis réécrit).
export async function verifierSignatureStripe(corps: string, entete: string | null, secret: string, maintenant = Date.now()) {
  if (!entete || !secret) return false;
  const morceaux = entete.split(',').map((m) => m.trim().split('='));
  const t = morceaux.find(([cle]) => cle === 't')?.[1] ?? '';
  const signatures = morceaux.filter(([cle, valeur]) => cle === 'v1' && /^[0-9a-f]{64}$/.test(valeur ?? '')).map(([, valeur]) => valeur);
  if (!/^\d{1,12}$/.test(t) || signatures.length === 0) return false;
  if (Math.abs(maintenant / 1000 - Number(t)) > TOLERANCE_SIGNATURE_S) return false;
  const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const octets = new Uint8Array(await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(`${t}.${corps}`)));
  const attendue = [...octets].map((o) => o.toString(16).padStart(2, '0')).join('');
  // Comparaison en temps constant
  return signatures.some((signature) => {
    let difference = 0;
    for (let i = 0; i < attendue.length; i++) difference |= attendue.charCodeAt(i) ^ signature.charCodeAt(i);
    return difference === 0;
  });
}

// ---------- Que faire d'un paiement reçu ? ----------
// - adresse inconnue, demande en attente, déjà lecteur → accès ouvert (ou prolongé) ;
// - refusé ou retiré par le propriétaire → pas d'accès : le paiement est marqué « à rembourser » et le propriétaire prévenu.
//   (La page /acces refuse déjà le paiement pour ces adresses ; ce cas ne se produit que si le propriétaire a fermé
//   l'accès pendant que la personne payait.)
export function suiteDuPaiement(statut: StatutLecteur | null) {
  return statut === 'refuse' || statut === 'retire' ? 'a-rembourser' : 'ouvrir';
}

// Fin de l'accès payé : ACCES_JOURS à partir d'aujourd'hui, ou à partir de la fin de l'accès en cours s'il dure encore
// (repayer avant la fin ne fait rien perdre)
export function finAccesPaye(accesJusquau: Date | null, maintenant = Date.now()) {
  const depart = accesJusquau && accesJusquau.getTime() > maintenant ? accesJusquau.getTime() : maintenant;
  return depart + ACCES_JOURS * JOUR;
}

// La page de retour de Stripe ne pose le cookie que peu après le paiement : une vieille adresse de retour retrouvée
// dans un historique n'ouvre plus le carnet
export const retourEncoreValable = (payeLe: Date, maintenant = Date.now()) => maintenant - payeLe.getTime() < RETOUR_HEURES * 60 * 60 * 1000;

// ---------- Les e-mails ----------
const cadre = (contenu: string) => `<div style="font-family:system-ui,sans-serif;color:#0f172a;max-width:440px;line-height:1.5">${contenu}</div>`;
const bouton = (lien: string, libelle: string) =>
  `<p><a href="${echapper(lien)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#0f172a;color:#fff;text-decoration:none;font-weight:600">${echapper(libelle)}</a></p>`;
const discret = (texte: string) => `<p style="color:#64748b;font-size:13px">${echapper(texte)}</p>`;
const jour = (fin: number) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(fin);

// Au lecteur qui a payé : merci, et un lien pour ouvrir le carnet sur un autre appareil
export function emailPaiementConfirme({ prenom, centimes, fin, lien }: { prenom: string; centimes: number; fin: number; lien: string }) {
  const texte = [
    `Bonjour ${prenom},`, '', `Merci pour ton paiement de ${montantLisible(centimes)} : le carnet « ${TITRE_CARNET} » t'est ouvert jusqu'au ${jour(fin)}.`, '',
    'Pour l’ouvrir sur un autre téléphone ou ordinateur, touche ce lien depuis cet appareil :', lien, '',
    'Le lien est valable 7 jours, une seule fois. Ensuite, redemande simplement un lien sur le site avec la même adresse.',
  ].join('\n');
  const html = cadre(
    `<p>Bonjour ${echapper(prenom)},</p><p>Merci pour ton paiement de <b>${echapper(montantLisible(centimes))}</b>&nbsp;: le carnet « ${echapper(TITRE_CARNET)} » t’est ouvert jusqu’au ${echapper(jour(fin))}.</p>` +
      `<p>Pour l’ouvrir sur un autre téléphone ou ordinateur, touche ce bouton depuis cet appareil&nbsp;:</p>${bouton(lien, 'Ouvrir le carnet')}` +
      discret('Le lien est valable 7 jours, une seule fois. Ensuite, redemande simplement un lien sur le site avec la même adresse.'),
  );
  return { sujet: 'Merci ! Ton accès au carnet de voyage', texte, html };
}

// Au propriétaire : un lecteur a payé (accès ouvert), ou un paiement est à rembourser
export function emailPaiementProprietaire({ prenom, email, centimes, aRembourser, lienAdmin }: { prenom: string; email: string; centimes: number; aRembourser: boolean; lienAdmin: string }) {
  const montant = montantLisible(centimes);
  const phrase = aRembourser
    ? `${prenom} (${email}) a payé ${montant}, mais tu avais refusé ou retiré son accès : le carnet ne lui est pas ouvert. Rembourse-le depuis le tableau de bord Stripe, ou réaccepte-le.`
    : `${prenom} (${email}) a payé ${montant} : son accès au carnet est ouvert.`;
  const texte = [phrase, '', lienAdmin].join('\n');
  const html = cadre(`<p>${echapper(phrase)}</p>${bouton(lienAdmin, 'Voir les lecteurs')}`);
  return { sujet: aRembourser ? `Paiement à rembourser : ${prenom}` : `${prenom} a payé ${montant}`, texte, html };
}
