/**
 * WebMapView (fournisseur web, L6-18) -- testé sans jsdom ni SDK réel (critère d'acceptation 4,
 * L6-01), avec un double de `google.maps.{Map,Marker,Polyline}` qui enregistre ses appels. Le
 * conteneur DOM lui-même est fourni par `createNodeMock` (react-test-renderer) : sans cette
 * option, un ref vers un composant hôte résout toujours à `null` en test, ce qui empêcherait
 * d'exercer la branche réelle (plutôt que le simple "ne lève pas" du fournisseur natif,
 * `test/MapView.test.tsx`, qui n'a pas ce problème -- react-native-maps rend un composant, pas un
 * noeud DOM).
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { WebMapView } from '../src/providers/web/MapView';
import { _resetGoogleMapsApiKeyForTests, configureGoogleMapsProvider } from '../src/providers/google/config';

class FakeMap {
  options: { center: { lat: number; lng: number } };
  listeners: Record<string, () => void> = {};
  constructor(_container: unknown, options: { center: { lat: number; lng: number } }) {
    this.options = options;
  }
  addListener(event: string, handler: () => void) {
    this.listeners[event] = handler;
    return { remove: jest.fn() };
  }
  getCenter() {
    return { lat: () => this.options.center.lat, lng: () => this.options.center.lng };
  }
  styles: unknown[] | null = null;
  setOptions(options: { styles: unknown[] | null }) {
    this.styles = options.styles;
  }
  // Caméra (7 décembre, motos proches révélées) : le zoom courant et la taille du conteneur.
  zoom = 17;
  zoomCalls: number[] = [];
  getZoom() {
    return this.zoom;
  }
  setZoom(zoom: number) {
    this.zoom = zoom;
    this.zoomCalls.push(zoom);
  }
  setCenter(center: { lat: number; lng: number }) {
    this.options.center = center;
  }
  getDiv() {
    return { clientWidth: 411, clientHeight: 400 };
  }
  // Feuille glissée (27 décembre) : les déplacements en pixels.
  pans: Array<[number, number]> = [];
  panBy(x: number, y: number) {
    this.pans.push([x, y]);
  }
}

class FakeMarker {
  options: unknown;
  setMap = jest.fn();
  setPosition = jest.fn();
  setTitle = jest.fn();
  constructor(options: unknown) {
    this.options = options;
  }
}

class FakePolyline {
  options: unknown;
  setMap = jest.fn();
  constructor(options: unknown) {
    this.options = options;
  }
}

function installFakeGoogleMaps(): { mapInstances: FakeMap[]; markerInstances: FakeMarker[]; polylineInstances: FakePolyline[] } {
  const mapInstances: FakeMap[] = [];
  const markerInstances: FakeMarker[] = [];
  const polylineInstances: FakePolyline[] = [];

  (global as unknown as { document: unknown }).document = {};
  (global as unknown as { window: unknown }).window = global;
  (global as unknown as { google: unknown }).google = {
    maps: {
      Map: class extends FakeMap {
        constructor(container: unknown, options: { center: { lat: number; lng: number } }) {
          super(container, options);
          mapInstances.push(this);
        }
      },
      Marker: class extends FakeMarker {
        constructor(options: unknown) {
          super(options);
          markerInstances.push(this);
        }
      },
      Polyline: class extends FakePolyline {
        constructor(options: unknown) {
          super(options);
          polylineInstances.push(this);
        }
      },
    },
  };

  return { mapInstances, markerInstances, polylineInstances };
}

function uninstallFakeGoogleMaps(): void {
  delete (global as unknown as { document?: unknown }).document;
  delete (global as unknown as { window?: unknown }).window;
  delete (global as unknown as { google?: unknown }).google;
}

describe('WebMapView (fournisseur web, L6-18)', () => {
  afterEach(() => {
    _resetGoogleMapsApiKeyForTests();
    uninstallFakeGoogleMaps();
  });

  it('construit une carte centrée sur la position initiale, avec un marqueur par entrée', async () => {
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    const { mapInstances, markerInstances } = installFakeGoogleMaps();

    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      root = ReactTestRenderer.create(
        <WebMapView
          center={{ latitude: 4.05, longitude: 9.7 }}
          markers={[
            { id: 'driver-1', kind: 'driver', position: { latitude: 4.051, longitude: 9.701 } },
          ]}
        />,
        { createNodeMock: () => ({}) }
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mapInstances).toHaveLength(1);
    expect(mapInstances[0]?.options.center).toEqual({ lat: 4.05, lng: 9.7 });
    expect(markerInstances).toHaveLength(1);
    expect(markerInstances[0]?.options).toMatchObject({ position: { lat: 4.051, lng: 9.701 } });

    ReactTestRenderer.act(() => { root.unmount(); });
  });

  it('15 novembre : thème sombre de l’app, la carte prend le style sombre de Google, et le quitte en clair', async () => {
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    const { mapInstances } = installFakeGoogleMaps();
    const center = { latitude: 4.05, longitude: 9.7 };

    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      root = ReactTestRenderer.create(<WebMapView center={center} appearance="dark" />, { createNodeMock: () => ({}) });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(Array.isArray(mapInstances[0]?.styles) && mapInstances[0]!.styles!.length > 0).toBe(true);

    await ReactTestRenderer.act(async () => {
      root.update(<WebMapView center={center} appearance="light" />);
    });
    expect(mapInstances[0]?.styles).toBeNull();

    ReactTestRenderer.act(() => { root.unmount(); });
  });

  it('rend une polyligne quand un tracé est fourni, la retire quand il disparaît', async () => {
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    const { polylineInstances } = installFakeGoogleMaps();

    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      root = ReactTestRenderer.create(
        <WebMapView
          center={{ latitude: 4.05, longitude: 9.7 }}
          route={{ points: [{ latitude: 4.05, longitude: 9.7 }, { latitude: 4.06, longitude: 9.71 }] }}
        />,
        { createNodeMock: () => ({}) }
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(polylineInstances).toHaveLength(1);
    const firstPolyline = polylineInstances[0];

    await ReactTestRenderer.act(async () => {
      root.update(<WebMapView center={{ latitude: 4.05, longitude: 9.7 }} />);
      await Promise.resolve();
    });

    expect(firstPolyline?.setMap).toHaveBeenCalledWith(null);

    ReactTestRenderer.act(() => { root.unmount(); });
  });

  it("ouvre au zoom par défaut commun aux trois fournisseurs (17)", async () => {
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    const { mapInstances } = installFakeGoogleMaps();

    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      root = ReactTestRenderer.create(
        <WebMapView center={{ latitude: 4.05, longitude: 9.7 }} />,
        { createNodeMock: () => ({}) }
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect((mapInstances[0]?.options as { zoom?: number } | undefined)?.zoom).toBe(17);

    ReactTestRenderer.act(() => { root.unmount(); });
  });

  it("ne recentre pas la carte quand `center` change après le montage (sémantique initialRegion)", async () => {
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    const { mapInstances } = installFakeGoogleMaps();

    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      root = ReactTestRenderer.create(
        <WebMapView center={{ latitude: 4.05, longitude: 9.7 }} />,
        { createNodeMock: () => ({}) }
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await ReactTestRenderer.act(async () => {
      root.update(<WebMapView center={{ latitude: 5.0, longitude: 10.0 }} />);
      await Promise.resolve();
    });

    // Un seul appel à `new google.maps.Map(...)`, jamais un second à cause du changement de prop.
    expect(mapInstances).toHaveLength(1);

    ReactTestRenderer.act(() => { root.unmount(); });
  });

  it("ne lève pas si la carte ne peut pas se charger (dégradation, pas d'écran d'erreur dans ce paquet)", async () => {
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    // Ni document ni window installés -- loadGoogleMaps() rejette, la promesse est absorbée.

    await ReactTestRenderer.act(async () => {
      ReactTestRenderer.create(<WebMapView center={{ latitude: 4.05, longitude: 9.7 }} />);
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('14 novembre -- la moto se déplace en glissant, sans être recréée à chaque position', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    const { markerInstances } = installFakeGoogleMaps();
    const driverAt = (latitude: number) => [{ id: 'driver-1', kind: 'driver' as const, position: { latitude, longitude: 9.7 } }];

    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      root = ReactTestRenderer.create(<WebMapView center={{ latitude: 4.05, longitude: 9.7 }} markers={driverAt(4.05)} />, {
        createNodeMock: () => ({}),
      });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(markerInstances).toHaveLength(1);

    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(3_000);
      root.update(<WebMapView center={{ latitude: 4.05, longitude: 9.7 }} markers={driverAt(4.051)} />);
    });
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(1_500);
    });

    expect(markerInstances).toHaveLength(1);
    const last = markerInstances[0]!.setPosition.mock.calls.at(-1)![0] as { lat: number };
    expect(last.lat).toBeCloseTo(4.0505, 4);

    ReactTestRenderer.act(() => {
      root.unmount();
    });
    jest.useRealTimers();
  });

  it('7 décembre : les motos proches révélées -- le cadrage s’élargit autour du départ, sans valoir désignation', async () => {
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    const { mapInstances } = installFakeGoogleMaps();
    const center = { latitude: 4.0511, longitude: 9.7679 };
    const north = { latitude: 4.055, longitude: 9.7679 };
    const onRegionChange = jest.fn();

    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      root = ReactTestRenderer.create(<WebMapView center={center} onRegionChange={onRegionChange} />, { createNodeMock: () => ({}) });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    const map = mapInstances[0]!;

    await ReactTestRenderer.act(async () => {
      root.update(<WebMapView center={center} onRegionChange={onRegionChange} reveal={{ key: 'depart-1', points: [north] }} />);
    });
    expect(map.zoomCalls).toEqual([15]);
    // Le « idle » qui suit ce cadrage programmé n'est pas un choix de l'utilisateur.
    map.listeners.idle?.();
    expect(onRegionChange).not.toHaveBeenCalled();
    // Le suivant, si : un geste réel.
    map.listeners.idle?.();
    expect(onRegionChange).toHaveBeenCalledTimes(1);

    // Même clé : rien ; carte déjà plus large : jamais resserrée.
    await ReactTestRenderer.act(async () => {
      root.update(<WebMapView center={center} onRegionChange={onRegionChange} reveal={{ key: 'depart-1', points: [north] }} />);
    });
    map.zoom = 13;
    await ReactTestRenderer.act(async () => {
      root.update(<WebMapView center={center} onRegionChange={onRegionChange} reveal={{ key: 'depart-2', points: [north] }} />);
    });
    expect(map.zoomCalls).toEqual([15]);

    ReactTestRenderer.act(() => { root.unmount(); });
  });

  // 27 décembre : le bas couvert par une feuille. La carte glisse de la moitié de l'écart, et
  // l'« idle » qui suit n'est pas relayé comme une désignation.
  it('une feuille qui monte ou descend fait glisser la carte, sans désignation', async () => {
    configureGoogleMapsProvider({ apiKey: 'test-maps-key' });
    const { mapInstances } = installFakeGoogleMaps();
    const onRegionChange = jest.fn();
    let root!: ReactTestRenderer.ReactTestRenderer;
    const view = (inset: number) => <WebMapView center={{ latitude: 4.05, longitude: 9.7 }} bottomInset={inset} onRegionChange={onRegionChange} />;
    await ReactTestRenderer.act(async () => {
      root = ReactTestRenderer.create(view(0), { createNodeMock: () => ({}) });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    const map = mapInstances[0]!;
    await ReactTestRenderer.act(async () => root.update(view(300)));
    expect(map.pans.at(-1)).toEqual([0, 150]);
    map.listeners.idle?.();
    expect(onRegionChange).not.toHaveBeenCalled();
    await ReactTestRenderer.act(async () => root.update(view(100)));
    expect(map.pans.at(-1)).toEqual([0, -100]);
    ReactTestRenderer.act(() => { root.unmount(); });
  });
});
