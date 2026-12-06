const mockConfigureMapsProvider = jest.fn();
jest.mock('@babana/maps', () => ({ configureMapsProvider: (...args: unknown[]) => mockConfigureMapsProvider(...args) }));
jest.mock('../../config', () => ({
  GOOGLE_MAPS_API_KEY: 'rest-key',
  MAPS_SEARCH_URL: 'https://search.example.test/search',
  MAPS_GEOCODE_URL: 'https://geocode.example.test/geocode',
  MAP_TILE_URL: 'https://tiles.example.test/{z}/{x}/{y}.png',
  MAP_TILE_ATTRIBUTION: '© Tuiles Exemple',
  OSM_PLACES_URL: 'https://photon.example.test',
  PLACES_BIAS: { latitude: 4.05, longitude: 9.77 },
}));

import { bootstrap } from '../bootstrap';

test("la carte native du Client suit l'adresse de tuiles configurée (OpenStreetMap), sa recherche le service OpenStreetMap configuré", () => {
  bootstrap();
  expect(mockConfigureMapsProvider).toHaveBeenCalledWith({
    apiKey: 'rest-key',
    searchUrl: 'https://search.example.test/search',
    geocodeUrl: 'https://geocode.example.test/geocode',
    tileUrl: 'https://tiles.example.test/{z}/{x}/{y}.png',
    tileAttribution: '© Tuiles Exemple',
    placesUrl: 'https://photon.example.test',
    placesBias: { latitude: 4.05, longitude: 9.77 },
  });
});
