// Carte du pays (page d'une étape), exécutée dans le navigateur.
// MapLibre dessine la carte ; le fond vient d'OpenFreeMap (gratuit, sans clé ni compte).
// MapLibre 6 n'a plus d'export « par défaut » : on importe chaque pièce par son nom
import { LngLatBounds, Map as CarteMapLibre, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
// MapLibre calcule la carte dans un « worker » (un fichier exécuté à part, pour ne pas figer la page).
// « ?worker&url » demande à Vite de préparer ce fichier et de nous donner son adresse.
import adresseWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { CartePays } from '../lib/parcours';

const STYLE = 'https://tiles.openfreemap.org/styles/positron'; // style gris clair, assorti au design
const CORAIL = '#f43f5e';

// Le repère d'une étape : un lien vers sa page, sauf pour l'étape de la page (qui clignote)
function creerRepere(point: CartePays['points'][number]) {
  const el = document.createElement(point.actuelle ? 'div' : 'a');
  el.className = `cp-etape${point.actuelle ? ' cp-actuelle' : ''}`;
  if (el instanceof HTMLAnchorElement) {
    el.href = `/etapes/${encodeURIComponent(point.slug)}`;
    el.setAttribute('aria-label', `Ouvrir l'étape ${point.ville}`);
  }
  const rond = document.createElement('span');
  rond.className = 'cp-point';
  const nom = document.createElement('span');
  nom.className = 'cp-nom';
  nom.textContent = point.ville; // textContent : aucun risque d'injecter du HTML
  el.replaceChildren(rond, nom); // repère neuf : revient à « ajouter »
  return el;
}

// L'icône du transport, copiée depuis les <template> rendus par le serveur
function creerIconeTrajet(transport: string | null) {
  const el = document.createElement('div');
  el.className = 'cp-trajet';
  const modele = document.querySelector<HTMLTemplateElement>(`template[data-icone-trajet="${transport ?? 'autre'}"]`);
  if (modele) el.appendChild(modele.content.cloneNode(true));
  return el;
}

setWorkerUrl(adresseWorker);

export function initialiserCartePays(conteneur: HTMLElement) {
  const carte: CartePays = JSON.parse(conteneur.dataset.cartePays!);
  if (carte.points.length === 0) return;

  const map = new CarteMapLibre({
    container: conteneur,
    style: STYLE,
    center: [carte.points[0].lng, carte.points[0].lat],
    zoom: 9,
    // Crédits obligatoires (OpenFreeMap, OpenMapTiles, OpenStreetMap) : toujours visibles, en petit (voir CartePays.astro)
    attributionControl: { compact: false },
    // Sur téléphone : deux doigts pour déplacer la carte, un doigt fait défiler la page.
    // Sur ordinateur : Ctrl (ou ⌘) + molette pour zoomer, la molette seule fait défiler la page.
    cooperativeGestures: true,
    locale: {
      'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl + molette pour zoomer sur la carte',
      'CooperativeGesturesHandler.MacHelpText': '⌘ + molette pour zoomer sur la carte',
      'CooperativeGesturesHandler.MobileHelpText': 'Deux doigts pour déplacer la carte',
    },
  });
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

  // Cadrage : toutes les étapes du pays visibles, sans zoomer trop près s'il n'y en a qu'une
  if (carte.points.length > 1) {
    const cadre = new LngLatBounds();
    carte.points.forEach((p) => cadre.extend([p.lng, p.lat]));
    map.fitBounds(cadre, { padding: 60, maxZoom: 10, duration: 0 });
  }

  map.on('load', () => {
    // Noms des lieux en français quand ils existent (« Japon », « Osaka »), sinon en alphabet latin, sinon en anglais
    for (const couche of map.getStyle().layers) {
      if (couche.type === 'symbol' && map.getLayoutProperty(couche.id, 'text-field')) {
        map.setLayoutProperty(couche.id, 'text-field', ['coalesce', ['get', 'name:fr'], ['get', 'name:latin'], ['get', 'name_en'], ['get', 'name']]);
      }
    }

    // Les trajets : lignes corail entre les étapes
    map.addSource('trajets', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: carte.liaisons.map((l) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: [l.depuis, l.vers] },
        })),
      },
    });
    map.addLayer({
      id: 'trajets',
      type: 'line',
      source: 'trajets',
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': CORAIL, 'line-width': 2.5, 'line-opacity': 0.85 },
    });
  });

  // L'icône du transport au milieu de chaque trajet
  for (const l of carte.liaisons) {
    const milieu: [number, number] = [(l.depuis[0] + l.vers[0]) / 2, (l.depuis[1] + l.vers[1]) / 2];
    new Marker({ element: creerIconeTrajet(l.transport) }).setLngLat(milieu).addTo(map);
  }

  // Les étapes, ajoutées en dernier pour passer au-dessus des icônes de trajet.
  // anchor 'left' : le point est sur la position, le nom s'écrit à sa droite.
  for (const p of carte.points) {
    new Marker({ element: creerRepere(p), anchor: 'left', offset: [-7, 0] }).setLngLat([p.lng, p.lat]).addTo(map);
  }
}
