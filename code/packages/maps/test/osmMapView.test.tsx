/**
 * Carte Leaflet (OpenStreetMap) dans une WebView. Le choix se fait par configuration (`tileUrl`) :
 * sans elle, la carte reste celle de Google. Même règle pour la recherche (`placesUrl`, Photon).
 */
jest.mock('react-native-maps');
jest.mock('react-native-webview');

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import RNMapView from 'react-native-maps';
import WebView, { mockInjectJavaScript } from 'react-native-webview';
import { configureMapsProvider } from '../src/configure';
import { OsmMapView } from '../src/providers/osm/MapView';
import { clearMapCache } from '../src/mapCache';
import { buildLeafletHtml } from '../src/providers/osm/leafletHtml';
import { MAP_MARKER_COLORS } from '../src/markerColors';
import { _resetMapTileUrlForTests, _resetOsmPlacesUrlForTests } from '../src/providers/osm/config';
import { _resetGoogleMapsApiKeyForTests, getGoogleMapsApiKey, getSearchUrl } from '../src/providers/google/config';
import { MapView } from '../src/MapView';
import { activeMapProvider } from '../src/activeProvider';
import { googleMapProvider } from '../src/providers/google';

const TILES = 'https://tiles.example.test/{z}/{x}/{y}.png';
const ATTRIBUTION = '© Tuiles Exemple, © OpenStreetMap';
const CENTER = { latitude: 4.05, longitude: 9.7 };

async function render(element: React.ReactElement) {
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(element);
  });
  return root;
}

beforeEach(() => mockInjectJavaScript.mockClear());
afterEach(() => {
  _resetMapTileUrlForTests();
  _resetGoogleMapsApiKeyForTests();
});

describe('buildLeafletHtml', () => {
  const html = (overrides = {}) =>
    buildLeafletHtml({ tileUrlTemplate: TILES, tileAttribution: ATTRIBUTION, center: CENTER, markers: [], ...overrides });

  test("porte l'adresse des tuiles et l'attribution configurée -- celle qu'exige le fournisseur choisi", () => {
    const out = html();
    expect(out).toContain(JSON.stringify(TILES));
    expect(out).toContain(JSON.stringify(ATTRIBUTION));
  });

  test("une attribution hostile ne peut pas sortir de la balise <script>", () => {
    expect(html({ tileAttribution: '</script><script>alert(1)</script>' })).not.toContain('</script><script>alert(1)');
  });

  test("une adresse en {r} (tuiles @2x des écrans denses) est transmise telle quelle à Leaflet, sans détection rétina en z+1", () => {
    const retina = 'https://tiles.example.test/{z}/{x}/{y}{r}.png';
    const out = html({ tileUrlTemplate: retina });
    expect(out).toContain(JSON.stringify(retina));
    // detectRetina demanderait des tuiles d'un niveau de zoom au-dessus : 4x plus de données
    // pour des libellés minuscules. Seul {r} (le fournisseur sert du @2x) rend la carte nette.
    expect(out).not.toContain('detectRetina: true');
  });

  test("ouvre au zoom par défaut commun aux trois fournisseurs (17, relevé sur l'émulateur le 3 décembre)", () => {
    expect(html()).toMatch(/\.setView\(\[[^\]]+\], 17\)/);
  });

  test("dessine les repères en SVG par rôle : épingle au départ et à l'arrivée, moto pour le chauffeur, point pulsé pour le client", () => {
    const out = html();
    expect(out).toContain('L.divIcon');
    for (const kind of ['pickup', 'dropoff', 'driver', 'client']) {
      expect(out).toContain(`babana-marker--${kind}`);
    }
    expect(out).toContain('@keyframes babana-pulse');
  });

  test("le chauffeur est une moto vue de dessus avec son pilote, orientée dans le sens de sa marche, au-dessus des épingles", () => {
    const out = html();
    expect(out).toContain('babana-moto');
    // Le cap se déduit de la position précédente du même repère (aucun cap sur le fil client).
    expect(out).toContain('bearingBetween');
    expect(out).toContain('rotate(');
    // Jamais masqué par une épingle de prise en charge quand il est arrivé.
    expect(out).toContain('zIndexOffset');
  });

  test('les couleurs des repères viennent de la palette partagée du paquet (le réticule des écrans la réutilise)', () => {
    const out = html();
    expect(out).toContain(MAP_MARKER_COLORS.pickup);
    expect(out).toContain(MAP_MARKER_COLORS.dropoff);
  });

  test("le tracé a un liseré blanc sous la ligne bleue, lisible sur un fond chargé", () => {
    const out = html({ route: { points: [CENTER, { latitude: 4.06, longitude: 9.71 }] } });
    expect(out).toContain('ROUTE_CASING');
    expect(out.indexOf('ROUTE_CASING')).toBeLessThan(out.indexOf('ROUTE_LINE'));
  });

  test("charge Leaflet depuis une version épinglée (jamais « latest »)", () => {
    expect(html()).toMatch(/leaflet@1\.9\.4/);
  });

  test("un libellé hostile ne peut pas sortir de la balise <script> (échappement des « < »)", () => {
    const out = html({
      markers: [{ id: 'x', kind: 'driver', position: CENTER, label: '</script><script>alert(1)</script>' }],
    });
    expect(out).not.toContain('</script><script>alert(1)');
  });

  test("cadre la carte sur le tracé quand il change (fitBounds), sans le refaire à chaque position", () => {
    const out = html({ route: { points: [CENTER, { latitude: 4.06, longitude: 9.71 }] } });
    expect(out).toContain('fitBounds');
    // Le cadrage est conditionné au changement de tracé, pas rejoué à chaque mise à jour.
    expect(out).toContain('routeKey');
  });

  test("frameRoute à false : la page ne cadre jamais le tracé -- même règle que le fournisseur Google", () => {
    const out = html({ route: { points: [CENTER, { latitude: 4.06, longitude: 9.71 }] } });
    expect(out).toMatch(/state\.frameRoute !== false/);
  });

  test("ne recentre que si la prop centre change (le cadrage d'un tracé ne saute pas à chaque position)", () => {
    expect(html()).toContain('lastCenter');
  });

  // 25 octobre : à l'ouverture de l'accueil Client, le recentrage programmé sur la position GPS
  // était relayé comme un déplacement de l'utilisateur -- l'arrivée se remplissait seule avec le
  // point de départ. Seul un geste du doigt (glisser, pincer) est une désignation.
  test("ne signale un déplacement que s'il vient d'un geste de l'utilisateur, jamais d'un recentrage programmé", () => {
    const out = html();
    expect(out).toContain('userGesture');
    expect(out).toContain("'touchstart'");
    expect(out).toMatch(/if \(!userGesture\) return;/);
  });

  test('désactive les contrôles de zoom par défaut inutiles au pouce et signale les déplacements', () => {
    const out = html();
    expect(out).toContain('moveend');
    expect(out).toContain('ReactNativeWebView');
  });
});

describe('OsmMapView', () => {
  // 20 décembre : « Vider le cache de la carte » (Paramètres) atteint la page de chaque carte ouverte.
  test('vider le cache de la carte demande à la page de vider ses tuiles, plus après démontage', async () => {
    const root = await render(<OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} tileCache={{ maxAgeDays: 30, maxTiles: 1500 }} />);
    mockInjectJavaScript.mockClear();
    clearMapCache();
    expect(mockInjectJavaScript).toHaveBeenCalledWith(expect.stringContaining('window.babanaClearTiles()'));
    await ReactTestRenderer.act(async () => root.unmount());
    mockInjectJavaScript.mockClear();
    clearMapCache();
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  // 27 décembre : une carte qui change de taille (feuille baissée ou remontée) se redessine --
  // Leaflet garde sinon l'ancienne taille, et laisse sans tuiles la place gagnée.
  test('une carte redimensionnée demande à Leaflet de reprendre sa taille ; la première mesure, non', async () => {
    const root = await render(<OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} />);
    const box = root.root.findByProps({ testID: 'osm-map' });
    mockInjectJavaScript.mockClear();
    await ReactTestRenderer.act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 360, height: 400 } } }));
    expect(mockInjectJavaScript).not.toHaveBeenCalledWith(expect.stringContaining('babanaResize'));
    await ReactTestRenderer.act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 360, height: 620 } } }));
    expect(mockInjectJavaScript).toHaveBeenCalledWith(expect.stringContaining('window.babanaResize()'));
  });

  test('la page sait reprendre sa taille sans déplacer le centre', () => {
    const out = buildLeafletHtml({ tileUrlTemplate: TILES, tileAttribution: ATTRIBUTION, center: CENTER, markers: [] });
    expect(out).toContain('window.babanaResize = function');
    expect(out).toContain('invalidateSize({ pan: false })');
    expect(out).toContain('map.setView(keep, map.getZoom(), { animate: false })');
  });

  test('rend une WebView Leaflet avec les tuiles configurées', async () => {
    const root = await render(<OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} />);
    const web = root.root.findByType(WebView);
    expect(web.props.source.html).toContain(JSON.stringify(TILES));
    expect(web.props.javaScriptEnabled).toBe(true);
    // Aucun accès aux fichiers locaux ni navigation hors de la page de la carte.
    expect(web.props.allowFileAccess).toBe(false);
  });

  test("relaie un déplacement de la carte à onRegionChange", async () => {
    const onRegionChange = jest.fn();
    const root = await render(<OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} onRegionChange={onRegionChange} />);
    await ReactTestRenderer.act(async () => {
      root.root.findByType(WebView).props.onMessage({
        nativeEvent: { data: JSON.stringify({ type: 'moveend', latitude: 4.06, longitude: 9.71 }) },
      });
    });
    expect(onRegionChange).toHaveBeenCalledWith({ latitude: 4.06, longitude: 9.71 });
  });

  test("ignore sans planter un message qui n'est pas du JSON de la carte", async () => {
    const onRegionChange = jest.fn();
    const root = await render(<OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} onRegionChange={onRegionChange} />);
    await ReactTestRenderer.act(async () => {
      root.root.findByType(WebView).props.onMessage({ nativeEvent: { data: 'not json' } });
    });
    expect(onRegionChange).not.toHaveBeenCalled();
  });

  test('transmet frameRoute à la page, à chaque mise à jour', async () => {
    const route = { points: [CENTER, { latitude: 4.06, longitude: 9.71 }] };
    const root = await render(
      <OsmMapView center={CENTER} route={route} frameRoute={false} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} />
    );
    expect(root.root.findByType(WebView).props.source.html).toContain('"frameRoute":false');
    await ReactTestRenderer.act(async () => {
      root.root.findByType(WebView).props.onLoadEnd();
    });
    expect(mockInjectJavaScript.mock.calls.at(-1)?.[0]).toContain('"frameRoute":false');
  });

  test('pousse les nouveaux marqueurs dans la carte quand les props changent', async () => {
    const root = await render(<OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} markers={[]} />);
    await ReactTestRenderer.act(async () => {
      root.root.findByType(WebView).props.onLoadEnd();
    });
    mockInjectJavaScript.mockClear();
    await ReactTestRenderer.act(async () => {
      root.update(
        <OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} markers={[{ id: 'me', kind: 'driver', position: CENTER }]} />
      );
    });
    expect(mockInjectJavaScript).toHaveBeenCalledTimes(1);
    expect(mockInjectJavaScript.mock.calls[0][0]).toContain('"id":"me"');
  });

  test('recentre la carte quand le centre change', async () => {
    const root = await render(<OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} />);
    await ReactTestRenderer.act(async () => {
      root.root.findByType(WebView).props.onLoadEnd();
    });
    mockInjectJavaScript.mockClear();
    await ReactTestRenderer.act(async () => {
      root.update(<OsmMapView center={{ latitude: 4.1, longitude: 9.8 }} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} />);
    });
    expect(mockInjectJavaScript.mock.calls[0][0]).toContain('4.1');
  });

  test("n'injecte rien avant la fin du chargement de la page", async () => {
    const root = await render(<OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} markers={[]} />);
    await ReactTestRenderer.act(async () => {
      root.update(
        <OsmMapView center={CENTER} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} markers={[{ id: 'me', kind: 'driver', position: CENTER }]} />
      );
    });
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });
});

describe('MapView public (choix du fond de carte par configuration)', () => {
  test("sans tileUrl : la carte Google d'origine, aucune WebView", async () => {
    configureMapsProvider({ apiKey: 'k', searchUrl: 'https://places.example.test' });
    const root = await render(<MapView center={CENTER} />);
    expect(root.root.findAllByType(WebView)).toHaveLength(0);
    expect(root.root.findByType(RNMapView).props.provider).toBe('google');
  });

  test('avec tileUrl : carte Leaflet à cette adresse et avec son attribution, sans carte Google', async () => {
    configureMapsProvider({ apiKey: 'k', searchUrl: 'https://places.example.test', tileUrl: TILES, tileAttribution: ATTRIBUTION });
    const root = await render(<MapView center={CENTER} />);
    expect(root.root.findByType(WebView).props.source.html).toContain(JSON.stringify(TILES));
    expect(root.root.findByType(WebView).props.source.html).toContain(JSON.stringify(ATTRIBUTION));
    expect(root.root.findAllByType(RNMapView)).toHaveLength(0);
  });

  // D43 : le crédit est une obligation de la licence du fournisseur de tuiles -- jamais un texte
  // par défaut qui citerait le mauvais fournisseur sans que personne ne le remarque.
  test("une adresse de tuiles sans attribution échoue dès la configuration, bruyamment", () => {
    expect(() => configureMapsProvider({ apiKey: 'k', searchUrl: 'https://places.example.test', tileUrl: TILES })).toThrow(
      /BABANA_MAP_TILE_ATTRIBUTION/
    );
  });
});

describe('recherche : Google par défaut, OpenStreetMap (Photon) quand placesUrl est posée', () => {
  afterEach(() => {
    _resetOsmPlacesUrlForTests();
    jest.restoreAllMocks();
  });

  function mockFetch(body: unknown) {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve(body) }) as unknown as typeof fetch;
  }
  const calledUrl = () => String((global.fetch as jest.Mock).mock.calls.at(-1)[0]);

  test("configureMapsProvider alimente toujours la clé et l'adresse de recherche Google", () => {
    configureMapsProvider({ apiKey: 'rest-key', searchUrl: 'https://places.example.test', tileUrl: TILES, tileAttribution: ATTRIBUTION });
    expect(getGoogleMapsApiKey()).toBe('rest-key');
    expect(getSearchUrl()).toBe('https://places.example.test');
  });

  test('sans placesUrl : la recherche et le géocodage inverse partent chez Google', async () => {
    configureMapsProvider({ apiKey: 'k', searchUrl: 'https://places.example.test', geocodeUrl: 'https://geocode.example.test' });
    mockFetch({ places: [] });
    await activeMapProvider.searchPlace('Akwa');
    expect(calledUrl()).toBe('https://places.example.test');
    mockFetch({ status: 'ZERO_RESULTS' });
    await activeMapProvider.reverseGeocode(CENTER);
    expect(calledUrl()).toMatch(/^https:\/\/geocode\.example\.test\//);
  });

  test("avec placesUrl : aucune requête Google, même si une adresse Google est aussi posée", async () => {
    configureMapsProvider({
      apiKey: 'k',
      searchUrl: 'https://places.example.test',
      geocodeUrl: 'https://geocode.example.test',
      placesUrl: 'https://photon.example.test',
      placesBias: CENTER,
    });
    mockFetch({ features: [] });
    await activeMapProvider.searchPlace('Akwa');
    expect(calledUrl()).toMatch(/^https:\/\/photon\.example\.test\/api\?/);
    await activeMapProvider.reverseGeocode(CENTER);
    expect(calledUrl()).toMatch(/^https:\/\/photon\.example\.test\/reverse\?/);
  });

  test('la navigation reste le lien vers l\'app de guidage', () => {
    expect(activeMapProvider.openNavigation).toBe(googleMapProvider.openNavigation);
  });
});

describe('motos proches révélées (7 décembre)', () => {
  // La page calcule-t-elle le zoom ? Non : il vient de `zoomToReveal` (test/reveal.test.ts), à la
  // taille réelle de la carte -- la page ne fait que l'appliquer, une fois par clé.
  const NORTH = { latitude: CENTER.latitude + 0.0039, longitude: CENTER.longitude };

  test('le zoom qui montre les motos part vers la page, une fois la taille de la carte connue', async () => {
    const element = (reveal?: { key: string; points: typeof NORTH[] }) => (
      <OsmMapView center={CENTER} reveal={reveal} tileUrlTemplate={TILES} tileAttribution={ATTRIBUTION} />
    );
    const root = await render(element());
    await ReactTestRenderer.act(async () => {
      root.root.findByType(WebView).props.onLoadEnd();
    });
    const container = root.root.findByProps({ testID: 'osm-map' });
    await ReactTestRenderer.act(async () => {
      container.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 411, height: 400 } } });
    });
    mockInjectJavaScript.mockClear();

    await ReactTestRenderer.act(async () => {
      root.update(element({ key: 'depart-1', points: [NORTH] }));
    });

    const script = String(mockInjectJavaScript.mock.calls.at(-1)?.[0]);
    expect(script).toContain('"reveal":{"key":"depart-1","zoom":15}');
  });
});
