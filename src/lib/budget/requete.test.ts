// Tests : lecture du corps JSON d'une requête du budget (format, taille).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lireCorpsJson, lireFichierEnvoye } from './requete.ts';

const requete = (corps: string, type = 'application/json') => new Request('http://localhost/admin/budget/enregistrer', { method: 'POST', headers: { 'Content-Type': type }, body: corps });

test('un JSON correct est lu', async () => {
  assert.deepEqual(await lireCorpsJson(requete('{"a":1}')), { ok: true, valeur: { a: 1 } });
  assert.deepEqual(await lireCorpsJson(requete('{"a":1}', 'application/json; charset=utf-8')), { ok: true, valeur: { a: 1 } });
});

test('refus : autre format (formulaire, texte), JSON illisible, envoi trop gros', async () => {
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/jsonx']) {
    const lu = await lireCorpsJson(requete('{"a":1}', type));
    assert.equal(lu.ok === false && lu.statut, 415, type);
  }
  const illisible = await lireCorpsJson(requete('{a:1'));
  assert.equal(illisible.ok === false && illisible.statut, 400);
  const gros = await lireCorpsJson(requete(JSON.stringify({ note: 'x'.repeat(5000) })));
  assert.equal(gros.ok === false && gros.statut, 413);
});

const envoi = (contenu: string, nom = 'releve.qif', reponses?: string) => {
  const corps = new FormData();
  corps.append('fichier', new File([contenu], nom));
  if (reponses !== undefined) corps.append('reponses', reponses);
  return new Request('http://localhost/admin/budget/import/apercu', { method: 'POST', body: corps });
};

test('fichier de relevé : lu en texte s’il est là et pas trop gros', async () => {
  assert.deepEqual(await lireFichierEnvoye(envoi('!Type:Bank\r\n'), 1000), { ok: true, texte: '!Type:Bank\r\n', reponses: null });
  assert.deepEqual(await lireFichierEnvoye(envoi('!Type:Bank\r\n', 'releve.qif', '{"1":null}'), 1000), { ok: true, texte: '!Type:Bank\r\n', reponses: '{"1":null}' });
  const gros = await lireFichierEnvoye(envoi('x'.repeat(2000)), 1000);
  assert.equal(gros.ok === false && gros.statut, 413);
  const vide = await lireFichierEnvoye(envoi(''), 1000);
  assert.equal(vide.ok === false && vide.statut, 400);
  const json = await lireFichierEnvoye(requete('{}'), 1000);
  assert.equal(json.ok === false && json.statut, 415);
});
