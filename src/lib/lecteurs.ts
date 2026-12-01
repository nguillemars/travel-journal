// Accès des lecteurs (Q77 à Q81) : règles pures, testées dans lecteurs.test.ts.
//
// Le carnet devient privé : un lecteur (famille, amis) donne son prénom et son adresse e-mail ; le propriétaire
// accepte ; le lecteur reçoit un lien d'accès (valable LIEN_JOURS, une seule fois) qui ouvre le carnet pendant
// ACCES_JOURS, sans mot de passe. L'accès est gardé dans un cookie SIGNÉ (impossible à fabriquer sans le secret),
// et revérifié en base à chaque visite : retirer un accès a un effet immédiat.

import { TITRE_CARNET } from './carnet.ts';
import { echapper } from './connexion.ts';

export const ACCES_JOURS = 120; // durée de l'accès, une fois le lien utilisé (Q77)
export const LIEN_JOURS = 7; // durée de validité d'un lien d'accès reçu par e-mail
export const VISITE_MINUTES = 30; // une même personne qui revient dans ce délai compte pour une seule visite (Q80)
export const PRENOM_MAX = 40; // aussi la longueur maximale des champs « Prénom » (maxlength)
const EMAIL_MAX = 254;

export const STATUTS_LECTEUR = ['en-attente', 'accepte', 'refuse', 'retire'] as const;
export type StatutLecteur = (typeof STATUTS_LECTEUR)[number];

// ---------- La demande d'accès (prénom + adresse e-mail) ----------
export type ResultatDemande =
  | { ok: true; prenom: string; email: string }
  | { ok: false; erreurs: { prenom?: string; email?: string }; valeurs: { prenom: string; email: string } };

export function lireDemandeAcces(formulaire: FormData): ResultatDemande {
  const prenom = String(formulaire.get('prenom') ?? '').trim().replace(/\s+/g, ' ');
  const email = String(formulaire.get('email') ?? '').trim().toLowerCase();
  const erreurs: { prenom?: string; email?: string } = {};
  if (!prenom) erreurs.prenom = 'Indique ton prénom.';
  else if (prenom.length > PRENOM_MAX) erreurs.prenom = `Ton prénom est trop long (${PRENOM_MAX} caractères au plus).`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > EMAIL_MAX) erreurs.email = 'Indique une adresse e-mail valide.';
  if (erreurs.prenom || erreurs.email) return { ok: false, erreurs, valeurs: { prenom, email } };
  return { ok: true, prenom, email };
}

// Que faire d'une demande, selon ce qu'on sait déjà de cette adresse ?
// - inconnue        → nouvelle demande (le propriétaire est prévenu) ;
// - déjà acceptée   → renouvellement simple (Q79) : un nouveau lien part directement ;
// - déjà en attente → rien de plus (le propriétaire a déjà été prévenu) ;
// - refusée, retirée → rien (la page répond pareil, sans dire pourquoi).
// - accès PAYÉ et terminé → rien : le lecteur repaie (src/lib/paiement.ts) ; un lecteur invité ou accepté reste gratuit.
export function suiteDeLaDemande(statut: StatutLecteur | null, payantExpire = false) {
  if (statut === null) return 'nouvelle-demande';
  if (statut === 'accepte') return payantExpire ? 'rien' : 'envoyer-lien';
  if (statut === 'en-attente') return 'deja-en-attente';
  return 'rien';
}

// L'accès est-il ouvert en ce moment ? (accepté, lien utilisé, et avant la fin des 120 jours)
export function accesValide(lecteur: { statut: StatutLecteur; accesJusquau: Date | null }, maintenant = Date.now()) {
  return lecteur.statut === 'accepte' && lecteur.accesJusquau !== null && maintenant < lecteur.accesJusquau.getTime();
}

export function estNouvelleVisite(derniereVisite: Date | null, maintenant = Date.now()) {
  return derniereVisite === null || maintenant - derniereVisite.getTime() >= VISITE_MINUTES * 60 * 1000;
}

// ---------- Jetons et cookie ----------
const base64url = (octets: Uint8Array) => btoa(String.fromCharCode(...octets)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Un jeton de lien : 32 octets aléatoires (impossible à deviner). Seule son EMPREINTE est gardée en base.
export function nouveauJeton() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function empreinte(jeton: string) {
  const octets = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jeton)));
  return [...octets].map((o) => o.toString(16).padStart(2, '0')).join('');
}

async function signer(valeur: string, secret: string) {
  const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(`lecteurs|${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(valeur))));
}

// Le cookie d'accès : « numéro du lecteur . fin de validité . signature ». Sans le secret, impossible d'en fabriquer un.
export async function cookieLecteur(lecteurId: number, expire: number, secret: string) {
  const valeur = `${lecteurId}.${expire}`;
  return `${valeur}.${await signer(valeur, secret)}`;
}

export async function lireCookieLecteur(cookie: string | undefined, secret: string, maintenant = Date.now()) {
  const morceaux = cookie?.split('.') ?? [];
  if (morceaux.length !== 3) return null;
  const [id, expire, signature] = morceaux;
  if (!/^[1-9][0-9]*$/.test(id) || !/^[0-9]+$/.test(expire)) return null;
  const attendue = await signer(`${id}.${expire}`, secret);
  // Comparaison en temps constant : on ne laisse pas deviner la signature caractère par caractère
  if (attendue.length !== signature.length) return null;
  let difference = 0;
  for (let i = 0; i < attendue.length; i++) difference |= attendue.charCodeAt(i) ^ signature.charCodeAt(i);
  if (difference !== 0 || maintenant >= Number(expire)) return null;
  return { lecteurId: Number(id), expire: Number(expire) };
}

// ---------- Les e-mails (expéditeur : réglage EXPEDITEUR_EMAIL) ----------
// Couleurs écrites en dur : les messageries ignorent les variables CSS du site.
const CARNET = `« ${TITRE_CARNET} »`;

const cadre = (contenu: string) => `<div style="font-family:system-ui,sans-serif;color:#0f172a;max-width:440px;line-height:1.5">${contenu}</div>`;
const bouton = (lien: string, libelle: string) =>
  `<p><a href="${echapper(lien)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#0f172a;color:#fff;text-decoration:none;font-weight:600">${echapper(libelle)}</a></p>`;
const discret = (texte: string) => `<p style="color:#64748b;font-size:13px">${echapper(texte)}</p>`;

// Au propriétaire : quelqu'un demande l'accès
export function emailNouvelleDemande({ prenom, email, lienAdmin }: { prenom: string; email: string; lienAdmin: string }) {
  const texte = [`${prenom} (${email}) demande l’accès au carnet.`, '', 'Pour accepter ou refuser :', lienAdmin].join('\n');
  const html = cadre(`<p><b>${echapper(prenom)}</b> (${echapper(email)}) demande l’accès au carnet.</p>${bouton(lienAdmin, 'Voir la demande')}`);
  return { sujet: `${prenom} demande l’accès au carnet`, texte, html };
}

// Au lecteur accepté (ou invité, ou qui renouvelle) : son lien d'accès
export function emailLienAcces({ prenom, lien }: { prenom: string; lien: string }) {
  const texte = [
    `Bonjour ${prenom},`, '', `Voici ton accès au carnet ${CARNET} :`, lien, '',
    `Touche ce lien depuis le téléphone ou l’ordinateur où tu veux lire le carnet : il l’ouvre pendant ${ACCES_JOURS} jours.`,
    `Le lien est valable ${LIEN_JOURS} jours, une seule fois. Ensuite, redemande simplement l’accès sur le site.`,
  ].join('\n');
  const html = cadre(
    `<p>Bonjour ${echapper(prenom)},</p><p>Voici ton accès au carnet ${CARNET}.</p>${bouton(lien, 'Ouvrir le carnet')}` +
      discret(`Touche ce bouton depuis le téléphone ou l’ordinateur où tu veux lire le carnet : il l’ouvre pendant ${ACCES_JOURS} jours. Le lien est valable ${LIEN_JOURS} jours, une seule fois ; ensuite, redemande simplement l’accès sur le site.`),
  );
  return { sujet: 'Ton accès au carnet de voyage', texte, html };
}
