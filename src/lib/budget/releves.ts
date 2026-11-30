// Budget : lecture d'un relevé importé (spec §6 « Import : lecture du fichier », B47, B48, B50). Fonctions pures, testées dans
// releves.test.ts avec de FAUX relevés écrits à la main (dossier exemples/). Le fichier est lu en mémoire, jamais gardé.
//  - Fortuneo : fichier QIF (« !Type:Bank », codes D date de débit, T montant, P libellé, « ^ » entre deux lignes, fins CRLF),
//    ou fichier CSV (« Date opération;Date valeur;libellé;Débit;Crédit; », virgule décimale, encodage Windows). Les deux
//    donnent EXACTEMENT les mêmes lignes (même date de débit : la date d'opération, même libellé, même montant) : une
//    ligne importée par l'un est reconnue par l'autre, sans doublon ;
//  - Revolut : fichier CSV (colonnes Type, Produit, Date de début, Date de fin, Description, Montant, Frais, Devise, État, Solde).
import type { Banque } from './categories.ts';

export const TAILLE_MAX_RELEVE = 2 * 1024 * 1024; // 2 Mo : au-delà, le fichier est refusé en entier

// La nature d'une ligne, telle que le relevé la montre (elle décide du classement automatique, classement.ts)
export type Genre = 'carte' | 'retrait' | 'virement' | 'recharge' | 'change' | 'frais' | 'autre';

export type LigneLue = {
  banque: Banque;
  genre: Genre;
  dateAchat: string; // AAAA-MM-JJ
  horodatage: string; // pour la signature : date d'achat (Fortuneo), « Date de début » complète avec l'heure (Revolut)
  dateDebit: string | null;
  montantEur: number; // centimes : positif = argent sorti, négatif = rentré
  montantOrigine: number | null; // centièmes de la devise d'origine, si le libellé la donne (Fortuneo)
  devise: string | null;
  libelle: string; // libellé brut
  fraisDe: number | null; // ligne de frais Revolut : position de l'achat dans le fichier (B21)
};

export type ReleveLu = { banque: Banque; lignes: LigneLue[]; illisibles: number; enCours: number };

const COLONNES_REVOLUT = ['Type', 'Produit', 'Date de début', 'Date de fin', 'Description', 'Montant', 'Frais', 'Devise', 'État', 'Solde'];

const sansBom = (texte: string) => texte.replace(/^\uFEFF/, '');
// Certains fichiers écrivent « Etat » sans accent
const nomDeColonne = (c: string) => (c.trim() === 'Etat' ? 'État' : c.trim());

// Un montant écrit avec un point décimal, signé (« -12.30 », « 1500 ») → centièmes ; null s'il est illisible
export function lireMontantPoint(texte: string | undefined): number | null {
  // Séparateur des milliers toléré (« 1,200.00 ») : la virgule n'y est jamais décimale
  const t = (texte ?? '').trim().replace(/^\+/, '').replace(/,(?=\d{3}(\D|$))/g, '');
  const m = /^(-)?(\d{1,12})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const valeur = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -valeur : valeur;
}

// Un montant écrit avec une virgule décimale (CSV Fortuneo : « -60,34 », « -2,7 », « -28000 », « 23 382,94 ») → centièmes
export function lireMontantVirgule(texte: string | undefined): number | null {
  const t = (texte ?? '').replace(/[\s\u00a0\u202f]/g, '');
  return t.includes('.') ? null : lireMontantPoint(t.replace(',', '.'));
}

// Le montant en devise écrit à la fin d'un libellé Fortuneo : espace des milliers, virgule décimale (« 2 518,01 JPY »)
export function montantDuLibelle(libelle: string): { centiemes: number; devise: string } | null {
  const m = /(\d{1,3}(?:[ \u00a0\u202f]\d{3})*),(\d{2}) ([A-Z]{3})\s*$/.exec(libelle);
  if (!m) return null;
  return { centiemes: Number(m[1].replace(/\D/g, '')) * 100 + Number(m[2]), devise: m[3] };
}

const dateValide = (a: number, m: number, j: number) => {
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
};
const iso = (a: number, m: number, j: number) => `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;

// Date d'achat Fortuneo (B49) : jour et mois du libellé (« CARTE 12/11 … »), année de la date de débit, ou l'année
// précédente si la date obtenue tombe après le débit (achat du 30/12 débité le 02/01). Sans date dans le libellé : le débit.
export function dateAchatFortuneo(libelle: string, dateDebit: string): string {
  const m = /^(?:AVOIR\s+)?(?:CARTE|RET\s+DAB|CB)\s+(\d{2})\/(\d{2})\b/i.exec(libelle.trim());
  if (!m) return dateDebit;
  const jour = Number(m[1]);
  const mois = Number(m[2]);
  let annee = Number(dateDebit.slice(0, 4));
  if (!dateValide(annee, mois, jour) && !dateValide(annee - 1, mois, jour)) return dateDebit;
  if (!dateValide(annee, mois, jour) || iso(annee, mois, jour) > dateDebit) annee -= 1;
  return iso(annee, mois, jour);
}

export function genreFortuneo(libelle: string): Genre {
  const l = libelle.toUpperCase().trim();
  if (l.includes('REVOLUT')) return 'recharge'; // argent envoyé vers Revolut (B42)
  if (/^RET\s+DAB\b/.test(l)) return 'retrait';
  if (/^VIR\b/.test(l)) return 'virement';
  if (/^(AVOIR\s+)?(CARTE|CB)\b/.test(l)) return 'carte';
  return 'autre'; // ni CARTE, ni RET DAB, ni VIR : importée dans À classer, jamais jetée
}

function lireFortuneo(texte: string): ReleveLu {
  const lignes: LigneLue[] = [];
  let illisibles = 0;
  let champs: Record<string, string> = {};
  const terminer = () => {
    if (Object.keys(champs).length === 0) return;
    const dateDebit = dateFrancaise(champs.D);
    const montant = lireMontantPoint(champs.T);
    if (!dateDebit || montant === null) illisibles++; // sans date ou sans montant : non importée, annoncée dans l'aperçu
    else lignes.push(ligneFortuneo(dateDebit, montant, champs.P ?? ''));
    champs = {};
  };
  for (const brute of texte.split(/\r?\n/)) {
    const ligne = brute.trimEnd();
    if (ligne === '' || ligne.startsWith('!')) continue;
    if (ligne.startsWith('^')) { terminer(); continue; }
    champs[ligne[0]] = ligne.slice(1);
  }
  terminer(); // dernière ligne sans « ^ » final
  return { banque: 'fortuneo', lignes, illisibles, enCours: 0 };
}

// La ligne d'une dépense Fortuneo, quel que soit le format du fichier (QIF ou CSV)
function ligneFortuneo(dateDebit: string, montantReleve: number, brut: string): LigneLue {
  const libelle = brut.trim();
  const dateAchat = dateAchatFortuneo(libelle, dateDebit);
  const origine = montantDuLibelle(libelle);
  return {
    banque: 'fortuneo', genre: genreFortuneo(libelle), dateAchat, horodatage: dateAchat, dateDebit,
    montantEur: -montantReleve, // dans le relevé, un débit est négatif ; chez nous, l'argent sorti est positif
    montantOrigine: origine?.centiemes ?? null, devise: origine?.devise ?? null, libelle, fraisDe: null,
  };
}
const dateFrancaise = (texte: string | undefined) => {
  const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((texte ?? '').trim());
  return d && dateValide(Number(d[3]), Number(d[2]), Number(d[1])) ? iso(Number(d[3]), Number(d[2]), Number(d[1])) : null;
};

// CSV Fortuneo : une ligne par mouvement, débit (négatif) OU crédit. Date de débit = la date d'opération, comme le QIF.
// Lu après un décodage en UTF-8 (comme le QIF) : les lettres accentuées de l'en-tête deviennent « � », d'où le motif.
const ENTETE_CSV_FORTUNEO = /^Date op.ration;Date valeur;libell.;D.bit;Cr.dit;?$/i;
function lireFortuneoCsv(texte: string): ReleveLu {
  const lignes: LigneLue[] = [];
  let illisibles = 0;
  for (const [dateOperation, , libelle, debit, credit] of lireCsv(texte, ';', { guillemets: false }).slice(1)) {
    const dateDebit = dateFrancaise(dateOperation);
    // Un débit sort de l'argent, un crédit en fait rentrer, quel que soit le signe écrit
    const lu = (debit ?? '').trim() ? lireMontantVirgule(debit) : lireMontantVirgule(credit);
    const montant = lu === null ? null : (debit ?? '').trim() ? -Math.abs(lu) : Math.abs(lu);
    if (!dateDebit || montant === null) illisibles++; // sans date ou sans montant, comme pour le QIF : annoncée dans l'aperçu
    else lignes.push(ligneFortuneo(dateDebit, montant, libelle ?? ''));
  }
  return { banque: 'fortuneo', lignes, illisibles, enCours: 0 };
}

// Découpe un CSV (virgules, guillemets doublés « "" » à l'intérieur d'un champ entre guillemets). Fortuneo : « ; » et
// AUCUN guillemet (il n'en met jamais) : un « " » dans un libellé (« BAR "LE ZINC" ») reste tel quel, comme dans le QIF.
export function lireCsv(texte: string, separateur = ',', { guillemets = true } = {}): string[][] {
  const rangees: string[][] = [];
  let rangee: string[] = [];
  let champ = '';
  let entreGuillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (entreGuillemets) {
      if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') entreGuillemets = false;
      else champ += c;
    } else if (c === '"' && guillemets && champ === '') entreGuillemets = true; // seulement en début de champ
    else if (c === separateur) { rangee.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texte[i + 1] === '\n') i++;
      rangee.push(champ);
      if (rangee.some((x) => x !== '')) rangees.push(rangee);
      rangee = []; champ = '';
    } else champ += c;
  }
  rangee.push(champ);
  if (rangee.some((x) => x !== '')) rangees.push(rangee);
  return rangees;
}

export function genreRevolut(type: string): Genre {
  const t = type.trim().toLowerCase();
  if (t === 'paiement par carte' || t.startsWith('remboursement')) return 'carte';
  if (t === 'dab') return 'retrait';
  if (t === 'ajout de fonds') return 'recharge';
  if (t === 'virement') return 'virement';
  if (t === 'change') return 'change'; // change interne Revolut : un Transfert
  return 'autre'; // type inconnu : importé dans À classer, jamais jeté
}

const HORODATAGE = /^(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}:\d{2}$/;

function lireRevolut(rangees: string[][]): ReleveLu {
  const [entete, ...donnees] = rangees;
  // La position de chaque colonne, par son nom (l'ordre des colonnes peut changer d'un export à l'autre)
  const colonne = Object.fromEntries(COLONNES_REVOLUT.map((nom) => [nom, entete.findIndex((c) => nomDeColonne(c) === nom)])) as Record<string, number>;
  let illisibles = 0;
  let enCours = 0;
  const achats: (LigneLue & { frais: number })[] = [];
  for (const r of donnees) {
    if (r.length < entete.length) { illisibles++; continue; }
    const etat = r[colonne['État']].trim().toUpperCase();
    if (etat !== 'TERMINÉ' && etat !== 'TERMINE') { enCours++; continue; } // reviendra à un import suivant
    const debut = HORODATAGE.exec(r[colonne['Date de début']].trim());
    const montant = lireMontantPoint(r[colonne.Montant]);
    const frais = lireMontantPoint(r[colonne.Frais] || '0');
    // Le montant d'un compte Revolut en euros est en euros ; un compte dans une autre devise n'est pas pris en charge
    if (!debut || montant === null || frais === null || r[colonne.Devise].trim() !== 'EUR') { illisibles++; continue; }
    achats.push({
      banque: 'revolut', genre: genreRevolut(r[colonne.Type]), dateAchat: debut[1], horodatage: r[colonne['Date de début']].trim(), dateDebit: null,
      montantEur: -montant, montantOrigine: null, devise: null, libelle: r[colonne.Description].trim(), fraisDe: null, frais,
    });
  }
  // Les lignes sont triées par date de fin dans le fichier : on les remet dans l'ordre des dates d'achat (B48)
  achats.sort((a, b) => a.horodatage.localeCompare(b.horodatage));
  const lignes: LigneLue[] = [];
  for (const { frais, ...achat } of achats) {
    lignes.push(achat);
    // La colonne Frais devient une ligne séparée, reliée à l'achat (B21)
    if (frais > 0) lignes.push({ ...achat, genre: 'frais', montantEur: frais, fraisDe: lignes.length - 1 });
  }
  return { banque: 'revolut', lignes, illisibles, enCours };
}

// La banque d'un fichier, reconnue toute seule (spec §6) ; null = fichier refusé
export function reconnaitreBanque(texte: string): Banque | null {
  const t = sansBom(texte);
  if (t.trimStart().startsWith('!Type:Bank')) return 'fortuneo';
  const premiere = t.split(/\r?\n/, 1)[0] ?? '';
  if (ENTETE_CSV_FORTUNEO.test(premiere.trim())) return 'fortuneo';
  const colonnes = lireCsv(premiere)[0]?.map(nomDeColonne) ?? [];
  if (COLONNES_REVOLUT.every((c) => colonnes.includes(c))) return 'revolut';
  return null;
}

export function lireReleve(texte: string): { ok: true; releve: ReleveLu } | { ok: false; erreur: string } {
  const t = sansBom(texte);
  const banque = reconnaitreBanque(t);
  if (banque === 'fortuneo') return { ok: true, releve: t.trimStart().startsWith('!Type:Bank') ? lireFortuneo(t) : lireFortuneoCsv(t) };
  if (banque === 'revolut') return { ok: true, releve: lireRevolut(lireCsv(t)) };
  return { ok: false, erreur: 'Fichier non reconnu : seuls les relevés Fortuneo (QIF ou CSV) et Revolut (CSV) sont acceptés.' };
}
