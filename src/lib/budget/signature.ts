// Budget : la signature d'une ligne importée, pour ne jamais l'importer deux fois (spec §6, B39, B57). Testé dans
// classement.test.ts. Signature = banque, date d'achat (avec l'heure pour Revolut), montant en euros, libellé brut, plus un
// COMPTEUR qui départage deux lignes identiques du même fichier (deux cafés au même prix le même jour). Seule son
// EMPREINTE (SHA-256) est rangée. La ligne de frais Revolut a sa propre signature : celle de l'achat suivie de « frais » (B21).
import type { LigneLue } from './releves.ts';

export function signatures(lignes: LigneLue[]): string[] {
  const vues = new Map<string, number>();
  const resultat: string[] = [];
  lignes.forEach((l, i) => {
    if (l.fraisDe !== null) {
      resultat[i] = `${resultat[l.fraisDe]}|frais`;
      return;
    }
    const base = [l.banque, l.horodatage, l.montantEur, l.libelle].join('|');
    const compteur = (vues.get(base) ?? 0) + 1;
    vues.set(base, compteur);
    resultat[i] = `${base}|${compteur}`;
  });
  return resultat;
}

export async function empreinte(signature: string) {
  const octets = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature)));
  return [...octets].map((o) => o.toString(16).padStart(2, '0')).join('');
}
