// Globe 3D de l'accueil (bibliothèque globe.gl, basée sur three.js). Code exécuté dans le navigateur.
// Les données sont préparées par le serveur et posées en JSON dans l'attribut data-globe du conteneur.
// Pas de plein écran ni de zoom (Q84, 23/11) : le globe de la page suffit ; sur ordinateur, il tourne à la souris.
import Globe from 'globe.gl';

export type DonneesGlobe = {
  points: { lat: number; lng: number; depart: boolean }[]; // le départ et les étapes passées
  arcs: { startLat: number; startLng: number; endLat: number; endLng: number; aerien: boolean }[];
  derniere: { ville: string; lat: number; lng: number } | null;
};

const COULEURS = { encre: '#0f172a', gris: '#94a3b8', corail: '#f43f5e', atmosphere: '#cbd5e1', sphere: '#ffffff' };

// Continents en points : une image dessinée une fois pour toutes (scripts/generer-globe-points.mjs), enroulée sur la sphère.
// Le navigateur n'a plus rien à calculer (avant, des milliers d'hexagones : environ 2 s de blocage sur téléphone).
const IMAGE_GLOBE = '/geo/globe-points.webp';

// Le point lumineux et le nom de la ville, posés sur le globe à la position de la dernière étape.
// (L'heure et la météo sont affichées dans la frise, sous la dernière étape : plus lisible que sur la carte.)
function creerRepere(ville: string) {
  const repere = document.createElement('div');
  repere.className = 'globe-repere';
  repere.innerHTML = `
    <span class="globe-lumiere"></span>
    <span class="globe-etiquette"><strong></strong></span>`;
  // textContent (et pas innerHTML) pour le nom de la ville : aucun risque d'injecter du HTML.
  repere.querySelector('strong')!.textContent = ville;
  return repere;
}

// cadre : l'élément .globe-cadre, qui contient le globe.
export function initialiserGlobe(cadre: HTMLElement) {
  const conteneur = cadre.querySelector<HTMLElement>('.globe')!;
  const donnees: DonneesGlobe = JSON.parse(conteneur.dataset.globe!);
  const { derniere } = donnees;

  const globe = new Globe(conteneur, { animateIn: true })
    .backgroundColor('rgba(0,0,0,0)')
    .showAtmosphere(true)
    .atmosphereColor(COULEURS.atmosphere)
    .atmosphereAltitude(0.15)
    .globeImageUrl(IMAGE_GLOBE)
    // Arcs entre les étapes : grand arc pour l'avion, arc au ras du sol pour les trajets terrestres et maritimes
    .arcsData(donnees.arcs)
    .arcColor(() => COULEURS.corail)
    .arcAltitude((a: object) => ((a as DonneesGlobe['arcs'][number]).aerien ? null : 0.01)) // null = hauteur automatique, selon la distance
    .arcAltitudeAutoScale(0.2)
    .arcStroke(0.7)
    .arcDashLength(0.5)
    .arcDashGap(0.15)
    .arcDashAnimateTime(2500)
    // Points : le départ en gris clair, les étapes passées en ardoise
    .pointsData(donnees.points)
    .pointColor((p: object) => ((p as DonneesGlobe['points'][number]).depart ? COULEURS.gris : COULEURS.encre))
    .pointAltitude(0.01)
    .pointRadius(0.4);

  // Sphère blanche : elle ne teinte pas l'image des continents
  const materiau = globe.globeMaterial() as unknown as { color: { set: (c: string) => void } };
  materiau.color.set(COULEURS.sphere);

  // Cadrage par défaut : zoomé sur la région de la dernière étape (l'Asie aujourd'hui).
  // Caméra un peu à l'est et au sud du point, pour que le nom de la ville tienne à sa droite.
  const vueParDefaut = derniere ? { lat: derniere.lat + 2, lng: derniere.lng - 4, altitude: 0.95 } : { lat: 30, lng: 60, altitude: 2.2 };
  // Élément HTML posé sur le globe : le repère lumineux de la dernière étape
  const elements = derniere ? [{ lat: derniere.lat, lng: derniere.lng, element: creerRepere(derniere.ville) }] : [];
  globe
    .htmlElementsData(elements)
    .htmlElement((d: object) => (d as (typeof elements)[number]).element)
    .pointOfView(vueParDefaut, 0);

  const redimensionner = () => globe.width(conteneur.clientWidth).height(conteneur.clientHeight);
  redimensionner();

  // Sur téléphone, le globe est fixe : le doigt doit faire défiler la page, pas tourner le globe.
  // Piège connu : ne JAMAIS faire controls().enabled = false (la caméra ne se met plus à jour et le globe disparaît).
  // On garde donc les contrôles actifs : jamais de déplacement ni de zoom ; rotation seulement sur ordinateur.
  const controles = globe.controls() as unknown as Record<string, boolean | number>;
  controles.enablePan = false;
  controles.enableZoom = false;
  controles.maxDistance = 1200; // assez de recul pour le globe de l'ordinateur, dans sa colonne

  // Grand écran (ordinateur, ≥ 1024 px) : le globe occupe une colonne à gauche du détail, et tourne à la souris.
  // La caméra recule selon la taille de sa colonne (le plus petit côté), pour que le globe en occupe environ 82 %
  // sans jamais être rogné (sinon sa taille ne dépend que de la hauteur de l'écran, et il déborde sur un écran étroit).
  // Calcul : la caméra voit 50° en hauteur ; on cherche la distance où le globe paraît 0,82 × ce côté.
  const grandEcran = matchMedia('(min-width: 1024px)');
  const PART_DE_LA_COLONNE = 0.82;
  const DEMI_CHAMP_DE_VISION = (25 * Math.PI) / 180;
  const altitudeOrdinateur = () => {
    const l = conteneur.clientWidth, h = conteneur.clientHeight;
    if (!l || !h) return 2.5; // colonne pas encore dessinée : une valeur raisonnable, corrigée au prochain recadrage
    const demiAngle = Math.atan(((PART_DE_LA_COLONNE * Math.min(l, h)) / h) * Math.tan(DEMI_CHAMP_DE_VISION));
    return Math.max(0.6, 1 / Math.sin(demiAngle) - 1);
  };
  // Le cadrage de la page : zoomé sur la région sur téléphone, globe entier sur ordinateur
  const vuePage = () => (grandEcran.matches ? { ...vueParDefaut, altitude: altitudeOrdinateur() } : vueParDefaut);
  const appliquerEcran = () => {
    controles.enableRotate = grandEcran.matches;
    requestAnimationFrame(() => {
      redimensionner();
      globe.pointOfView(vuePage(), 0);
    });
  };
  grandEcran.addEventListener('change', appliquerEcran);
  appliquerEcran();
  // Fenêtre redimensionnée : le globe suit la taille de son cadre ; sur ordinateur, on recalcule le recul
  // en GARDANT l'orientation choisie par le visiteur (on ne change que la distance).
  addEventListener('resize', () => {
    redimensionner();
    if (grandEcran.matches) globe.pointOfView({ ...globe.pointOfView(), altitude: altitudeOrdinateur() }, 0);
  });

  // Pause quand le globe n'est pas visible (page défilée plus bas, onglet en arrière-plan) : sinon il se redessine
  // 60 fois par seconde pour animer les arcs, ce qui use la batterie et peut saccader le défilement sur téléphone.
  let visible = true;
  const animerSiVisible = () => (visible && !document.hidden ? globe.resumeAnimation() : globe.pauseAnimation());
  new IntersectionObserver(([entree]) => {
    visible = entree.isIntersecting;
    animerSiVisible();
  }).observe(cadre);
  document.addEventListener('visibilitychange', animerSiVisible);
}
