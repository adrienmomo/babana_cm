/**
 * Motos proches révélées (7 décembre) : l'accueil Client ouvre au zoom 17 (~±250 m) alors que le
 * serveur cherche les motos à 3 km -- « 1 en ligne », aucune moto à l'écran. `zoomToReveal` donne
 * le zoom le plus serré (17 au plus) où tous les points tiennent autour d'un centre qui ne bouge
 * pas (le départ, sous le réticule), marges comprises.
 */
import { REVEAL_MARGINS, zoomToReveal } from '../src/reveal';

const START = { latitude: 4.0511, longitude: 9.7679 };
// La carte de l'accueil sur un téléphone de 411 dp de large : le bloc au-dessus de la feuille.
const VIEWPORT = { width: 411, height: 400 };

/** Décalage à l'écran, en dp, d'un point par rapport au centre -- calcul indépendant de celui du
 * code (mètres et résolution d'une tuile de 256 dp, pas les coordonnées de Mercator). */
function offsetDp(point: { latitude: number; longitude: number }, zoom: number) {
  const metersPerDp = (156_543.033_92 * Math.cos((START.latitude * Math.PI) / 180)) / 2 ** zoom;
  const northMeters = (point.latitude - START.latitude) * 111_320;
  const eastMeters = (point.longitude - START.longitude) * 111_320 * Math.cos((START.latitude * Math.PI) / 180);
  return { x: Math.abs(eastMeters) / metersPerDp, y: Math.abs(northMeters) / metersPerDp };
}

function visibleAt(points: { latitude: number; longitude: number }[], zoom: number) {
  return points.every((point) => {
    const { x, y } = offsetDp(point, zoom);
    return x <= VIEWPORT.width / 2 - REVEAL_MARGINS.horizontal && y <= VIEWPORT.height / 2 - REVEAL_MARGINS.vertical;
  });
}

test('une moto déjà dans la vue au zoom d’ouverture : 17, rien à élargir', () => {
  const near = { latitude: START.latitude + 0.0004, longitude: START.longitude }; // ~45 m
  expect(zoomToReveal(START, [near], VIEWPORT)).toBe(17);
});

test('une moto à 430 m au nord (le cas vu sur l’émulateur) : le zoom le plus serré où elle tient', () => {
  const north = { latitude: START.latitude + 0.0039, longitude: START.longitude };
  const zoom = zoomToReveal(START, [north], VIEWPORT)!;
  expect(zoom).toBe(15);
  expect(visibleAt([north], zoom)).toBe(true);
  expect(visibleAt([north], zoom + 1)).toBe(false);
});

test('la moto la plus lointaine décide, quel que soit l’axe', () => {
  const north = { latitude: START.latitude + 0.002, longitude: START.longitude };
  const farEast = { latitude: START.latitude, longitude: START.longitude + 0.012 }; // ~1,3 km
  const zoom = zoomToReveal(START, [north, farEast], VIEWPORT)!;
  expect(visibleAt([north, farEast], zoom)).toBe(true);
  expect(visibleAt([north, farEast], zoom + 1)).toBe(false);
  expect(zoom).toBeLessThan(zoomToReveal(START, [north], VIEWPORT)!);
});

test('au bord du rayon de recherche (3 km), un zoom de quartier élargi, jamais le monde', () => {
  const edge = { latitude: START.latitude - 0.027, longitude: START.longitude }; // ~3 km au sud
  const zoom = zoomToReveal(START, [edge], VIEWPORT)!;
  expect(visibleAt([edge], zoom)).toBe(true);
  expect(zoom).toBeGreaterThanOrEqual(12);
});

test('sans point, ou sans place une fois les marges retirées : rien à faire', () => {
  expect(zoomToReveal(START, [], VIEWPORT)).toBeNull();
  expect(zoomToReveal(START, [{ latitude: 4.06, longitude: 9.77 }], { width: 60, height: 150 })).toBeNull();
});
