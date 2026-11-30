// Tests : lecture des relevés Fortuneo (QIF) et Revolut (CSV), sur les FAUX relevés de exemples/ (données inventées).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { dateAchatFortuneo, genreFortuneo, lireCsv, lireMontantPoint, lireMontantVirgule, lireReleve, montantDuLibelle, reconnaitreBanque } from './releves.ts';
import { signatures } from './signature.ts';

const exemple = (nom: string) => readFileSync(new URL(`./exemples/${nom}`, import.meta.url), 'utf8');
const fortuneo = () => { const lu = lireReleve(exemple('faux-fortuneo.qif')); assert.ok(lu.ok); return lu.releve; };
const revolut = () => { const lu = lireReleve(exemple('faux-revolut.csv')); assert.ok(lu.ok); return lu.releve; };

test('la banque est reconnue toute seule ; tout autre fichier est refusé', () => {
  assert.equal(reconnaitreBanque(exemple('faux-fortuneo.qif')), 'fortuneo');
  assert.equal(reconnaitreBanque('﻿' + exemple('faux-revolut.csv')), 'revolut');
  assert.equal(reconnaitreBanque('Date,Libellé,Montant\n2026-11-01,X,3'), null);
  assert.equal(reconnaitreBanque(''), null);
  const refus = lireReleve('<html>pas un relevé</html>');
  assert.equal(refus.ok, false);
});

test('montants : point décimal signé ; montant en devise du libellé Fortuneo', () => {
  assert.equal(lireMontantPoint('-3.33'), -333);
  assert.equal(lireMontantPoint('1200.00'), 120000);
  assert.equal(lireMontantPoint('+2.5'), 250);
  assert.equal(lireMontantPoint('1,5'), null);
  assert.equal(lireMontantPoint('-1,200.00'), -120000); // séparateur des milliers toléré
  assert.equal(lireMontantPoint(''), null);
  assert.deepEqual(montantDuLibelle('CARTE 18/11 X TOKYO 10 000,00 JPY'), { centiemes: 1000000, devise: 'JPY' });
  assert.deepEqual(montantDuLibelle('CARTE 15/11 X KYOTO 45,00 EUR'), { centiemes: 4500, devise: 'EUR' });
  assert.equal(montantDuLibelle('CARTE 17/11 BOOKING.COM AMSTERDAM'), null);
});

test('Fortuneo : date d’achat du libellé, année du débit, ou l’année précédente (B49)', () => {
  assert.equal(dateAchatFortuneo('CARTE 14/11 X TOKYO', '2026-11-16'), '2026-11-14');
  assert.equal(dateAchatFortuneo('CARTE 30/12 X TOKYO', '2027-01-02'), '2026-12-30');
  assert.equal(dateAchatFortuneo('RET DAB 18/11 X', '2026-11-20'), '2026-11-18');
  assert.equal(dateAchatFortuneo('VIR SEPA RECU X', '2026-11-21'), '2026-11-21'); // sans date : le débit
  assert.equal(dateAchatFortuneo('CARTE 31/02 X', '2026-03-02'), '2026-03-02'); // date impossible : le débit
});

test('Fortuneo : la nature d’une ligne', () => {
  assert.equal(genreFortuneo('CARTE 14/11 X'), 'carte');
  assert.equal(genreFortuneo('AVOIR CARTE 22/11 X'), 'carte');
  assert.equal(genreFortuneo('RET DAB 18/11 X'), 'retrait');
  assert.equal(genreFortuneo('VIR SEPA RECU X'), 'virement');
  assert.equal(genreFortuneo('VIR SEPA EMIS REVOLUT X'), 'recharge');
  assert.equal(genreFortuneo('PRLV SEPA X'), 'autre');
});

test('Fortuneo : toutes les lignes du faux relevé, et la ligne illisible annoncée', () => {
  const r = fortuneo();
  assert.equal(r.banque, 'fortuneo');
  assert.equal(r.lignes.length, 14);
  assert.equal(r.illisibles, 1);
  const [premiere] = r.lignes;
  assert.deepEqual(premiere, {
    banque: 'fortuneo', genre: 'carte', dateAchat: '2026-11-14', horodatage: '2026-11-14', dateDebit: '2026-11-16', montantEur: 333,
    montantOrigine: 58000, devise: 'JPY', libelle: 'CARTE 14/11 KONBINI FICTIF 0042 TOKYO 580,00 JPY', fraisDe: null,
  });
  const avoir = r.lignes.find((l) => l.libelle.startsWith('AVOIR'))!;
  assert.equal(avoir.montantEur, -333); // argent rentré : négatif
  assert.equal(r.lignes.find((l) => l.libelle.includes('RAMEN'))!.dateAchat, '2026-12-30');
});

test('CSV : virgules entre guillemets, guillemets doublés, fins de ligne CRLF ou LF', () => {
  assert.deepEqual(lireCsv('a,"b, c","d ""e"""\r\n1,2,3\n'), [['a', 'b, c', 'd "e"'], ['1', '2', '3']]);
});

test('Revolut : seulement les lignes TERMINÉ, triées par date de début, frais en ligne séparée', () => {
  const r = revolut();
  assert.equal(r.banque, 'revolut');
  assert.equal(r.enCours, 1);
  assert.equal(r.illisibles, 1);
  assert.deepEqual(r.lignes.map((l) => [l.genre, l.dateAchat, l.montantEur]), [
    ['recharge', '2026-11-18', -50000],
    ['carte', '2026-11-19', 620],
    ['frais', '2026-11-19', 25],
    ['carte', '2026-11-20', 1240],
    ['retrait', '2026-11-21', 6000],
    ['frais', '2026-11-21', 200],
    ['virement', '2026-11-22', -2000],
    ['change', '2026-11-22', 5000],
    ['autre', '2026-11-23', -100],
  ]);
  assert.equal(r.lignes[2].fraisDe, 1);
  assert.equal(r.lignes[5].fraisDe, 4);
  assert.equal(r.lignes[1].horodatage, '2026-11-19 09:15:00');
  assert.equal(r.lignes[1].devise, null); // devise d'origine inconnue chez Revolut
  assert.equal(r.lignes[8].libelle, 'Bonus, fictif');
});

test('Fortuneo CSV (encodage Windows) : exactement les mêmes lignes que le QIF, donc les mêmes signatures', () => {
  // Décodé en UTF-8 comme le fait le serveur (File.text()) : les accents de l'en-tête deviennent illisibles
  const texte = new TextDecoder('utf-8').decode(readFileSync(new URL('./exemples/faux-fortuneo.csv', import.meta.url)));
  assert.equal(reconnaitreBanque(texte), 'fortuneo');
  const csv = lireReleve(texte);
  assert.ok(csv.ok);
  assert.equal(csv.releve.illisibles, 1);
  assert.deepEqual(csv.releve.lignes, fortuneo().lignes);
  assert.deepEqual(signatures(csv.releve.lignes), signatures(fortuneo().lignes));
  assert.equal(lireMontantVirgule('-2,7'), -270);
  assert.equal(lireMontantVirgule(' 23 382,94'), 2338294);
  assert.equal(lireMontantVirgule('1.5'), null);
});

test('Fortuneo CSV : guillemets gardés tels quels (comme dans le QIF), débit sans signe toujours sorti', () => {
  const texte = 'Date opération;Date valeur;libellé;Débit;Crédit;\r\n'
    + '26/11/2026;26/11/2026;CARTE 24/11 BAR "LE ZINC" FICTIF;-12,00;\r\n'
    + '27/11/2026;27/11/2026;CARTE 25/11 ECRAN 27" INVENTE;-99,00;\r\n'
    + '28/11/2026;28/11/2026;CARTE 26/11 KONBINI FICTIF;3,69;\r\n';
  const lu = lireReleve(texte);
  assert.ok(lu.ok);
  assert.deepEqual(lu.releve.lignes.map((l) => [l.libelle, l.montantEur]), [
    ['CARTE 24/11 BAR "LE ZINC" FICTIF', 1200], ['CARTE 25/11 ECRAN 27" INVENTE', 9900], ['CARTE 26/11 KONBINI FICTIF', 369],
  ]);
  assert.deepEqual(lireCsv('a,"b, c"'), [['a', 'b, c']]); // Revolut : les guillemets en début de champ marchent toujours
});
