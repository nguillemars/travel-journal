// Tests : l'export CSV (spec §3 « Export », B9). Faux voyage et fausses lignes inventées.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellule, decimal, fabriquerCsv, nomDuFichier, type LigneExport } from './export.ts';
import { voyageDuParcours } from './rattachement.ts';

const voyage = voyageDuParcours([
  { pays: 'Corée du Sud', codePays: 'KR', dateDebut: '2026-10-22', dateFinAffichee: '2026-11-03' },
  { pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-03', dateFinAffichee: null },
]);
let id = 0;
const ligne = (l: Partial<LigneExport>): LigneExport => ({
  id: ++id, source: 'fortuneo', statut: 'depense', categorie: 'vie', paysManuel: null, dateManuelle: null, dateAchat: '2026-11-10', devise: 'JPY',
  montantEur: 333, montantOrigine: 58000, libelle: 'CARTE 10/11 KONBINI FICTIF TOKYO 580,00 JPY', note: null, ...l,
});
const rangs = (csv: string) => csv.replace(/^\uFEFF/, '').trimEnd().split('\r\n');

test('montants avec un point, signe moins pour l’argent rentré', () => {
  assert.equal(decimal(333), '3.33');
  assert.equal(decimal(120000), '1200.00');
  assert.equal(decimal(-333), '-3.33');
  assert.equal(decimal(5), '0.05');
  assert.equal(decimal(null), '');
});

test('cellules : guillemets si besoin, jamais une formule', () => {
  assert.equal(cellule('Japon'), 'Japon');
  assert.equal(cellule('Bonus, fictif'), '"Bonus, fictif"');
  assert.equal(cellule('dit "ok"'), '"dit ""ok"""');
  assert.equal(cellule('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(cellule('+33 6'), "'+33 6");
  assert.equal(cellule('@SOMME'), "'@SOMME");
});

test('une ligne par dépense, triées par date, pays et catégorie en clair', () => {
  const csv = fabriquerCsv([
    ligne({ dateAchat: '2026-11-12' }),
    ligne({ dateAchat: '2026-10-25', devise: 'KRW', montantOrigine: 1500000, montantEur: 987, categorie: 'shopping', libelle: null, note: 'Céramique', source: 'saisie' }),
    ligne({ categorie: 'voyage', devise: 'EUR', montantOrigine: 42000, montantEur: 42000, libelle: null, note: 'Vol fictif', source: 'saisie', dateAchat: '2026-09-01' }),
    ligne({ statut: 'transfert', categorie: null }),
    ligne({ statut: null, categorie: null }), // à classer : pas dans le fichier
  ], voyage);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.deepEqual(rangs(csv), [
    'date,pays,categorie,montant_eur,montant_origine,devise,libelle,source,statut',
    '2026-09-01,Budget du voyage,"Voyage (vols, assurance, eSIM)",420.00,420.00,EUR,Vol fictif,Saisie,dépense',
    '2026-10-25,Corée du Sud,Shopping,9.87,15000.00,KRW,Céramique,Saisie,dépense',
    '2026-11-12,Japon,Nourriture et vie sur place,3.33,580.00,JPY,"CARTE 10/11 KONBINI FICTIF TOKYO 580,00 JPY",Fortuneo,dépense', // libellé avec virgule : entre guillemets
  ]);
});

test('transferts et exclus en option ; la date choisie à la main compte ; montant inconnu laissé vide', () => {
  const csv = fabriquerCsv([
    ligne({ statut: 'transfert', categorie: null, source: 'revolut', devise: null, montantOrigine: null, montantEur: -50000, libelle: 'Recharge fictive' }),
    ligne({ statut: 'exclu', categorie: null, dateAchat: '2026-10-01', libelle: 'CARTE FICTIVE' }),
    ligne({ dateManuelle: '2026-10-30', montantEur: null, source: 'saisie', libelle: null, note: null }),
  ], voyage, { avecTransfertsExclus: true });
  assert.deepEqual(rangs(csv).slice(1).map((r) => r.split(',').filter((_, i) => [0, 3, 7, 8].includes(i)).join(' ')), [
    '2026-10-01 3.33 Fortuneo exclu',
    '2026-10-30  Saisie dépense',
    '2026-11-10 -500.00 Revolut transfert',
  ]);
});

test('nom du fichier', () => assert.equal(nomDuFichier('2026-11-30'), 'budget-2026-11-30.csv'));
