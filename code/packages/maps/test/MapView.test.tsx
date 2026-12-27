/**
 * Test de rendu du fournisseur Google -- le seul test du paquet qui charge un double de
 * `react-native-maps` (`../__mocks__/react-native-maps.tsx`), activé explicitement ci-dessous.
 * Ni `navigation.ts`, ni `places.ts`, ni le fournisseur vide n'en ont besoin (critère
 * d'acceptation 4, L6-01).
 *
 * Depuis le 6 novembre, le fournisseur Google natif doit se comporter comme la carte Leaflet
 * (`providers/osm/leafletHtml.ts`) : ces comportements n'avaient été corrigés que là, et les apps
 * les ont tous perdus dès qu'une vraie clé Google a remplacé les tuiles OpenStreetMap.
 */
jest.mock('react-native-maps');
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import RNMapView, { Marker, Polyline, __camera, __markerMounts } from 'react-native-maps';
import { GoogleMapView } from '../src/providers/google/MapView';
import { MAP_MARKER_COLORS, MAP_MARKER_INACTIVE_COLOR } from '../src/markerColors';
import type { MapViewProps } from '../src/types';

const DOUALA = { latitude: 4.05, longitude: 9.7 };

// Démontées après chaque test : un repère arme un minuteur (fin du retraçage de sa vue).
const mounted: ReactTestRenderer.ReactTestRenderer[] = [];

async function render(props: MapViewProps) {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<GoogleMapView {...props} />);
  });
  mounted.push(renderer);
  return {
    renderer,
    rerender: async (next: MapViewProps) => {
      await ReactTestRenderer.act(() => {
        renderer.update(<GoogleMapView {...next} />);
      });
    },
  };
}

beforeEach(() => {
  __camera.animateCamera.mockClear();
  __camera.fitToCoordinates.mockClear();
  __camera.getCamera.mockClear();
  __camera.getCamera.mockResolvedValue({ zoom: 17 });
});

afterEach(async () => {
  await ReactTestRenderer.act(() => {
    mounted.splice(0).forEach((renderer) => renderer.unmount());
  });
});

test('rend une carte centrée avec ses marqueurs sans lever d\'erreur', async () => {
  await render({
    center: DOUALA,
    markers: [{ id: 'driver-1', kind: 'driver', position: { latitude: 4.051, longitude: 9.701 } }],
  });
});

test("ouvre au zoom par défaut commun aux trois fournisseurs (17), centré, sans région en degrés", async () => {
  const { renderer } = await render({ center: DOUALA });
  const props = renderer.root.findByType(RNMapView).props;
  expect(props.initialCamera).toEqual({ center: DOUALA, zoom: 17, heading: 0, pitch: 0 });
  expect(props.initialRegion).toBeUndefined();
});

describe('suivi du cap en course (3 décembre)', () => {
  const EAST = { latitude: DOUALA.latitude, longitude: DOUALA.longitude + 0.001 };
  const FURTHER_EAST = { latitude: DOUALA.latitude, longitude: DOUALA.longitude + 0.002 };

  test('la caméra tourne : le sens de la marche passe en haut', async () => {
    const { rerender } = await render({ center: DOUALA, followHeading: true });
    __camera.animateCamera.mockClear();
    await rerender({ center: EAST, followHeading: true });
    const [camera] = __camera.animateCamera.mock.calls.at(-1) as [{ center: unknown; heading?: number }];
    expect(camera.center).toEqual(EAST);
    expect(camera.heading).toBeCloseTo(90, 0);
  });

  test('hors course, la caméra revient au nord', async () => {
    const { rerender } = await render({ center: DOUALA, followHeading: true });
    await rerender({ center: EAST, followHeading: true });
    __camera.animateCamera.mockClear();
    await rerender({ center: FURTHER_EAST, followHeading: false });
    const [camera] = __camera.animateCamera.mock.calls.at(-1) as [{ heading?: number }];
    expect(camera.heading).toBe(0);
  });

  test("la carte tourne au sens de marche de la moto, pas au bruit des centres : immobile sur une route droite (4 décembre)", async () => {
    // Route droite au cap 47°, relevés bruités de part et d'autre de la chaussée.
    const across = (meters: number) => ({ latitude: DOUALA.latitude - meters * 0.0000064, longitude: DOUALA.longitude + meters * 0.0000066 });
    const at = (step: number, noise: number): MapViewProps => {
      const center = { latitude: DOUALA.latitude + step * 0.00006 + across(noise).latitude - DOUALA.latitude, longitude: DOUALA.longitude + step * 0.000064 + across(noise).longitude - DOUALA.longitude };
      return { center, followHeading: true, markers: [{ id: 'me', kind: 'driver', position: center, bearing: 47 }] };
    };
    const { rerender } = await render(at(0, 0));
    __camera.animateCamera.mockClear();
    for (const [step, noise] of [[1, 12], [2, -10], [3, 14], [4, -13], [5, 9]] as const) await rerender(at(step, noise));
    const headings = __camera.animateCamera.mock.calls.map(([camera]) => (camera as { heading?: number }).heading);
    expect(headings.length).toBeGreaterThan(0);
    expect(new Set(headings)).toEqual(new Set([47]));
  });

  test('au virage, la carte suit le nouveau sens de marche, même sans nouveau centre', async () => {
    const props = (bearing: number): MapViewProps => ({ center: DOUALA, followHeading: true, markers: [{ id: 'me', kind: 'driver', position: DOUALA, bearing }] });
    const { rerender } = await render(props(47));
    __camera.animateCamera.mockClear();
    await rerender(props(137));
    expect((__camera.animateCamera.mock.calls.at(-1)![0] as { heading?: number }).heading).toBe(137);
  });

  test('sans suivi du cap, la caméra ne touche jamais au cap', async () => {
    const { rerender } = await render({ center: DOUALA });
    __camera.animateCamera.mockClear();
    await rerender({ center: EAST });
    const [camera] = __camera.animateCamera.mock.calls.at(-1) as [{ heading?: number }];
    expect(camera.heading).toBeUndefined();
  });
});

describe('seul un geste du doigt est une désignation (parité b74dcde)', () => {
  // Sans cela, l'ouverture de l'accueil Client, ou tout recentrage programmé, remplissait l'arrivée
  // avec le point sous le repère -- constaté le 6 novembre : « Marché Sandaga » redevenu
  // « vers 3Q29+C5R » au retour du devis.
  test.each([
    ['un déplacement programmé', { isGesture: false }],
    ['un déplacement sans détail', undefined],
  ])('%s n\'est jamais relayé', async (_label, details) => {
    const onRegionChange = jest.fn();
    const { renderer } = await render({ center: DOUALA, onRegionChange });
    await ReactTestRenderer.act(() => {
      renderer.root.findByType(RNMapView).props.onRegionChangeComplete(
        { latitude: 4.06, longitude: 9.71, latitudeDelta: 0.01, longitudeDelta: 0.01 },
        details
      );
    });
    expect(onRegionChange).not.toHaveBeenCalled();
  });

  test('un geste est relayé avec le centre atteint', async () => {
    const onRegionChange = jest.fn();
    const { renderer } = await render({ center: DOUALA, onRegionChange });
    await ReactTestRenderer.act(() => {
      renderer.root.findByType(RNMapView).props.onRegionChangeComplete(
        { latitude: 4.06, longitude: 9.71, latitudeDelta: 0.01, longitudeDelta: 0.01 },
        { isGesture: true }
      );
    });
    expect(onRegionChange).toHaveBeenCalledWith({ latitude: 4.06, longitude: 9.71 });
  });
});

describe('la carte suit le centre', () => {
  test('un nouveau centre déplace la caméra, sans changer le zoom', async () => {
    const { rerender } = await render({ center: DOUALA });
    expect(__camera.animateCamera).not.toHaveBeenCalled();
    await rerender({ center: { latitude: 4.052, longitude: 9.703 } });
    expect(__camera.animateCamera).toHaveBeenCalledTimes(1);
    const [camera] = __camera.animateCamera.mock.calls[0];
    expect(camera).toEqual({ center: { latitude: 4.052, longitude: 9.703 } });
  });

  test('un centre identique à un mètre près ne déplace rien', async () => {
    const { rerender } = await render({ center: DOUALA });
    await rerender({ center: { latitude: 4.050001, longitude: 9.700001 } });
    expect(__camera.animateCamera).not.toHaveBeenCalled();
  });
});

describe('carte du chauffeur (28 novembre)', () => {
  test('la carte ne tourne jamais : le nord reste en haut', async () => {
    const { renderer } = await render({ center: DOUALA });
    expect(renderer.root.findByType(RNMapView).props.rotateEnabled).toBe(false);
  });

  test('un nouveau signal de recentrage ramène la caméra sur le centre, même inchangé', async () => {
    const { rerender } = await render({ center: DOUALA, recenterSignal: 0 });
    await rerender({ center: DOUALA, recenterSignal: 0 });
    expect(__camera.animateCamera).not.toHaveBeenCalled();
    await rerender({ center: DOUALA, recenterSignal: 1 });
    expect(__camera.animateCamera).toHaveBeenCalledTimes(1);
    expect(__camera.animateCamera.mock.calls[0][0]).toEqual({ center: DOUALA });
  });
});

describe('itinéraire', () => {
  const route = {
    points: [
      { latitude: 4.0436, longitude: 9.6935 },
      { latitude: 4.05, longitude: 9.698 },
      { latitude: 4.0615, longitude: 9.7025 },
    ],
  };

  test('un nouvel itinéraire est cadré en entier, une seule fois', async () => {
    const { rerender } = await render({ center: DOUALA, route });
    expect(__camera.fitToCoordinates).toHaveBeenCalledTimes(1);
    expect(__camera.fitToCoordinates.mock.calls[0][0]).toEqual(route.points);
    // Même tracé, le chauffeur avance : la carte le suit, sans recadrer.
    await rerender({ center: { latitude: 4.046, longitude: 9.695 }, route });
    expect(__camera.fitToCoordinates).toHaveBeenCalledTimes(1);
    expect(__camera.animateCamera).toHaveBeenCalledTimes(1);
  });

  test('frameRoute={false} : jamais de cadrage, la carte suit seulement le centre', async () => {
    // Carte du chauffeur (demande du 6 novembre) : son itinéraire est recalculé dès qu'il s'en
    // écarte, et chaque recadrage le rejetait au bord de l'écran.
    const { rerender } = await render({ center: DOUALA, route, frameRoute: false });
    expect(__camera.fitToCoordinates).not.toHaveBeenCalled();
    const rerouted = { points: [{ latitude: 4.046, longitude: 9.695 }, ...route.points.slice(1)] };
    await rerender({ center: { latitude: 4.046, longitude: 9.695 }, route: rerouted, frameRoute: false });
    expect(__camera.fitToCoordinates).not.toHaveBeenCalled();
    expect(__camera.animateCamera).toHaveBeenCalledTimes(1);
    expect(__camera.animateCamera.mock.calls[0][0]).toEqual({ center: { latitude: 4.046, longitude: 9.695 } });
  });

  test('tracé blanc dessous, ligne bleue dessus -- comme Leaflet', async () => {
    const { renderer } = await render({ center: DOUALA, route });
    const lines = renderer.root.findAllByType(Polyline).map((line) => line.props);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ strokeColor: '#ffffff', strokeWidth: 9 });
    expect(lines[1]).toMatchObject({ strokeColor: '#3E7BFA', strokeWidth: 5 });
    expect(lines[1].zIndex).toBeGreaterThan(lines[0].zIndex);
  });
});

describe('repères dessinés par rôle (parité 3f9a235)', () => {
  test('11 décembre : la moto d’un chauffeur hors ligne garde sa forme, en gris, et reprend sa couleur en ligne', async () => {
    const offline = { id: 'me', kind: 'driver' as const, position: DOUALA, inactive: true };
    const { renderer, rerender } = await render({ center: DOUALA, markers: [offline] });
    const bodyStyle = () => JSON.stringify(renderer.root.findByProps({ testID: 'babana-marker-driver' }).props.style);
    expect(bodyStyle()).toContain(MAP_MARKER_INACTIVE_COLOR);
    expect(bodyStyle()).not.toContain(MAP_MARKER_COLORS.driver);

    await rerender({ center: DOUALA, markers: [{ ...offline, inactive: false }] });
    expect(bodyStyle()).toContain(MAP_MARKER_COLORS.driver);
  });

  test('épingle au départ et à l\'arrivée, moto pour le chauffeur, point pour le client', async () => {
    const { renderer } = await render({
      center: DOUALA,
      markers: [
        { id: 'p', kind: 'pickup', position: { latitude: 4.0436, longitude: 9.6935 } },
        { id: 'd', kind: 'dropoff', position: { latitude: 4.0615, longitude: 9.7025 } },
        { id: 'me', kind: 'driver', position: DOUALA },
        { id: 'c', kind: 'client', position: { latitude: 4.044, longitude: 9.694 } },
      ],
    });
    for (const kind of ['pickup', 'dropoff', 'driver', 'client'] as const) {
      const body = renderer.root.findByProps({ testID: `babana-marker-${kind}` });
      expect(body.props.accessibilityLabel).toBeUndefined();
      expect(JSON.stringify(body.props.style)).toContain(MAP_MARKER_COLORS[kind]);
    }
    const byId = Object.fromEntries(renderer.root.findAllByType(Marker).map((m) => [m.props.identifier, m.props]));
    // Pointe de l'épingle sur le lieu ; moto centrée sur sa position.
    expect(byId.p.anchor).toEqual({ x: 0.5, y: 1 });
    expect(byId.me.anchor).toEqual({ x: 0.5, y: 0.5 });
    // Le chauffeur passe au-dessus des épingles : arrivé, il est exactement sur la prise en charge.
    expect(byId.me.zIndex).toBeGreaterThan(byId.p.zIndex);
  });

  test('la moto s\'oriente dans le sens du déplacement', async () => {
    const driverAt = (position: { latitude: number; longitude: number }): MapViewProps => ({
      center: DOUALA,
      markers: [{ id: 'me', kind: 'driver', position }],
    });
    const { renderer, rerender } = await render(driverAt(DOUALA));
    const rotation = () => renderer.root.findAllByType(Marker)[0].props.rotation;
    expect(rotation()).toBe(0);
    // Vers l'est.
    await rerender(driverAt({ latitude: 4.05, longitude: 9.701 }));
    expect(rotation()).toBeCloseTo(90, 0);
    // Un relevé immobile (bruit GPS) garde le dernier cap.
    await rerender(driverAt({ latitude: 4.050001, longitude: 9.701001 }));
    expect(rotation()).toBeCloseTo(90, 0);
  });

  test("la moto pointe son sens de marche à l'écran, carte tournée ou non -- sans compter sur `flat` (ignoré par Android, 4 décembre)", async () => {
    const moto = (followHeading: boolean): MapViewProps => ({ center: DOUALA, followHeading, markers: [{ id: 'me', kind: 'driver', position: DOUALA, bearing: 47 }] });
    const { renderer, rerender } = await render(moto(false));
    const props = () => renderer.root.findAllByType(Marker)[0].props;
    // Carte au nord : la moto est tournée de son cap.
    expect(props().rotation).toBe(47);
    expect(props().flat).toBe(false);
    // Carte tournée au même cap : la moto pointe droit vers le haut de l'écran, le long de la route.
    await rerender(moto(true));
    expect(props().rotation).toBe(0);
  });

  test('un cap posé sur le repère (parallèle à la route, roadSnap.ts) prime sur le déplacement', async () => {
    const { renderer, rerender } = await render({ center: DOUALA, markers: [{ id: 'me', kind: 'driver', position: DOUALA, bearing: 180 }] });
    const rotation = () => renderer.root.findAllByType(Marker)[0].props.rotation;
    expect(rotation()).toBe(180);
    // Un déplacement vers l'est ne fait pas pointer la moto vers l'est si la route va au sud.
    await rerender({ center: DOUALA, markers: [{ id: 'me', kind: 'driver', position: { latitude: 4.05, longitude: 9.701 }, bearing: 180 }] });
    expect(rotation()).toBe(180);
  });

  test("un nouveau cap recrée le repère natif : Android (nouvelle architecture) ne lit la rotation qu'à sa création", async () => {
    const at = (longitude: number, bearing: number): MapViewProps => ({
      center: DOUALA,
      markers: [{ id: 'me', kind: 'driver', position: { latitude: 4.05, longitude }, bearing }],
    });
    __markerMounts.mockClear();
    const { renderer, rerender } = await render(at(9.7, 90));
    expect(__markerMounts).toHaveBeenCalledTimes(1);
    // Même cap, position nouvelle : le repère est déplacé, pas recréé.
    await rerender(at(9.7001, 90));
    expect(__markerMounts).toHaveBeenCalledTimes(1);
    // La moto tourne au carrefour : seul un repère neuf porte le nouveau cap à l'écran.
    await rerender(at(9.7002, 180));
    expect(__markerMounts).toHaveBeenCalledTimes(2);
    expect(renderer.root.findAllByType(Marker)).toHaveLength(1);
    expect(renderer.root.findAllByType(Marker)[0].props.rotation).toBe(180);
  });
});

describe('motos proches révélées (7 décembre)', () => {
  // L'accueil Client ouvre au zoom 17 (~±250 m) ; le serveur cherche les motos à 3 km. Une moto à
  // 430 m au nord était comptée (« 1 en ligne ») sans jamais être dessinée à l'écran.
  const NORTH = { latitude: DOUALA.latitude + 0.0039, longitude: DOUALA.longitude };
  const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 411, height: 400 } } };

  async function settle() {
    await ReactTestRenderer.act(async () => {
      await Promise.resolve();
    });
  }

  function zoomCalls() {
    return __camera.animateCamera.mock.calls.filter(([camera]) => (camera as { zoom?: number }).zoom !== undefined);
  }

  test('élargit le cadrage juste assez pour la moto, sans déplacer le centre (le départ)', async () => {
    const { renderer, rerender } = await render({ center: DOUALA });
    await ReactTestRenderer.act(() => renderer.root.findByType(RNMapView).props.onLayout(layout));
    await rerender({ center: DOUALA, reveal: { key: 'depart-1', points: [NORTH] } });
    await settle();
    expect(zoomCalls()).toHaveLength(1);
    expect(zoomCalls()[0]![0]).toEqual({ center: DOUALA, zoom: 15 });
  });

  test('une fois par clé, jamais vers un zoom plus serré, jamais pendant un toucher', async () => {
    const { renderer, rerender } = await render({ center: DOUALA });
    const map = () => renderer.root.findByType(RNMapView).props;
    await ReactTestRenderer.act(() => map().onLayout(layout));

    await rerender({ center: DOUALA, reveal: { key: 'depart-1', points: [NORTH] } });
    await settle();
    await rerender({ center: DOUALA, reveal: { key: 'depart-1', points: [NORTH] } });
    await settle();
    expect(zoomCalls()).toHaveLength(1);

    __camera.getCamera.mockResolvedValue({ zoom: 14 });
    await rerender({ center: DOUALA, reveal: { key: 'depart-2', points: [NORTH] } });
    await settle();
    expect(zoomCalls()).toHaveLength(1);

    __camera.getCamera.mockResolvedValue({ zoom: 17 });
    await ReactTestRenderer.act(() => map().onTouchStart());
    await rerender({ center: DOUALA, reveal: { key: 'depart-3', points: [NORTH] } });
    await settle();
    expect(zoomCalls()).toHaveLength(1);
  });

  test('une moto déjà visible : rien ne bouge', async () => {
    const { renderer, rerender } = await render({ center: DOUALA });
    await ReactTestRenderer.act(() => renderer.root.findByType(RNMapView).props.onLayout(layout));
    const near = { latitude: DOUALA.latitude + 0.0004, longitude: DOUALA.longitude };
    await rerender({ center: DOUALA, reveal: { key: 'depart-1', points: [near] } });
    await settle();
    expect(zoomCalls()).toHaveLength(0);
  });
});

// 27 décembre : le bas couvert par une feuille -- Google centre et cadre au-dessus (rembourrage
// de la carte), et les motos révélées se montrent dans la partie visible.
describe('bas couvert par une feuille (27 décembre)', () => {
  test('la hauteur couverte devient le rembourrage bas de la carte ; sans feuille, zéro', async () => {
    const { renderer } = await render({ center: DOUALA, bottomInset: 320 });
    expect(renderer.root.findByType(RNMapView).props.mapPadding).toEqual({ top: 0, right: 0, bottom: 320, left: 0 });
    const plain = await render({ center: DOUALA });
    expect(plain.renderer.root.findByType(RNMapView).props.mapPadding).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });
});
