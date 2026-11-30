// Envoi d'un e-mail, avec deux branchements :
//   - en production : Resend (clé RESEND_API_KEY, ajoutée au jalon M4) ;
//   - en local : Mailpit, une fausse boîte aux lettres sur le Mac (http://localhost:8025), aucun vrai envoi.
// Les deux se parlent en HTTP : pas besoin de SMTP dans le Worker.
import { env } from 'cloudflare:workers';

// Adresse d'expédition : réglage EXPEDITEUR_EMAIL (wrangler.jsonc), sur un domaine vérifié chez Resend
const EXPEDITEUR = { nom: 'Carnet de voyage', adresse: env.EXPEDITEUR_EMAIL };

type Message = { destinataire: string; sujet: string; texte: string; html: string };

export async function envoyerEmail({ destinataire, sujet, texte, html }: Message) {
  // La clé Resend n'existe qu'en production (secret ajouté au jalon M4), d'où ce type élargi
  const cleResend = (env as { RESEND_API_KEY?: string }).RESEND_API_KEY;

  // En production, pas de repli silencieux vers Mailpit : sans clé, on échoue clairement
  if (import.meta.env.PROD && !cleResend) throw new Error('RESEND_API_KEY manquante : impossible d’envoyer des e-mails en production');

  const reponse = cleResend
    ? await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cleResend}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: `${EXPEDITEUR.nom} <${EXPEDITEUR.adresse}>`, to: [destinataire], subject: sujet, text: texte, html }),
      })
    : await fetch(`${env.MAILPIT_URL}/api/v1/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ From: { Email: EXPEDITEUR.adresse, Name: EXPEDITEUR.nom }, To: [{ Email: destinataire }], Subject: sujet, Text: texte, HTML: html }),
      });

  if (!reponse.ok) throw new Error(`Envoi de l'e-mail impossible (${reponse.status})`);
}
