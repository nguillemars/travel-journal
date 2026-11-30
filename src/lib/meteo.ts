// Météo et heure locale de la dernière étape, météo des séjours passés. Ce code s'exécute dans le navigateur du visiteur.
// Météo : Open-Meteo, gratuit et sans clé. Heure : calculée par le navigateur à partir du fuseau de l'étape.

// Les codes météo d'Open-Meteo (norme WMO) traduits en icône Lucide + libellé.
// Les icônes elles-mêmes sont rendues par le serveur dans un <template> (voir IconesMeteo.astro).
const CODES: Record<number, [icone: string, libelle: string]> = {
  0: ['sun', 'Ensoleillé'],
  1: ['cloud-sun', 'Plutôt dégagé'],
  2: ['cloud-sun', 'Partiellement nuageux'],
  3: ['cloud', 'Couvert'],
  45: ['cloud-fog', 'Brouillard'],
  48: ['cloud-fog', 'Brouillard givrant'],
  51: ['cloud-drizzle', 'Bruine'],
  53: ['cloud-drizzle', 'Bruine'],
  55: ['cloud-drizzle', 'Bruine dense'],
  56: ['cloud-drizzle', 'Bruine verglaçante'],
  57: ['cloud-drizzle', 'Bruine verglaçante'],
  61: ['cloud-rain', 'Pluie faible'],
  63: ['cloud-rain', 'Pluie'],
  65: ['cloud-rain', 'Forte pluie'],
  66: ['cloud-rain', 'Pluie verglaçante'],
  67: ['cloud-rain', 'Pluie verglaçante'],
  71: ['cloud-snow', 'Neige faible'],
  73: ['cloud-snow', 'Neige'],
  75: ['snowflake', 'Forte neige'],
  77: ['snowflake', 'Grains de neige'],
  80: ['cloud-rain', 'Averses'],
  81: ['cloud-rain', 'Averses'],
  82: ['cloud-rain', 'Fortes averses'],
  85: ['cloud-snow', 'Averses de neige'],
  86: ['cloud-snow', 'Averses de neige'],
  95: ['cloud-lightning', 'Orage'],
  96: ['cloud-lightning', 'Orage et grêle'],
  99: ['cloud-lightning', 'Orage et grêle'],
};

export type Meteo = { temperature: number; icone: string; libelle: string };

export async function chargerMeteo(latitude: number, longitude: number): Promise<Meteo | null> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code`;
    const reponse = await fetch(url);
    if (!reponse.ok) return null;
    const d = (await reponse.json()) as { current: { weather_code: number; temperature_2m: number } };
    const [icone, libelle] = CODES[d.current.weather_code] ?? ['thermometer', ''];
    return { temperature: Math.round(d.current.temperature_2m), icone, libelle };
  } catch {
    // Pas de réseau, service indisponible… : on n'affiche simplement pas la météo.
    return null;
  }
}

// Météo d'un séjour passé (M5, 20/11) : la température la plus basse et la plus haute, affichées sous le nom
// de l'étape (« Météo 1° → 15° »). Fonction pure, testée dans meteo.test.ts.
type JoursMeteo = { temperature_2m_min: (number | null)[]; temperature_2m_max: (number | null)[] };
export function resumeTemperatures(jours: JoursMeteo | undefined): { min: number; max: number } | null {
  const mesures = (valeurs: (number | null)[] | undefined) => (valeurs ?? []).filter((v): v is number => typeof v === 'number');
  const minimales = mesures(jours?.temperature_2m_min);
  const maximales = mesures(jours?.temperature_2m_max);
  if (!minimales.length || !maximales.length) return null;
  return { min: Math.round(Math.min(...minimales)), max: Math.round(Math.max(...maximales)) };
}

// Va chercher les températures de chaque jour du séjour chez Open-Meteo (gratuit, sans clé).
// Les 3 derniers mois sont servis par l'adresse habituelle ; au-delà, par les archives.
export async function chargerMeteoSejour(latitude: number, longitude: number, debut: string, fin: string) {
  // URLSearchParams encode chaque valeur : rien de ce qui vient de la base ne peut casser l'adresse
  const parametres = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), daily: 'temperature_2m_min,temperature_2m_max', timezone: 'auto', start_date: debut, end_date: fin });
  for (const adresse of ['https://api.open-meteo.com/v1/forecast', 'https://archive-api.open-meteo.com/v1/archive']) {
    try {
      const reponse = await fetch(`${adresse}?${parametres}`);
      if (reponse.ok) return resumeTemperatures(((await reponse.json()) as { daily?: JoursMeteo }).daily);
    } catch {
      // pas de réseau ou service indisponible : on essaie l'adresse suivante, sinon on n'affiche rien
    }
  }
  return null;
}

export function heureLocale(fuseau: string) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau, hour: '2-digit', minute: '2-digit' }).format(new Date());
}

// Remplit les éléments [data-heure], [data-meteo-icone], [data-meteo-temp], [data-meteo-libelle] d'un conteneur.
// L'heure est rafraîchie toutes les 15 secondes ; la météo est chargée une fois.
export function brancherHeureEtMeteo(racine: HTMLElement, latitude: number, longitude: number, fuseau: string) {
  const majHeure = () => racine.querySelectorAll('[data-heure]').forEach((el) => (el.textContent = heureLocale(fuseau)));
  majHeure();
  setInterval(majHeure, 15_000);

  chargerMeteo(latitude, longitude).then((meteo) => {
    if (!meteo) return;
    const icone = document.querySelector<HTMLTemplateElement>(`template[data-icone-meteo="${meteo.icone}"]`);
    racine.querySelectorAll<HTMLElement>('[data-meteo]').forEach((el) => {
      el.hidden = false;
      el.title = meteo.libelle;
      const placeIcone = el.querySelector('[data-meteo-icone]');
      if (placeIcone && icone) placeIcone.replaceChildren(icone.content.cloneNode(true));
      const placeTemp = el.querySelector('[data-meteo-temp]');
      if (placeTemp) placeTemp.textContent = `${meteo.temperature}°`;
      const placeLibelle = el.querySelector('[data-meteo-libelle]');
      if (placeLibelle) placeLibelle.textContent = meteo.libelle;
    });
  });
}
