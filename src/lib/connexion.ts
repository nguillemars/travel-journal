// Connexion du propriétaire : réglages et fonctions pures (testées dans connexion.test.ts).

// Les durées, définies UNE fois : elles servent à la configuration ET aux textes affichés.
export const DUREE_LIEN_MINUTES = 10; // lien et code valables 10 minutes (Q58)
export const DUREE_SESSION_JOURS = 30; // une fois connecté, 30 jours sur l'appareil

// Limite des e-mails de connexion (Q62) : 5 par quart d'heure et par appareil, 30 par jour en tout.
// Protège la boîte mail du propriétaire et le quota Resend (100 par jour) si quelqu'un demandait des codes en boucle.
// La règle est appliquée par la base, en une seule instruction : src/db/envois-connexion.ts.
export const LIMITE_ENVOIS = { parAppareil: 5, fenetreMinutes: 15, parJour: 30 };

// Empreinte de l'appareil qui demande un code (Q62) : la limite de 5 envois s'applique par appareil (ou connexion
// internet), pour qu'un inconnu qui connaît l'adresse du propriétaire ne puisse pas bloquer SES codes à lui.
// On ne garde jamais l'adresse IP elle-même : seulement une empreinte SHA-256 « salée » avec un secret,
// impossible à retourner en adresse IP, et effacée au bout d'un jour.
export async function empreinteAppareil(adresseIp: string | null, sel: string) {
  const octets = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${sel}|${adresseIp ?? 'inconnue'}`));
  return [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, '0')).join('');
}

// Ce que Better Auth fournit pour un e-mail de connexion : le lien à toucher et le code à taper.
export type LienEtCode = { lien: string; code: string };

// Seule l'adresse du propriétaire peut se connecter. On compare sans tenir compte des majuscules
// ni des espaces autour. Si le secret est absent (mauvaise configuration), personne n'entre.
export function estProprietaire(saisie: string, proprietaire: string | undefined) {
  const normaliser = (e: string | undefined) => (e ?? '').trim().toLowerCase();
  return normaliser(proprietaire) !== '' && normaliser(saisie) === normaliser(proprietaire);
}

// Échappe les caractères spéciaux du HTML : un texte ne peut pas devenir du code dans l'e-mail.
// Protège un texte avant de le glisser dans le HTML d'un e-mail (aussi pour les e-mails des lecteurs)
export const echapper = (t: string) =>
  t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

// Le contenu de l'e-mail de connexion : un lien à toucher ET un code à 6 chiffres à taper (Q58).
export function emailConnexion({ code, lien }: LienEtCode) {
  const codeLisible = `${code.slice(0, 3)} ${code.slice(3)}`; // « 482 913 » se lit mieux que « 482913 »
  const texte = [
    'Bonjour,',
    '',
    `Ton code de connexion : ${codeLisible}`,
    '',
    'Ou touche ce lien pour te connecter directement :',
    lien,
    '',
    `Valable ${DUREE_LIEN_MINUTES} minutes, une seule fois.`,
    "Si tu n'as rien demandé, ignore simplement cet e-mail.",
  ].join('\n');
  // Couleurs écrites en dur : les messageries ignorent les variables CSS du site (ici --encre et --doux)
  const html = `<div style="font-family:system-ui,sans-serif;color:#0f172a;max-width:420px">
  <p>Bonjour,</p>
  <p>Ton code de connexion :</p>
  <p style="font-size:32px;font-weight:700;letter-spacing:4px;margin:8px 0">${echapper(codeLisible)}</p>
  <p>Ou touche ce bouton pour te connecter directement :</p>
  <p><a href="${echapper(lien)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#0f172a;color:#fff;text-decoration:none;font-weight:600">Se connecter</a></p>
  <p style="color:#64748b;font-size:13px">Valable ${DUREE_LIEN_MINUTES} minutes, une seule fois. Si tu n'as rien demandé, ignore simplement cet e-mail.</p>
</div>`;
  return { sujet: 'Ta connexion au carnet', texte, html };
}
