import { configureMapsProvider } from '@babana/maps';
import { GOOGLE_MAPS_API_KEY, MAP_TILE_ATTRIBUTION, MAP_TILE_URL, MAPS_GEOCODE_URL, MAPS_SEARCH_URL, OSM_PLACES_URL, PLACES_BIAS, ROAD_SNAP_METERS, ROUTING_URL } from '../config';

/**
 * Point d'accroche unique et nommé pour toute configuration à effectuer une seule fois, au tout
 * début du démarrage de l'app (L6-00, critère d'acceptation 7). Appelé explicitement
 * depuis `App.tsx` avant que la navigation ne monte : la liste de ce que l'app configure au
 * démarrage se lit ici plutôt que de se déduire de l'ordre des imports.
 */
let bootstrapped = false;

export function bootstrap(): void {
  if (bootstrapped) return;
  configureMapsProvider({
    apiKey: GOOGLE_MAPS_API_KEY,
    searchUrl: MAPS_SEARCH_URL,
    geocodeUrl: MAPS_GEOCODE_URL,
    tileUrl: MAP_TILE_URL,
    tileAttribution: MAP_TILE_ATTRIBUTION,
    placesUrl: OSM_PLACES_URL,
    placesBias: PLACES_BIAS,
    routingUrl: ROUTING_URL,
    roadSnapMeters: ROAD_SNAP_METERS,
  });
  bootstrapped = true;
}
