// Logique du parcours : à partir des lignes de la base, calcule tout ce que les pages affichent.
// Fonctions « pures » : pas de base de données, pas de page, pas de navigateur.
// On peut donc les tester seules (voir parcours.test.ts).
import type { Etape, Photo } from '../db/schema';
import type { Transport } from './transports.ts';

export type EtapeAvecPhotos = Etape & { photos: Photo[] };

// Un trajet relie deux points du parcours (le départ ou une étape) à l'étape suivante.
export type Trajet = {
  depuis: Etape;
  transport: Transport | null;
  km: number;
};

// Une étape prête à afficher : ses photos, le trajet qui y mène, sa date de fin (saisie ou déduite).
export type EtapeVue = EtapeAvecPhotos & {
  trajet: Trajet | null;
  dateFinAffichee: string | null; // null = c'est la dernière étape, on y est encore
};

export type Parcours = {
  depart: Etape | null;
  etapes: EtapeVue[]; // de la plus ancienne à la plus récente, sans le départ
  derniere: EtapeVue | null; // celle dont la date d'arrivée est la plus récente
  stats: { jours: number; etapes: number; pays: number; km: number };
};

export const LIBELLES_TRANSPORT: Record<Transport, string> = {
  avion: 'Avion',
  train: 'Train',
  bus: 'Bus',
  bateau: 'Ferry', // valeur « bateau » en base, affichée « Ferry » (choix du propriétaire)
  voiture: 'Voiture',
  autre: 'Trajet',
};

// Distance à vol d'oiseau entre deux points, en km (formule de haversine).
// On considère la Terre comme une sphère de 6 371 km de rayon : l'erreur est inférieure à 0,5 %.
export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371;
  const rad = (degres: number) => (degres * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

// La date du jour (AAAA-MM-JJ) dans un fuseau donné : « aujourd'hui » à Tokyo n'est pas toujours « aujourd'hui » à Paris.
export function dateDuJour(fuseau: string, maintenant = new Date()) {
  // Le format suédois (sv-SE) écrit justement les dates en AAAA-MM-JJ.
  return new Intl.DateTimeFormat('sv-SE', { timeZone: fuseau }).format(maintenant);
}

function joursEntre(debut: string, fin: string) {
  return Math.round((Date.parse(fin) - Date.parse(debut)) / 86_400_000);
}

export function construireParcours(lignes: Etape[], photos: Photo[], maintenant = new Date()): Parcours {
  const depart = lignes.find((e) => e.estDepart) ?? null;

  // Ordre chronologique par date d'arrivée ; à date égale, l'ordre de saisie départage.
  const triees = lignes
    .filter((e) => !e.estDepart)
    .sort((a, b) => a.dateDebut.localeCompare(b.dateDebut) || a.id - b.id);

  const etapes: EtapeVue[] = triees.map((etape, i) => {
    const precedent = i === 0 ? depart : triees[i - 1];
    const suivante = triees[i + 1];
    return {
      ...etape,
      photos: photos.filter((p) => p.etapeId === etape.id).sort((a, b) => a.position - b.position),
      trajet: precedent ? { depuis: precedent, transport: etape.transport, km: distanceKm(precedent, etape) } : null,
      // Si la date de fin n'est pas saisie, on prend l'arrivée à l'étape suivante.
      dateFinAffichee: etape.dateFin ?? suivante?.dateDebut ?? null,
    };
  });

  const derniere = etapes.at(-1) ?? null;
  const premiere = depart ?? etapes[0];
  const aujourdhui = derniere ? dateDuJour(derniere.fuseau, maintenant) : null;

  return {
    depart,
    etapes,
    derniere,
    stats: {
      // « Jour 1 » = le jour du départ
      jours: premiere && aujourdhui ? Math.max(1, joursEntre(premiere.dateDebut, aujourdhui) + 1) : 0,
      etapes: etapes.filter((e) => !e.retourDe).length, // un lieu revisité (Q73) ne compte qu'une fois
      // Le pays de départ (la France) n'est pas un pays « visité » : seules les étapes comptent.
      pays: new Set(etapes.map((e) => e.pays)).size,
      km: etapes.reduce((total, e) => total + (e.trajet?.km ?? 0), 0),
    },
  };
}

// Mise en forme des dates pour l'affichage, ex. « 22 oct. → 30 oct. » ou « depuis le 15 nov. ».
// Les dates sont lues en UTC pour qu'un fuseau ne décale jamais le jour affiché.
const formatJour = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function jour(date: string) {
  return formatJour.format(new Date(`${date}T00:00:00Z`));
}

export function periode(e: Pick<EtapeVue, 'dateDebut' | 'dateFinAffichee'>) {
  if (!e.dateFinAffichee) return `depuis le ${jour(e.dateDebut)}`;
  // Étape d'une seule journée (ex. Nagano visitée le jour même où l'on rejoint Kanazawa) : une seule date
  if (e.dateFinAffichee === e.dateDebut) return jour(e.dateDebut);
  return `${jour(e.dateDebut)} → ${jour(e.dateFinAffichee)}`;
}

// ---------- Retours à un lieu déjà visité (Q73) ----------
// Un retour est une ligne d'étape de plus (date + transport), reliée à l'étape d'origine par « retourDe ».
// Le parcours reste chronologique (trajets, km, arcs du globe) ; seul l'affichage regroupe les séjours d'un même lieu.

// Le lieu d'une étape : l'étape d'origine pour un retour, elle-même sinon
export function lieuDe(e: Pick<Etape, 'id' | 'retourDe'>) {
  return e.retourDe ?? e.id;
}

export type Sejour = Pick<EtapeVue, 'dateDebut' | 'dateFinAffichee'>;

// Une ligne de la frise : un lieu (une seule fois, à la place de son DERNIER séjour, avec tous ses séjours),
// ou un séjour plus ancien de ce lieu, laissé à sa place EN PETIT (« Kanazawa · 1er séjour · 15 → 20 nov. »)
// avec son trajet d'arrivée : ainsi chaque trajet de la frise relie deux lieux nommés.
// Pour un lieu, « etape » porte le nom, l'adresse, le récit et les photos de l'origine, et la date, le trajet
// et l'identifiant du dernier séjour (c'est lui qui est « en ce moment »).
export type EntreeFrise =
  | { type: 'lieu'; etape: EtapeVue; sejours: Sejour[]; actuelle: boolean }
  | { type: 'sejour-precedent'; ville: string; slug: string; sejour: Sejour; numero: number; trajet: Trajet | null; origine: EtapeVue };

export function friseDuParcours({ etapes, derniere }: Pick<Parcours, 'etapes' | 'derniere'>): EntreeFrise[] {
  const origines = new Map(etapes.filter((e) => !e.retourDe).map((e) => [e.id, e]));
  const sejoursParLieu = new Map<number, EtapeVue[]>();
  for (const e of etapes) sejoursParLieu.set(lieuDe(e), [...(sejoursParLieu.get(lieuDe(e)) ?? []), e]);

  // De la plus récente à la plus ancienne, comme la frise
  return [...etapes].reverse().flatMap((e): EntreeFrise[] => {
    const sejours = sejoursParLieu.get(lieuDe(e))!;
    const origine = origines.get(lieuDe(e)) ?? e;
    if (sejours.at(-1)!.id !== e.id) {
      // Séjour plus ancien d'un lieu revisité : il reste à sa place, en petit, avec son numéro (1er, 2e…)
      return [{
        type: 'sejour-precedent', ville: origine.ville, slug: origine.slug, trajet: e.trajet,
        sejour: { dateDebut: e.dateDebut, dateFinAffichee: e.dateFinAffichee }, numero: sejours.findIndex((x) => x.id === e.id) + 1,
        origine, // pays, drapeau, position : pour l'afficher comme les autres étapes (Q76)
      }];
    }
    const etape: EtapeVue = { ...origine, id: e.id, retourDe: e.retourDe, dateDebut: e.dateDebut, dateFin: e.dateFin, dateFinAffichee: e.dateFinAffichee, trajet: e.trajet, transport: e.transport };
    return [{ type: 'lieu', etape, sejours: sejours.map(({ dateDebut, dateFinAffichee }) => ({ dateDebut, dateFinAffichee })), actuelle: e.id === derniere?.id }];
  });
}

// « 13 nov. → 15 nov. » pour un séjour ; « 15 nov. → 20 nov. · puis depuis le 21 nov. » pour plusieurs
export function libelleSejours(sejours: Sejour[]) {
  return sejours.map((s, i) => `${i ? 'puis ' : ''}${periode(s)}`).join(' · ');
}

export function km(n: number) {
  return `${n.toLocaleString('fr-FR')} km`;
}

// Ce que montre la carte d'une page d'étape : les étapes du même pays, et les trajets qui les relient
// (seulement ceux dont le départ ET l'arrivée sont dans ce pays : Séoul → Osaka n'apparaît pas sur la carte du Japon).
export type CartePays = {
  points: { slug: string; ville: string; lat: number; lng: number; actuelle: boolean }[];
  liaisons: { depuis: [number, number]; vers: [number, number]; transport: Transport | null }[];
};

export function carteDuPays(etapes: EtapeVue[], etape: EtapeVue): CartePays {
  const memePays = (e: Etape) => (etape.codePays ? e.codePays === etape.codePays : e.pays === etape.pays);
  const duPays = etapes.filter(memePays);
  return {
    // Un point par lieu : les retours (Q73) ne doublent pas le point de leur origine
    points: duPays.filter((e) => !e.retourDe).map((e) => ({ slug: e.slug, ville: e.ville, lat: e.latitude, lng: e.longitude, actuelle: e.id === lieuDe(etape) })),
    liaisons: duPays
      .filter((e) => e.trajet && !e.trajet.depuis.estDepart && memePays(e.trajet.depuis))
      .map((e) => ({
        // Ordre [longitude, latitude] : c'est la convention des cartes (GeoJSON)
        depuis: [e.trajet!.depuis.longitude, e.trajet!.depuis.latitude],
        vers: [e.longitude, e.latitude],
        transport: e.transport,
      })),
  };
}

// Où se place une étape (nouvelle ou modifiée) à une date donnée : l'étape juste avant et juste après.
// Sert à l'aperçu de la fiche, pour afficher les mêmes « km depuis … » et les mêmes dates que la vraie frise.
// À date égale, l'ordre de saisie départage (Q61) : une nouvelle étape passe après celles du même jour.
export type PointDuParcours = { id: number; ville: string; date: string; latitude: number; longitude: number };

export function situerDansParcours(points: PointDuParcours[], date: string, idEdite: number | null) {
  const autres = points.filter((p) => p.id !== idEdite);
  // Rang de l'étape : nouvelle (id inconnu) = après toutes celles du même jour
  const estAvant = (p: PointDuParcours) => p.date < date || (p.date === date && (idEdite === null || p.id < idEdite));
  const avant = autres.filter(estAvant).at(-1) ?? null;
  const apres = autres.find((p) => !estAvant(p)) ?? null;
  return { avant, apres };
}

// Le parcours à plat (départ compris), dans l'ordre : ce qu'il faut à l'aperçu de la fiche pour se situer
export function pointsDuParcours({ depart, etapes }: Pick<Parcours, 'depart' | 'etapes'>): PointDuParcours[] {
  return [...(depart ? [depart] : []), ...etapes].map((e) => ({ id: e.id, ville: e.ville, date: e.dateDebut, latitude: e.latitude, longitude: e.longitude }));
}
