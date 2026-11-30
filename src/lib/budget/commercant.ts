// Budget : le commerçant d'une ligne importée, les intermédiaires, les plateformes et la suggestion de catégorie
// (spec §6 « Import : commerçant et dédoublonnage » et « classement automatique », B37, B38, B40). Fonctions pures,
// testées dans commercant.test.ts. Les noms de commerçants PRIVÉS ne sont jamais écrits ici : seulement dans la base (règles).
import type { Banque, Categorie } from './categories.ts';

// Intermédiaires (B38) : ils cachent le vrai commerçant. Jamais de règle, toujours À classer.
const INTERMEDIAIRES = ['SQ*', 'SUMUP*', 'ZETTLE*', 'PAYPAL*', 'RAKUTENPAY', 'PAYPAY'];
export const estIntermediaire = (commercant: string | null) =>
  !!commercant && (commercant.startsWith('000*') || INTERMEDIAIRES.some((i) => commercant.startsWith(i)));

// Plateformes de réservation : une suggestion, jamais de règle automatique (la catégorie dépend de ce qu'on a réservé)
const PLATEFORMES: Record<string, Categorie | null> = {
  'BOOKING.COM': 'hebergement', 'TRIP.COM': null, AGODA: 'hebergement', AIRBNB: 'hebergement', KLOOK: 'vie', '12GO': 'transport',
};
// La liste des plateformes connues (formulaire des réservations à venir, MB2)
export const PLATEFORMES_CONNUES = Object.keys(PLATEFORMES);
export function plateformeDe(commercant: string | null): string | null {
  if (!commercant) return null;
  return Object.keys(PLATEFORMES).find((p) => commercant.includes(p)) ?? null;
}

// Une règle n'est possible que pour un vrai commerçant : ni intermédiaire, ni plateforme (B19, B38)
export const regleAutorisee = (commercant: string | null): commercant is string => !!commercant && !estIntermediaire(commercant) && !plateformeDe(commercant);

// Petite liste de mots-clés pour la catégorie suggérée (B40), enrichie sur demande
const MOTS_CLES: [RegExp, Categorie][] = [
  [/\b(HOTEL|HOSTEL|INN|GUESTHOUSE|GUEST HOUSE|RYOKAN|RESORT)\b/, 'hebergement'],
  [/\b(GRAB|TAXI|METRO|UBER|BOLT|BUS|RAILWAY|SUICA|PASMO|JR|FERRY)\b/, 'transport'],
  [/\b(AIRLINES|AIRWAYS|AIR FRANCE|KOREAN AIR|ALL NIPPON|JAPAN AIRLINES|PEACH AVIATION|JETSTAR|AIRASIA|CHAPKA|ASSURANCE|INSURANCE|AIRALO|HOLAFLY|UBIGI|ESIM)\b/, 'voyage'],
  // Shopping, à part du coût de la vie (B76) : vêtements, cosmétiques, électronique, grands magasins
  [/\b(UNIQLO|ABC-MART|ZARA|MUJI|DON QUIJOTE|DONKI|BIC CAMERA|BICCAMERA|YODOBASHI|OLIVE YOUNG|ARTBOX|LOTTE MART|SHINSEGAE|HYUNDAI DEPARTMENT|TAKASHIMAYA|DAIMARU|MITSUKOSHI|SOUVENIR|SOUVENIRS)\b/, 'shopping'],
  // Tout ce qui fait la vie sur place : konbini et courses, repas, santé, carte SIM locale, loisirs
  [/\b(LAWSON|FAMILYMART|FAMILY MART|7-ELEVEN|SEVEN-ELEVEN|SEVEN ELEVEN|MINISTOP|DAISO|AEON|SUPERMARKET|RESTAURANT|CAFE|COFFEE|STARBUCKS|RAMEN|SUSHI|IZAKAYA|BAKERY|BAR|PHARMACY|PHARMACIE|DRUGSTORE|CLINIC|HOSPITAL|SIM|MUSEUM|TEMPLE|ONSEN|SPA|MASSAGE|CINEMA)\b/, 'vie'],
];

export function suggestion(commercant: string | null): Categorie | null {
  if (!commercant) return null;
  const plateforme = plateformeDe(commercant);
  if (plateforme) return PLATEFORMES[plateforme];
  return MOTS_CLES.find(([motif]) => motif.test(commercant))?.[1] ?? null;
}

// Retire les numéros : mots faits seulement de chiffres et de ponctuation (« 0123 », « #45 », « 12-34 »). Un mot avec « * »
// est gardé : c'est la marque d'un intermédiaire (« 000*12345 », « SQ* »), qui doit rester reconnaissable.
const sansNumeros = (mots: string[]) => mots.filter((m) => m.includes('*') || !/^[#\-./]*\d[\d#\-./]*$/.test(m));

// Le commerçant tiré du libellé (B37) :
//  - Fortuneo : sans « CARTE jj/mm », sans le montant et la devise de la fin, sans le dernier mot (la ville), sans les numéros ;
//    « CARTE 12/11 LAWSON 0123 TOKYO 580,00 JPY » → « LAWSON » ;
//  - Revolut : la Description, sans les numéros.
export function commercantDe(banque: Banque, libelle: string): string | null {
  // « PAYPAL *BOUTIQUE » → « PAYPAL*BOUTIQUE » : la marque d'intermédiaire collée au nom, quelle que soit l'écriture
  let t = libelle.toUpperCase().replace(/[\u00a0\u202f]/g, ' ').replace(/\s+\*/g, '*').trim();
  if (banque === 'fortuneo') {
    t = t.replace(/^(AVOIR\s+)?(CARTE|RET\s+DAB|CB)\s+\d{2}\/\d{2}\s*/, '');
    t = t.replace(/\s*\d{1,3}(?: \d{3})*,\d{2}\s+[A-Z]{3}$/, '');
    const mots = t.split(/\s+/).filter(Boolean);
    if (mots.length >= 2) mots.pop(); // la ville
    t = sansNumeros(mots).join(' ');
  } else {
    t = sansNumeros(t.split(/\s+/).filter(Boolean)).join(' ');
  }
  return t || null;
}
