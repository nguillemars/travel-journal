// Lectures et écritures du module Budget dans la base. Les règles de calcul (rattachement, totaux, vérification d'une
// saisie, taux) sont dans src/lib/budget/, testées à part. Journaux : JAMAIS de montant ni de libellé, un code d'erreur seulement.
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { db } from '.';
import { type Choix, valeursDe } from '../lib/budget/categories';
import { fileAClasser } from '../lib/budget/classement';
import { convertirEnCentimes } from '../lib/budget/montants';
import { rattacher, type Voyage, voyageDuParcours } from '../lib/budget/rattachement';
import { paysARanger, type Saisie } from '../lib/budget/saisie';
import { chercherTaux } from '../lib/budget/taux';
import { dateDuJour } from '../lib/parcours';
import { chargerParcours } from './requetes';
import { budgetLignes } from './schema-budget';

export const maintenant = () => new Date().toISOString().replace('T', ' ').slice(0, 19); // même forme que CURRENT_TIMESTAMP

// La ligne de frais Revolut suit son achat (B21) : même pays et même date choisis à la main, et Exclue s'il l'est.
// À rejouer après tout ce qui peut changer un achat (rattacher, reclasser, règle, import). Texte SQL fixe, sans valeur.
// Une ligne de frais : Revolut, reliée à son achat, montant sorti (même définition qu'estLigneDeFrais, src/lib/budget/classement.ts).
export const synchroniserFrais = () =>
  db.$client.prepare(`
    UPDATE budget_lignes SET statut = CASE WHEN p.statut = 'exclu' THEN 'exclu' ELSE 'depense' END,
      pays_manuel = p.pays_manuel, date_manuelle = p.date_manuelle
    FROM budget_lignes AS p
    WHERE budget_lignes.origine_id = p.id AND budget_lignes.source = 'revolut' AND budget_lignes.classe_par = 'import'
      AND budget_lignes.montant_eur > 0`);

// Le voyage vu par le budget (pays, séjours) et la date du jour à l'heure de l'étape en cours
export async function contexteBudget() {
  const parcours = await chargerParcours();
  return {
    parcours,
    voyage: voyageDuParcours(parcours.etapes),
    aujourdhui: dateDuJour(parcours.derniere?.fuseau ?? 'Europe/Paris'),
  };
}

export const chargerLignes = () => db.select().from(budgetLignes);

// Le nombre de lignes À classer (pastille de l'onglet) : recalculé à chaque affichage (B56)
export async function compterAClasser() {
  const [{ voyage }, lignes] = await Promise.all([contexteBudget(), chargerLignes()]);
  return fileAClasser(lignes, voyage).length;
}

export async function chargerLigne(id: number) {
  const [ligne] = await db.select().from(budgetLignes).where(eq(budgetLignes.id, id));
  return ligne ?? null;
}

// Montant en euros d'une saisie : tel quel en EUR ; sinon avec le taux du jour du paiement ; null si le taux est injoignable
export async function convertir(montantOrigine: number, devise: string, date: string) {
  if (devise === 'EUR') return { montantEur: montantOrigine, taux: null, tauxSource: null };
  const trouve = await chercherTaux(devise, date);
  if (!trouve) return { montantEur: null, taux: null, tauxSource: null };
  return { montantEur: convertirEnCentimes(montantOrigine, trouve.taux), taux: trouve.taux, tauxSource: trouve.source };
}

// Enregistre une saisie. La même clé d'envoi reçue deux fois (réponse perdue, double toucher, envoi hors ligne rejoué
// en MB3) ne crée JAMAIS deux lignes : on renvoie la ligne déjà enregistrée.
export async function enregistrerSaisie(saisie: Saisie, voyage: Voyage) {
  const dejaLa = async () => {
    const [ligne] = await db.select().from(budgetLignes).where(eq(budgetLignes.cleEnvoi, saisie.cleEnvoi));
    return ligne ? { id: ligne.id, tauxEnAttente: ligne.montantEur === null, deja: true } : null;
  };
  const existante = await dejaLa();
  if (existante) return existante;

  // Le pays n'est rangé que s'il diffère de celui que le calcul déduit (spec §5 : le pays est recalculé à chaque affichage)
  const deduit = rattacher({ paysManuel: null, categorie: saisie.categorie, dateManuelle: null, dateAchat: saisie.dateAchat, devise: saisie.devise }, voyage);
  const conversion = await convertir(saisie.montantOrigine, saisie.devise, saisie.dateAchat);

  const [creee] = await db
    .insert(budgetLignes)
    .values({
      source: 'saisie',
      dateAchat: saisie.dateAchat,
      montantOrigine: saisie.montantOrigine,
      devise: saisie.devise,
      ...conversion,
      note: saisie.note,
      statut: 'depense', // une saisie reste une dépense, quelle que soit sa date (spec §9 point 2)
      categorie: saisie.categorie,
      classePar: 'main',
      paysManuel: paysARanger(saisie.pays, deduit),
      cleEnvoi: saisie.cleEnvoi,
    })
    .onConflictDoNothing({ target: budgetLignes.cleEnvoi }) // deux envois de la même clé au même instant
    .returning({ id: budgetLignes.id, montantEur: budgetLignes.montantEur });
  if (!creee) return (await dejaLa())!;
  if (creee.montantEur === null) console.warn('budget:taux-en-attente');
  return { id: creee.id, tauxEnAttente: creee.montantEur === null, deja: false };
}

// « Annuler » juste après l'enregistrement : supprime la saisie de cette clé (jamais une ligne importée)
export async function annulerSaisie(cleEnvoi: string) {
  const supprimees = await db.delete(budgetLignes).where(and(eq(budgetLignes.cleEnvoi, cleEnvoi), eq(budgetLignes.source, 'saisie'))).returning({ id: budgetLignes.id });
  return supprimees.length > 0;
}

// Supprimer depuis la carte d'une ligne : seulement une saisie. Une ligne importée se passe en Exclu (spec §6) :
// supprimée, elle reviendrait au prochain réimport.
export async function supprimerSaisie(id: number) {
  const supprimees = await db.delete(budgetLignes).where(and(eq(budgetLignes.id, id), eq(budgetLignes.source, 'saisie'))).returning({ id: budgetLignes.id });
  return supprimees.length > 0;
}

// Reclasser à la main : une catégorie (la ligne devient une dépense), ou Transfert / Exclu (ligne importée seulement)
export async function reclasser(id: number, choix: Choix) {
  const ligne = await chargerLigne(id);
  if (!ligne) return false;
  const valeurs = valeursDe(choix);
  if (valeurs.statut !== 'depense' && ligne.source === 'saisie') return false;
  await db.update(budgetLignes).set({ ...valeurs, classePar: 'main', modifieLe: maintenant() }).where(eq(budgetLignes.id, id));
  await synchroniserFrais().run();
  return true;
}

// Rattacher à la main : un pays (ou le budget du voyage) et/ou une autre date ; vide = revenir au calcul
export async function rattacherLigne(id: number, paysManuel: string | null, dateManuelle: string | null) {
  const modifiees = await db.update(budgetLignes).set({ paysManuel, dateManuelle, modifieLe: maintenant() }).where(eq(budgetLignes.id, id)).returning({ id: budgetLignes.id });
  if (modifiees.length > 0) await synchroniserFrais().run();
  return modifiees.length > 0;
}

// Le montant en euros d'une saisie, remplacé par celui réellement débité (spec §6)
export async function remplacerMontantEur(id: number, centimes: number) {
  const modifiees = await db
    .update(budgetLignes)
    .set({ montantEur: centimes, tauxSource: 'debite', modifieLe: maintenant() })
    .where(and(eq(budgetLignes.id, id), eq(budgetLignes.source, 'saisie')))
    .returning({ id: budgetLignes.id });
  return modifiees.length > 0;
}

// « Taux en attente » : à chaque ouverture du Tableau, on redemande le taux des saisies qui n'en ont pas encore
// (au plus quelques couples devise-date par ouverture, pour que la page reste rapide).
export async function recalculerTauxEnAttente(limite = 10) {
  const enAttente = await db
    .select({ id: budgetLignes.id, devise: budgetLignes.devise, dateAchat: budgetLignes.dateAchat, montantOrigine: budgetLignes.montantOrigine })
    .from(budgetLignes)
    .where(and(eq(budgetLignes.source, 'saisie'), isNull(budgetLignes.montantEur), isNotNull(budgetLignes.devise), isNotNull(budgetLignes.montantOrigine)));
  const couples = [...new Set(enAttente.map((l) => `${l.devise}|${l.dateAchat}`))].slice(0, limite);
  await Promise.all(
    couples.map(async (couple) => {
      const [devise, date] = couple.split('|');
      const trouve = await chercherTaux(devise, date);
      if (!trouve) return;
      const lignes = enAttente.filter((l) => l.devise === devise && l.dateAchat === date);
      await Promise.all(
        lignes.map((l) =>
          db
            .update(budgetLignes)
            .set({ montantEur: convertirEnCentimes(l.montantOrigine!, trouve.taux), taux: trouve.taux, tauxSource: trouve.source, modifieLe: maintenant() })
            // isNull : si le montant a été recopié entre-temps à la main, on n'y touche pas
            .where(and(eq(budgetLignes.id, l.id), isNull(budgetLignes.montantEur))),
        ),
      );
    }),
  );
}
