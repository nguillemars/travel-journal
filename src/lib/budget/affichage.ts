// Budget : petites mises en forme partagées par les pages (testées dans montants.test.ts).

// Un horodatage de la base (« 2026-11-28 12:14:30 », en temps universel) en clair : « 28 nov. » ou « 28 nov., 12:14 »
export function horodatageEnClair(horodatage: string, { heure = false } = {}) {
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', timeZone: 'UTC', ...(heure ? { hour: '2-digit', minute: '2-digit' } : {}) };
  return new Intl.DateTimeFormat('fr-FR', options).format(new Date(`${horodatage.replace(' ', 'T')}Z`));
}
