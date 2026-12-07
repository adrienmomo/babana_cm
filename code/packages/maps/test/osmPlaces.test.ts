/**
 * Recherche de lieu et géocodage inverse OpenStreetMap (Photon, 6 décembre, version 3 des apps) --
 * `fetch` est mocké, aucun appel réseau réel. Réponses reprises de photon.komoot.io.
 */
import { setOsmPlacesUrl, _resetOsmPlacesUrlForTests } from '../src/providers/osm/config';
import { reverseGeocode, searchPlace } from '../src/providers/osm/places';

const PHOTON_URL = 'https://photon.example';
const DOUALA = { latitude: 4.0511, longitude: 9.7679 };

function mockFetchOnce(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: () => Promise.resolve(body),
  }) as unknown as typeof fetch;
}

function lastUrl(): URL {
  const [url] = (global.fetch as jest.Mock).mock.calls.at(-1) as [string];
  return new URL(url);
}

function feature(properties: Record<string, string>, lon = 9.7, lat = 4.05) {
  return { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties };
}

describe('searchPlace / reverseGeocode (OpenStreetMap, Photon)', () => {
  afterEach(() => {
    _resetOsmPlacesUrlForTests();
    jest.restoreAllMocks();
  });

  it('exige une adresse configurée, sans repli vers un service public (D43)', async () => {
    mockFetchOnce({ features: [] });

    await expect(searchPlace('Akwa')).rejects.toThrow(/placesUrl/);
    await expect(reverseGeocode(DOUALA)).rejects.toThrow(/placesUrl/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('interroge /api en français, rapproché du point de biais', async () => {
    setOsmPlacesUrl(`${PHOTON_URL}/`, DOUALA);
    mockFetchOnce({ features: [] });

    await searchPlace('marché central');

    const url = lastUrl();
    expect(`${url.origin}${url.pathname}`).toBe(`${PHOTON_URL}/api`);
    expect(url.searchParams.get('q')).toBe('marché central');
    expect(url.searchParams.get('lang')).toBe('fr');
    expect(url.searchParams.get('lat')).toBe('4.0511');
    expect(url.searchParams.get('lon')).toBe('9.7679');
  });

  it('sans point de biais, ne pose ni lat ni lon', async () => {
    setOsmPlacesUrl(PHOTON_URL);
    mockFetchOnce({ features: [] });

    await searchPlace('Akwa');

    expect(lastUrl().searchParams.has('lat')).toBe(false);
  });

  it('garde les lieux du Cameroun, avec quartier et ville pour lever les ambiguïtés', async () => {
    setOsmPlacesUrl(PHOTON_URL, DOUALA);
    mockFetchOnce({
      features: [
        feature({ name: 'Marché Central de Douala', district: 'New-Bell', city: 'Douala II', countrycode: 'CM' }, 9.70, 4.04),
        feature({ name: 'Marché central', district: 'Sainte-Élisabeth', city: 'Malabo', countrycode: 'GQ' }),
        feature({ name: 'Auberge Welcome', housenumber: '12', street: 'Avenue Japoma', district: 'Songbikako', city: 'Douala III', countrycode: 'CM' }, 9.76, 4.05),
      ],
    });

    const results = await searchPlace('marché');

    expect(results).toEqual([
      { label: 'Marché Central de Douala, New-Bell, Douala II', position: { latitude: 4.04, longitude: 9.7 } },
      { label: 'Auberge Welcome, 12 Avenue Japoma, Songbikako, Douala III', position: { latitude: 4.05, longitude: 9.76 } },
    ]);
  });

  it('ne répète pas une partie du libellé (un quartier homonyme de sa ville)', async () => {
    setOsmPlacesUrl(PHOTON_URL);
    mockFetchOnce({ features: [feature({ name: 'Akwa', district: 'Akwa', city: 'Douala I', countrycode: 'CM' })] });

    const [result] = await searchPlace('Akwa');

    expect(result?.label).toBe('Akwa, Douala I');
  });

  it('échoue bruyamment sur une erreur HTTP, que le champ de recherche signale', async () => {
    setOsmPlacesUrl(PHOTON_URL);
    mockFetchOnce({ message: 'rate limited' }, { ok: false, status: 429 });

    await expect(searchPlace('Akwa')).rejects.toThrow(/HTTP 429/);
  });

  it('géocodage inverse : /reverse au point demandé, libellé du premier lieu', async () => {
    setOsmPlacesUrl(PHOTON_URL, DOUALA);
    mockFetchOnce({ features: [feature({ name: 'Auberge Welcome', street: 'Avenue Japoma', district: 'Songbikako', city: 'Douala III', countrycode: 'CM' })] });

    const label = await reverseGeocode({ latitude: 4.0611, longitude: 9.7 });

    const url = lastUrl();
    expect(url.pathname).toBe('/reverse');
    expect(url.searchParams.get('lat')).toBe('4.0611');
    expect(url.searchParams.get('lon')).toBe('9.7');
    expect(url.searchParams.get('lang')).toBe('fr');
    expect(label).toBe('Auberge Welcome, Avenue Japoma, Songbikako, Douala III');
  });

  it("s'identifie à chaque requête : l'identité par défaut d'Android (okhttp) est refusée en 403", async () => {
    // Constaté le 7 décembre sur la version 3 publiée : photon.komoot.io répond 403 à
    // « okhttp/4.x.y », l'identité que le `fetch` d'Android envoie quand l'app n'en pose aucune --
    // recherche muette, départ et arrivée affichés en coordonnées.
    setOsmPlacesUrl(PHOTON_URL);
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ features: [] }) });
    global.fetch = fetchMock as unknown as typeof fetch;

    await searchPlace('Akwa');
    await reverseGeocode(DOUALA);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls as [string, RequestInit | undefined][]) {
      expect(new Headers(init?.headers).get('User-Agent')).toMatch(/^Babana\b/);
    }
  });

  it('géocodage inverse sans lieu trouvé : null', async () => {
    setOsmPlacesUrl(PHOTON_URL);
    mockFetchOnce({ features: [] });

    await expect(reverseGeocode(DOUALA)).resolves.toBeNull();
  });
});
