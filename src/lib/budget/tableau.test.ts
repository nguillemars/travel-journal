// Tests : les chiffres du Tableau (spec §3). Faux voyage et faux montants inventés.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { voyageDuParcours } from './rattachement.ts';
import { calculerTableau, lignesDeCategorie, nuitsParPays, type LignePourTableau } from './tableau.ts';

const voyage = voyageDuParcours([
  { pays: 'Corée du Sud', codePays: 'KR', dateDebut: '2026-10-22', dateFinAffichee: '2026-11-03' },
  { pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-03', dateFinAffichee: null },
]);
const AUJOURDHUI = '2026-11-13';

let id = 0;
const ligne = (l: Partial<LignePourTableau>): LignePourTableau & { id: number } => ({
  id: ++id, paysManuel: null, categorie: 'vie', dateManuelle: null, dateAchat: '2026-11-10', devise: null,
  statut: 'depense', montantEur: 1000, factureEnEur: false, ...l,
});

test('nuits : du jour d’arrivée au jour de départ, et jusqu’à aujourd’hui pour le pays en cours', () => {
  const nuits = nuitsParPays(voyage, AUJOURDHUI);
  assert.equal(nuits.get('KR'), 12);
  assert.equal(nuits.get('JP'), 10);
  // une date de fin dans le futur ne compte pas encore
  assert.equal(nuitsParPays(voyageDuParcours([{ pays: 'Japon', codePays: 'JP', dateDebut: '2026-11-10', dateFinAffichee: '2026-11-30' }]), AUJOURDHUI).get('JP'), 3);
});

test('totaux par pays et par catégorie, moyenne par nuit, budget du voyage', () => {
  const lignes = [
    ligne({ dateAchat: '2026-10-25', categorie: 'hebergement', montantEur: 6000 }),
    ligne({ dateAchat: '2026-10-26', categorie: 'vie', montantEur: 1200 }),
    ligne({ devise: 'JPY', categorie: 'vie', montantEur: 2000 }),
    ligne({ devise: 'JPY', categorie: 'vie', montantEur: 500 }),
    ligne({ categorie: 'voyage', montantEur: 90000 }),
    ligne({ categorie: 'voyage', dateAchat: '2026-09-01', montantEur: 30000 }),
  ];
  const t = calculerTableau(lignes, voyage, AUJOURDHUI);
  assert.equal(t.total, 129700);
  assert.equal(t.totalPays, 9700);
  assert.equal(t.nuits, 22);
  const [kr, jp] = t.pays;
  assert.deepEqual([kr.cle, kr.total, kr.nuits, kr.parNuit, kr.enCours], ['KR', 7200, 12, 600, false]);
  assert.deepEqual([jp.cle, jp.total, jp.nuits, jp.parNuit, jp.enCours], ['JP', 2500, 10, 250, true]);
  assert.deepEqual(kr.categories.map((c) => c.categorie), ['hebergement', 'vie']); // de la plus grosse à la plus petite
  assert.deepEqual(jp.categories, [{ categorie: 'vie', total: 2500, nb: 2 }]);
  assert.equal(t.voyage.total, 120000);
  assert.deepEqual(t.voyage.categories, [{ categorie: 'voyage', total: 120000, nb: 2 }]);
});

test('hors totaux : taux en attente, transferts, exclus, lignes à classer', () => {
  const lignes = [
    ligne({ montantEur: null, devise: 'JPY' }), // taux en attente
    ligne({ statut: 'transfert' }),
    ligne({ statut: 'exclu' }),
    ligne({ statut: null, categorie: null }), // pas encore classée
    ligne({ dateAchat: '2026-11-03', devise: 'EUR' }), // jour de bascule, sans devise décisive
    ligne({ montantEur: 700 }),
  ];
  const t = calculerTableau(lignes, voyage, AUJOURDHUI);
  assert.equal(t.total, 700);
  assert.equal(t.tauxEnAttente, 1);
  assert.equal(t.aClasser, 2);
});

test('compteur des achats facturés en €, pays choisi à la main hors carnet, pays sans dépense', () => {
  const lignes = [ligne({ factureEnEur: true }), ligne({ factureEnEur: true, categorie: 'transport' }), ligne({ paysManuel: 'VN', montantEur: 300 })];
  const t = calculerTableau(lignes, voyage, AUJOURDHUI);
  assert.equal(t.factureEnEur, 2);
  assert.deepEqual(t.pays.map((p) => [p.cle, p.total, p.parNuit]), [['KR', 0, 0], ['JP', 2000, 200], ['VN', 300, null]]);
});

test('les lignes d’une catégorie dans un pays, de la plus récente à la plus ancienne, taux en attente compris', () => {
  const a = ligne({ devise: 'JPY', dateAchat: '2026-11-05', categorie: 'vie' });
  const b = ligne({ devise: 'JPY', dateAchat: '2026-11-09', categorie: 'vie', montantEur: null });
  const autreCategorie = ligne({ devise: 'JPY', categorie: 'transport' });
  const autrePays = ligne({ devise: 'KRW', categorie: 'vie' });
  const deplacee = ligne({ devise: 'JPY', categorie: 'vie', paysManuel: 'KR' });
  assert.deepEqual(lignesDeCategorie([a, b, autreCategorie, autrePays, deplacee], voyage, 'JP', 'vie').map((l) => l.id), [b.id, a.id]);
  assert.deepEqual(lignesDeCategorie([a, autrePays, deplacee], voyage, 'KR', 'vie').map((l) => l.id), [deplacee.id, autrePays.id]);
});

test('shopping (B76) : compte dans le total du pays, pas dans la moyenne par nuit', () => {
  const lignes = [
    ligne({ devise: 'JPY', categorie: 'vie', montantEur: 2000 }),
    ligne({ devise: 'JPY', categorie: 'shopping', montantEur: 8000 }),
  ];
  const [, jp] = calculerTableau(lignes, voyage, AUJOURDHUI).pays;
  assert.equal(jp.total, 10000);
  assert.equal(jp.shopping, 8000);
  assert.equal(jp.parNuit, 200); // 2 000 centimes sur 10 nuits, sans les 8 000 de shopping
  assert.deepEqual(jp.categories.map((c) => c.categorie), ['shopping', 'vie']);
});
