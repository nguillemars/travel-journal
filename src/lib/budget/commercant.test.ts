// Tests : commerçant, intermédiaires, plateformes, suggestion (B37, B38, B40). Libellés inventés.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commercantDe, estIntermediaire, plateformeDe, regleAutorisee, suggestion } from './commercant.ts';

test('Fortuneo : sans « CARTE jj/mm », sans montant ni devise, sans la ville, sans les numéros', () => {
  assert.equal(commercantDe('fortuneo', 'CARTE 12/11 LAWSON 0123 TOKYO 580,00 JPY'), 'LAWSON');
  assert.equal(commercantDe('fortuneo', 'CARTE 14/11 KONBINI FICTIF 0042 TOKYO 580,00 JPY'), 'KONBINI FICTIF');
  assert.equal(commercantDe('fortuneo', 'AVOIR CARTE 22/11 KONBINI FICTIF 0042 TOKYO 580,00 JPY'), 'KONBINI FICTIF');
  assert.equal(commercantDe('fortuneo', 'CARTE 17/11 BOOKING.COM AMSTERDAM'), 'BOOKING.COM');
  assert.equal(commercantDe('fortuneo', 'CARTE 01/01 12GO.ASIA'), '12GO.ASIA'); // un seul mot : pas de ville à retirer
  assert.equal(commercantDe('fortuneo', 'CARTE 15/11 BOUTIQUE INVENTEE KYOTO 1 045,00 EUR'), 'BOUTIQUE INVENTEE');
});

test('la marque d’un intermédiaire survit au retrait des numéros et aux espaces', () => {
  assert.equal(estIntermediaire(commercantDe('fortuneo', 'CARTE 16/11 000*12345 KIOSQUE OSAKA 380,00 JPY')), true);
  assert.equal(estIntermediaire(commercantDe('fortuneo', 'CARTE 16/11 000* KIOSQUE OSAKA')), true);
  assert.equal(estIntermediaire(commercantDe('revolut', 'PAYPAL *BOUTIQUE 42')), true);
  assert.equal(commercantDe('revolut', 'PAYPAL *BOUTIQUE 42'), 'PAYPAL*BOUTIQUE');
});

test('Revolut : la description, sans les numéros', () => {
  assert.equal(commercantDe('revolut', 'Ramen Imaginaire 77'), 'RAMEN IMAGINAIRE');
  assert.equal(commercantDe('revolut', 'Grab Fictif'), 'GRAB FICTIF');
  assert.equal(commercantDe('revolut', '1234'), null);
});

test('intermédiaires et plateformes : jamais de règle', () => {
  assert.equal(estIntermediaire('SQ*CAFE IMAGINAIRE'), true);
  assert.equal(estIntermediaire('000*KIOSQUE FICTIF'), true);
  assert.equal(estIntermediaire('PAYPAL*BOUTIQUE'), true);
  assert.equal(estIntermediaire('LAWSON'), false);
  assert.equal(plateformeDe('BOOKING.COM'), 'BOOKING.COM');
  assert.equal(plateformeDe('12GO.ASIA'), '12GO');
  assert.equal(plateformeDe('LAWSON'), null);
  assert.equal(regleAutorisee('LAWSON'), true);
  assert.equal(regleAutorisee('SQ*CAFE'), false);
  assert.equal(regleAutorisee('AGODA'), false);
  assert.equal(regleAutorisee(null), false);
});

test('suggestion : la plateforme d’abord, puis les mots-clés', () => {
  assert.equal(suggestion('BOOKING.COM'), 'hebergement');
  assert.equal(suggestion('12GO.ASIA'), 'transport');
  assert.equal(suggestion('TRIP.COM'), null); // vol, train ou hôtel : rien à proposer
  assert.equal(suggestion('FAMILYMART'), 'vie');
  assert.equal(suggestion('KOREAN AIR'), 'voyage');
  assert.equal(suggestion('GRAB FICTIF'), 'transport');
  assert.equal(suggestion('HOTEL DU PORT'), 'hebergement');
  assert.equal(suggestion('UNIQLO CO.'), 'shopping');
  assert.equal(suggestion('OLIVE YOUNG'), 'shopping');
  assert.equal(suggestion('AIRALO'), 'voyage'); // eSIM : Voyage (B75)
  assert.equal(suggestion('BOUTIQUE INVENTEE'), null);
  assert.equal(suggestion(null), null);
});
