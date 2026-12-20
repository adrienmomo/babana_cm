import vm from 'node:vm';
import { buildLeafletHtml } from '../src/providers/osm/leafletHtml';
import { tileCacheScript } from '../src/providers/osm/tileCache';

// 18 décembre : la carte ne retélécharge plus ses tuiles à chaque ouverture. Les serveurs
// d'OpenStreetMap livrent souvent une tuile déjà plus vieille que sa propre durée de vie (`age`
// au-delà de `max-age`) : le cache HTTP de la WebView la redemandait à chaque lancement (7 tuiles
// sur un seul lancement, constaté sur émulateur). La page garde désormais ses tuiles elle-même.
// Le script est exécuté tel quel, contre un magasin et un réseau imités.

const DAY = 24 * 60 * 60 * 1000;
const URL_A = 'https://tiles.example/17/1/1.png';

type Entry = { blob: string; savedAt: number };

function loaderFor(options: { store?: Map<string, Entry>; network?: (url: string) => Promise<string>; now?: number; maxTiles?: number }) {
  const context = vm.createContext({});
  vm.runInContext(tileCacheScript(), context);
  const store = options.store ?? new Map<string, Entry>();
  const trims: number[] = [];
  const fakeStore = {
    get: (url: string) => Promise.resolve(store.get(url)),
    put: (url: string, blob: string, savedAt: number) => {
      store.set(url, { blob, savedAt });
      return Promise.resolve();
    },
    trim: (max: number) => {
      trims.push(max);
      return Promise.resolve();
    },
  };
  const fetched: string[] = [];
  const network = options.network ?? ((url: string) => Promise.resolve(`réseau:${url}`));
  const fetchImpl = (url: string) => {
    fetched.push(url);
    return network(url).then((body) => ({ ok: true, status: 200, blob: () => Promise.resolve(body) }));
  };
  const now = () => options.now ?? 100 * DAY;
  const load = (context as { babanaTileLoader: Function }).babanaTileLoader(fakeStore, fetchImpl, now, 30 * DAY, options.maxTiles ?? 1500);
  return { load: load as (url: string) => Promise<string>, store, fetched, trims };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('cache des tuiles de la carte OpenStreetMap', () => {
  it('une tuile déjà gardée et encore valable ne repart pas sur le réseau', async () => {
    const { load, fetched } = loaderFor({ store: new Map([[URL_A, { blob: 'gardée', savedAt: 90 * DAY }]]) });

    await expect(load(URL_A)).resolves.toBe('gardée');
    expect(fetched).toEqual([]);
  });

  it('une tuile absente est téléchargée, puis gardée pour la prochaine ouverture', async () => {
    const { load, fetched, store } = loaderFor({});

    await expect(load(URL_A)).resolves.toBe(`réseau:${URL_A}`);
    await flush();
    expect(fetched).toEqual([URL_A]);
    expect(store.get(URL_A)).toEqual({ blob: `réseau:${URL_A}`, savedAt: 100 * DAY });
  });

  it('une tuile trop ancienne est retéléchargée', async () => {
    const { load, fetched } = loaderFor({ store: new Map([[URL_A, { blob: 'ancienne', savedAt: 60 * DAY }]]) });

    await expect(load(URL_A)).resolves.toBe(`réseau:${URL_A}`);
    expect(fetched).toEqual([URL_A]);
  });

  it('sans réseau, une tuile trop ancienne vaut mieux qu’un trou dans la carte', async () => {
    const { load } = loaderFor({
      store: new Map([[URL_A, { blob: 'ancienne', savedAt: 60 * DAY }]]),
      network: () => Promise.reject(new Error('hors ligne')),
    });

    await expect(load(URL_A)).resolves.toBe('ancienne');
  });

  it('sans réseau ni tuile gardée, l’échec remonte (la page retombe sur l’adresse de la tuile)', async () => {
    const { load } = loaderFor({ network: () => Promise.reject(new Error('hors ligne')) });

    await expect(load(URL_A)).rejects.toThrow('hors ligne');
  });

  it('le nombre de tuiles gardées est plafonné', async () => {
    const { load, trims } = loaderFor({ maxTiles: 1500 });

    await load(URL_A);
    await flush();
    expect(trims).toEqual([1500]);
  });
});

describe('page Leaflet et cache des tuiles', () => {
  const base = { tileUrlTemplate: 'https://tiles.example/{z}/{x}/{y}.png', tileAttribution: '© OSM', center: { latitude: 4.05, longitude: 9.7 }, markers: [] };

  it('la page charge ses tuiles par le cache quand il est configuré', () => {
    const html = buildLeafletHtml({ ...base, tileCache: { maxAgeDays: 30, maxTiles: 1500 } });
    expect(html).toContain('babanaTileLoader');
    expect(html).toContain('tileLayer.createTile');
    expect(html).toContain(String(30 * DAY));
  });

  // Trouvé sur émulateur : la page déclare plus bas un autre `layer` (les repères) ; avec `var`, il
  // écrasait la couche de tuiles et chaque tuile levait « getTileUrl is not a function ». La page
  // est donc exécutée telle quelle ici, contre une imitation de Leaflet.
  it('la tuile créée par la page passe par le cache, avec l’adresse de la couche de tuiles', async () => {
    const html = buildLeafletHtml({ ...base, tileCache: { maxAgeDays: 30, maxTiles: 1500 } });
    const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g)).map((m) => m[1]);
    const asked: string[] = [];
    const tileLayer: Record<string, unknown> = {
      getTileUrl: (coords: { z: number; x: number; y: number }) => `https://tiles.example/${coords.z}/${coords.x}/${coords.y}.png`,
      addTo: () => tileLayer,
    };
    const map = {
      setView: () => map,
      attributionControl: { setPrefix: () => undefined },
      getContainer: () => ({ addEventListener: () => undefined }),
      on: () => undefined,
      getZoom: () => 15,
      getCenter: () => ({ lat: 0, lng: 0 }),
    };
    const group = { addTo: () => group, clearLayers: () => undefined, removeLayer: () => undefined };
    const img = { alt: '', src: '', setAttribute: () => undefined, onload: null as null | (() => void) };
    const context = vm.createContext({
      L: { map: () => map, tileLayer: () => tileLayer, layerGroup: () => group, divIcon: (o: unknown) => o },
      document: { createElement: () => img, documentElement: { classList: { add: () => undefined, remove: () => undefined } } },
      window: {
        indexedDB: {},
        fetch: () => Promise.reject(new Error('hors ligne')),
        URL: { createObjectURL: () => 'blob:x' },
        addEventListener: () => undefined,
      },
      URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined },
      Date,
      Promise,
      setTimeout,
      requestAnimationFrame: () => 0,
    });
    vm.runInContext(scripts[0], context);
    (context as { babanaIdbStore: Function }).babanaIdbStore = () => ({
      get: (url: string) => {
        asked.push(url);
        return Promise.resolve(undefined);
      },
      put: () => Promise.resolve(),
      trim: () => Promise.resolve(),
    });
    vm.runInContext(scripts[1], context);

    const createTile = tileLayer.createTile as (coords: unknown, done: () => void) => unknown;
    expect(typeof createTile).toBe('function');
    createTile({ z: 17, x: 2, y: 3 }, () => undefined);
    await flush();
    expect(asked).toEqual(['https://tiles.example/17/2/3.png']);
    // Ni cache ni réseau : la tuile part par son adresse, comme avant.
    expect(img.src).toBe('https://tiles.example/17/2/3.png');
  });

  it('sans réglage de cache, la page laisse Leaflet charger ses tuiles comme avant', () => {
    const html = buildLeafletHtml(base);
    expect(html).not.toContain('tileLayer.createTile');
  });
});

// 20 décembre : « Vider le cache de la carte » (Paramètres). La page expose de quoi vider son
// magasin, et le magasin réel sait se vider.
describe('vider le cache des tuiles', () => {
  it('le magasin réel sait se vider', () => {
    expect(tileCacheScript()).toMatch(/clear: function \(\) \{\s*return run\('readwrite', function \(tiles\) \{ tiles\.clear\(\); \}\);/);
  });

  it('la page expose babanaClearTiles, qui vide le magasin de tuiles', () => {
    const html = buildLeafletHtml({
      tileUrlTemplate: 'https://tiles.example/{z}/{x}/{y}.png',
      tileAttribution: '© OSM',
      center: { latitude: 4.05, longitude: 9.7 },
      markers: [],
      tileCache: { maxAgeDays: 30, maxTiles: 1500 },
    });
    expect(html).toContain('window.babanaClearTiles = function () {');
    expect(html).toContain('tileStore.clear()');
  });
});
