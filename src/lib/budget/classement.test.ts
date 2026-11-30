// Tests : classement automatique, remboursements, « facturé en € », signatures, À classer, règles (faux relevés inventés).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { autresLignesDuCommercant, classerReleve, estAClasser, estFactureEnEur, estLigneDeFrais, type LigneExistante, resumerApercu, toucheeParRegle } from './classement.ts';
import { commercantDe } from './commercant.ts';
import { voyageDuParcours } from './rattachement.ts';
import { lireReleve, type LigneLue } from './releves.ts';
import { empreinte, signatures } from './signature.ts';

const voyage = voyageDuParcours([
  { pays: 'Corée du Sud', codePays: 'KR', dateDebut: '2026-10-22', dateFinAffichee: '2026-11-03' },
  { pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-03', dateFinAffichee: null },
]);
const DEPART = '2026-10-21';

function lire(nom: string) {
  const lu = lireReleve(readFileSync(new URL(`./exemples/${nom}`, import.meta.url), 'utf8'));
  assert.ok(lu.ok);
  return { ...lu.releve, lignes: lu.releve.lignes.map((l) => ({ ...l, commercant: commercantDe(l.banque, l.libelle) })) };
}
const resume = (c: { statut: string | null; categorie: string | null; classePar: string | null }) => [c.statut, c.categorie, c.classePar];

test('Fortuneo : retrait (vie sur place), recharge, virements et avant le départ classés par l’import ; le reste dans À classer', () => {
  const r = lire('faux-fortuneo.qif');
  const c = classerReleve(r.lignes, { regles: [], dateDepart: DEPART, voyage, existantes: [] });
  const de = (debut: string) => resume(c[r.lignes.findIndex((l) => l.libelle.startsWith(debut))]);
  assert.deepEqual(de('RET DAB'), ['depense', 'vie', 'import']);
  assert.deepEqual(de('VIR SEPA EMIS REVOLUT'), ['transfert', null, 'import']);
  assert.deepEqual(de('VIR SEPA RECU'), ['transfert', null, 'import']);
  assert.deepEqual(de('CARTE 18/10 LIBRAIRIE'), ['exclu', null, 'import']); // avant le départ
  for (const debut of ['CARTE 14/11 KONBINI', 'CARTE 16/11 SQ*', 'CARTE 16/11 000*', 'CARTE 17/11 BOOKING', 'PRLV', 'CARTE 30/12 RAMEN', 'AVOIR']) {
    assert.deepEqual(de(debut), [null, null, null], debut);
  }
});

test('une règle classe son commerçant ; jamais un intermédiaire ni une plateforme', () => {
  const r = lire('faux-fortuneo.qif');
  const regles = [
    { commercant: 'KONBINI FICTIF', statut: 'depense' as const, categorie: 'vie' as const },
    { commercant: 'PRLV SEPA ABONNEMENT', statut: 'exclu' as const, categorie: null }, // le dernier mot est retiré, comme une ville
    { commercant: 'BOOKING.COM', statut: 'depense' as const, categorie: 'hebergement' as const }, // ignorée : plateforme
  ];
  const c = classerReleve(r.lignes, { regles, dateDepart: DEPART, voyage, existantes: [] });
  const de = (debut: string) => c[r.lignes.findIndex((l) => l.libelle.startsWith(debut))];
  assert.deepEqual(resume(de('CARTE 14/11 KONBINI')), ['depense', 'vie', 'regle']);
  assert.deepEqual(resume(de('PRLV')), ['exclu', null, 'regle']);
  assert.deepEqual(resume(de('CARTE 17/11 BOOKING')), [null, null, null]);
  // Le remboursement retrouve l'achat du même fichier (classé par la règle) : catégorie et pays de l'origine
  const avoir = de('AVOIR');
  assert.deepEqual(resume(avoir), ['depense', 'vie', 'import']);
  assert.equal(avoir.paysManuel, 'JP');
  assert.deepEqual(avoir.origine, { fichier: 0 });
});

test('remboursement : même commerçant, montant supérieur ou égal, 90 jours au plus, le plus récent', () => {
  const origine = (id: number, dateAchat: string, montantEur: number): LigneExistante => ({
    id, commercant: 'KONBINI FICTIF', montantEur, dateAchat, statut: 'depense', categorie: 'vie', paysManuel: null, dateManuelle: null, devise: 'JPY', origineId: null, source: 'fortuneo', classePar: 'regle',
  });
  const remboursement: LigneLue & { commercant: string } = {
    banque: 'fortuneo', genre: 'carte', dateAchat: '2026-11-22', horodatage: '2026-11-22', dateDebit: '2026-11-24', montantEur: -333,
    montantOrigine: 58000, devise: 'JPY', libelle: 'AVOIR CARTE 22/11 KONBINI FICTIF TOKYO', fraisDe: null, commercant: 'KONBINI FICTIF',
  };
  const classer = (existantes: LigneExistante[]) => classerReleve([remboursement], { regles: [], dateDepart: DEPART, voyage, existantes })[0];
  const trouve = classer([origine(1, '2026-11-10', 500), origine(2, '2026-11-14', 333), origine(3, '2026-11-20', 200)]);
  assert.deepEqual(trouve.origine, { existante: 2 }); // la n°3 est trop petite ; la n°2 est plus récente que la n°1
  assert.equal(trouve.paysManuel, 'JP');
  assert.equal(classer([origine(4, '2026-08-01', 900)]).statut, null); // plus de 90 jours : À classer
  assert.equal(classer([{ ...origine(5, '2026-11-14', 333), commercant: 'AUTRE' }]).statut, null);
});

test('Revolut : frais et retrait en « Nourriture et vie sur place », frais reliés à l’achat, change et recharge en Transfert', () => {
  const r = lire('faux-revolut.csv');
  const c = classerReleve(r.lignes, { regles: [], dateDepart: DEPART, voyage, existantes: [] });
  assert.deepEqual(c.map(resume), [
    ['transfert', null, 'import'], // recharge
    [null, null, null], // Grab : À classer
    ['depense', 'vie', 'import'],
    [null, null, null],
    ['depense', 'vie', 'import'],
    ['depense', 'vie', 'import'],
    ['transfert', null, 'import'], // virement
    ['transfert', null, 'import'], // change
    [null, null, null], // type inconnu
  ]);
  assert.deepEqual(c[2].origine, { fichier: 1 });
});

test('« facturé en € » : libellé Fortuneo en EUR, dans un pays qui n’est pas en euros', () => {
  const ligne = { banque: 'fortuneo' as const, devise: 'EUR', dateAchat: '2026-11-15' };
  assert.equal(estFactureEnEur(ligne, voyage), true);
  assert.equal(estFactureEnEur({ ...ligne, devise: 'JPY' }, voyage), false);
  assert.equal(estFactureEnEur({ ...ligne, banque: 'revolut' }, voyage), false);
  const r = lire('faux-fortuneo.qif');
  const c = classerReleve(r.lignes, { regles: [], dateDepart: DEPART, voyage, existantes: [] });
  assert.equal(c.filter((x) => x.factureEnEur).length, 1);
});

test('signatures : deux lignes identiques départagées par un compteur ; frais = achat + « frais » ; empreinte SHA-256', async () => {
  const f = lire('faux-fortuneo.qif');
  const s = signatures(f.lignes);
  const doubles = f.lignes.map((l, i) => (l.libelle.includes('DISTRIBUTEUR') ? s[i] : null)).filter(Boolean);
  assert.equal(doubles.length, 2);
  assert.notEqual(doubles[0], doubles[1]);
  assert.equal(new Set(s).size, s.length);
  const r = lire('faux-revolut.csv');
  const sr = signatures(r.lignes);
  assert.equal(sr[2], `${sr[1]}|frais`);
  assert.match(sr[1], /^revolut\|2026-11-19 09:15:00\|620\|Grab Fictif\|1$/);
  assert.match(await empreinte(sr[1]), /^[0-9a-f]{64}$/);
  // Le même fichier relu donne les mêmes signatures : un réimport ne crée rien
  assert.deepEqual(signatures(lire('faux-revolut.csv').lignes), sr);
});

test('À classer : sans statut, dépense sans catégorie, ou pays incertain ; jamais un transfert ni une exclue', () => {
  const l = { paysManuel: null, categorie: 'vie', dateManuelle: null, dateAchat: '2026-11-10', devise: 'JPY', statut: 'depense' };
  assert.equal(estAClasser(l, voyage), false);
  assert.equal(estAClasser({ ...l, statut: null }, voyage), true);
  assert.equal(estAClasser({ ...l, categorie: null }, voyage), true);
  assert.equal(estAClasser({ ...l, devise: null, dateAchat: '2026-11-03' }, voyage), true); // jour de bascule
  assert.equal(estAClasser({ ...l, devise: 'VND' }, voyage), true); // devise d'un pays absent du carnet
  assert.equal(estAClasser({ ...l, statut: 'transfert', categorie: null }, voyage), false);
  assert.equal(estAClasser({ ...l, statut: 'exclu', devise: 'VND' }, voyage), false);
});

test('une règle ne touche que les lignes classées par une règle ou pas encore classées, jamais les saisies (B55)', () => {
  const l = (classePar: string | null, source = 'fortuneo') => ({ commercant: 'KONBINI FICTIF', classePar, source });
  assert.equal(toucheeParRegle(l(null), 'KONBINI FICTIF'), true);
  assert.equal(toucheeParRegle(l('regle'), 'KONBINI FICTIF'), true);
  assert.equal(toucheeParRegle(l('main'), 'KONBINI FICTIF'), false);
  assert.equal(toucheeParRegle(l('import'), 'KONBINI FICTIF'), false);
  assert.equal(toucheeParRegle(l(null, 'saisie'), 'KONBINI FICTIF'), false);
  assert.equal(toucheeParRegle(l(null), 'AUTRE'), false);
});

test('aperçu : période, nouvelles lignes détaillées, connues, en cours, illisibles', () => {
  const r = lire('faux-revolut.csv');
  const c = classerReleve(r.lignes, { regles: [], dateDepart: DEPART, voyage, existantes: [] });
  const nouvelles = r.lignes.map((ligne, i) => ({ ligne, classement: c[i] })).slice(1); // la 1re est déjà connue
  assert.deepEqual(resumerApercu(r, nouvelles, voyage), {
    banque: 'revolut', periode: { debut: '2026-11-18', fin: '2026-11-23' }, nouvelles: 8, classees: 3, aClasser: 3, transferts: 2, exclues: 0,
    totalNouvellesDepenses: 620 + 25 + 1240 + 6000 + 200 - 100, connues: 1, enCours: 1, illisibles: 1,
  });
});

test('remboursement : jamais rattaché à une ligne de frais, ni à la copie du fichier d’une ligne déjà en base', () => {
  const r = lire('faux-revolut.csv');
  // Un remboursement du même commerçant que l'achat Grab, plus petit que les frais (25 centimes)
  const remb = { ...r.lignes[1], genre: 'carte' as const, dateAchat: '2026-11-20', horodatage: '2026-11-20 10:00:00', montantEur: -20 };
  const lignes = [r.lignes[1], r.lignes[2], remb]; // achat (620), frais (25), remboursement (20)
  const regles = [{ commercant: 'GRAB FICTIF', statut: 'depense' as const, categorie: 'transport' as const }];
  const c = classerReleve(lignes, { regles, dateDepart: DEPART, voyage, existantes: [] });
  assert.deepEqual(c[2].origine, { fichier: 0 }); // l'achat, pas les frais
  // L'achat est déjà en base (réimport) : sa copie du fichier ne compte pas
  const c2 = classerReleve(lignes, { regles, dateDepart: DEPART, voyage, existantes: [], connues: new Set([0]) });
  assert.equal(c2[2].origine, null);
});

test('aperçu : une ligne classée en dépense mais au pays incertain reste « à classer »', () => {
  const r = lire('faux-fortuneo.qif');
  const retrait = r.lignes.find((l) => l.genre === 'retrait')!;
  const bascule = { ...retrait, dateAchat: '2026-11-03', devise: 'EUR' }; // jour de bascule, devise non décisive
  const c = classerReleve([bascule], { regles: [], dateDepart: DEPART, voyage, existantes: [] });
  const a = resumerApercu({ ...r, lignes: [bascule] }, [{ ligne: bascule, classement: c[0] }], voyage);
  assert.equal(a.classees, 0);
  assert.equal(a.aClasser, 1);
});

test('« à chaque fois » : nombre d’autres lignes que la règle réécrirait ; pas de question pour une saisie ou un intermédiaire', () => {
  const l = (id: number, commercant: string | null, classePar: string | null, source = 'fortuneo') => ({ id, commercant, classePar, source });
  const toutes = [l(1, 'KONBINI', null), l(2, 'KONBINI', 'regle'), l(3, 'KONBINI', 'main'), l(4, 'AUTRE', null), l(5, 'SQ*CAFE', null), l(6, null, null, 'saisie')];
  assert.equal(autresLignesDuCommercant(toutes[0], toutes), 1);
  assert.equal(autresLignesDuCommercant(toutes[4], toutes), null);
  assert.equal(autresLignesDuCommercant(toutes[5], toutes), null);
});

test('ligne de frais déjà en base : Revolut, importée, reliée à son achat, montant sorti ; jamais l’origine d’un remboursement', () => {
  const frais = { source: 'revolut', classePar: 'import', origineId: 7, montantEur: 25 };
  assert.equal(estLigneDeFrais(frais), true);
  assert.equal(estLigneDeFrais({ ...frais, montantEur: -25 }), false); // un remboursement relié
  assert.equal(estLigneDeFrais({ ...frais, origineId: null }), false);
  assert.equal(estLigneDeFrais({ ...frais, source: 'fortuneo' }), false);
  assert.equal(estLigneDeFrais({ ...frais, classePar: 'main' }), false);
  const r = lire('faux-revolut.csv');
  const remb = { ...r.lignes[1], genre: 'carte' as const, dateAchat: '2026-11-20', horodatage: '2026-11-20 10:00:00', montantEur: -20 };
  const existante = (id: number, montantEur: number, origineId: number | null): LigneExistante => ({
    id, source: 'revolut', classePar: 'import', commercant: 'GRAB FICTIF', montantEur, statut: 'depense', categorie: 'vie', origineId,
    paysManuel: null, dateManuelle: null, dateAchat: '2026-11-19', devise: null,
  });
  // En base : l'achat Grab (n° 1, 620) et ses frais (n° 2, 25, reliés à lui) ; le remboursement de 20 € retrouve l'achat
  const c = classerReleve([remb], { regles: [], dateDepart: DEPART, voyage, existantes: [existante(2, 25, 1), existante(1, 620, null)] });
  assert.deepEqual(c[0].origine, { existante: 1 });
});
