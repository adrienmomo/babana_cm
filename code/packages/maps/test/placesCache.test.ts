/**
 * Cache de la recherche de lieu et du géocodage inverse (18 décembre) : une même recherche, ou le
 * même point, ne repart pas vers le fournisseur (Photon public, ou Google, payant et plafonné à 200
 * appels par jour sur le serveur de dev) tant que la réponse est valable.
 */
const mockSearch = jest.fn();
const mockReverse = jest.fn();
jest.mock('../src/activeProvider', () => ({
  activeMapProvider: {
    searchPlace: (query: string) => mockSearch(query),
    reverseGeocode: (point: unknown) => mockReverse(point),
  },
}));

import { reverseGeocode, searchPlace } from '../src/places';
import { setPlacesCache } from '../src/placesCache';
import { clearMapCache, subscribeMapCacheClear } from '../src/mapCache';

const AKWA = [{ label: 'Akwa, Douala', position: { latitude: 4.05, longitude: 9.7 } }];
const MINUTE = 60_000;

let now = 0;

beforeEach(() => {
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mockSearch.mockReset().mockResolvedValue(AKWA);
  mockReverse.mockReset().mockResolvedValue('Akwa, Douala');
  setPlacesCache({ ttlMinutes: 60, maxEntries: 2 });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('recherche de lieu', () => {
  it('la même recherche (casse et espaces mis à part) ne repart pas vers le fournisseur', async () => {
    await expect(searchPlace('Akwa')).resolves.toEqual(AKWA);
    await expect(searchPlace('  akwa ')).resolves.toEqual(AKWA);
    expect(mockSearch).toHaveBeenCalledTimes(1);
  });

  it('deux frappes identiques simultanées ne font qu’un appel', async () => {
    await Promise.all([searchPlace('Akwa'), searchPlace('Akwa')]);
    expect(mockSearch).toHaveBeenCalledTimes(1);
  });

  it('une réponse trop ancienne est redemandée', async () => {
    await searchPlace('Akwa');
    now += 61 * MINUTE;
    await searchPlace('Akwa');
    expect(mockSearch).toHaveBeenCalledTimes(2);
  });

  it('un échec n’est pas gardé : la recherche suivante réessaie', async () => {
    mockSearch.mockRejectedValueOnce(new Error('HTTP 503'));
    await expect(searchPlace('Akwa')).rejects.toThrow('HTTP 503');
    await expect(searchPlace('Akwa')).resolves.toEqual(AKWA);
    expect(mockSearch).toHaveBeenCalledTimes(2);
  });

  it('le nombre de réponses gardées est plafonné : la plus ancienne part', async () => {
    await searchPlace('Akwa');
    await searchPlace('Bonapriso');
    await searchPlace('Deido');
    await searchPlace('Akwa');
    expect(mockSearch).toHaveBeenCalledTimes(4);
  });

  it('sans réglage, rien n’est gardé', async () => {
    setPlacesCache(undefined);
    await searchPlace('Akwa');
    await searchPlace('Akwa');
    expect(mockSearch).toHaveBeenCalledTimes(2);
  });
});

describe('géocodage inverse', () => {
  it('deux points à quelques mètres près (4 décimales, ~11 m) partagent leur libellé', async () => {
    await expect(reverseGeocode({ latitude: 4.05111, longitude: 9.76791 })).resolves.toBe('Akwa, Douala');
    await expect(reverseGeocode({ latitude: 4.05114, longitude: 9.76788 })).resolves.toBe('Akwa, Douala');
    expect(mockReverse).toHaveBeenCalledTimes(1);
  });

  it('un point plus loin est redemandé', async () => {
    await reverseGeocode({ latitude: 4.0511, longitude: 9.7679 });
    await reverseGeocode({ latitude: 4.0531, longitude: 9.7679 });
    expect(mockReverse).toHaveBeenCalledTimes(2);
  });
});

// 20 décembre : « Vider le cache de la carte » (Paramètres) vide aussi les réponses gardées.
describe('clearMapCache', () => {
  it('une recherche déjà gardée repart vers le fournisseur après le vidage', async () => {
    await searchPlace('akwa');
    await searchPlace('akwa');
    expect(mockSearch).toHaveBeenCalledTimes(1);
    clearMapCache();
    await searchPlace('akwa');
    expect(mockSearch).toHaveBeenCalledTimes(2);
  });

  it('chaque carte inscrite est prévenue, une carte désinscrite ne l’est plus', async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeMapCacheClear(listener);
    clearMapCache();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    clearMapCache();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
