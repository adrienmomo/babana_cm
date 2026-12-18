import { activeMapProvider } from './activeProvider';
import { cachedPlaceLookup } from './placesCache';
import type { LatLng, PlaceResult } from './types';

/** Recherche de lieu par texte (L6-06, complément à la désignation sur carte). Gardée en mémoire
 * (`placesCache.ts`) : la même recherche, casse et espaces mis à part, ne repart pas. */
export function searchPlace(query: string): Promise<PlaceResult[]> {
  const key = `search:${query.trim().replace(/\s+/g, ' ').toLowerCase()}`;
  return cachedPlaceLookup(key, () => activeMapProvider.searchPlace(query));
}

/** Géocodage inverse d'un point vers un libellé (L6-06, désignation sous le réticule). Gardé par
 * point arrondi à 4 décimales (~11 m), en deçà de la précision d'un GPS de ville. */
export function reverseGeocode(point: LatLng): Promise<string | null> {
  const key = `reverse:${point.latitude.toFixed(4)},${point.longitude.toFixed(4)}`;
  return cachedPlaceLookup(key, () => activeMapProvider.reverseGeocode(point));
}
