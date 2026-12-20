import { configureMapsProvider } from '@babana/maps';
import { GOOGLE_MAPS_API_KEY, MAP_TILE_ATTRIBUTION, MAP_TILE_URL, OSM_PLACES_URL, PLACES_BIAS, ROAD_SNAP_METERS, ROUTING_URL, MAP_TILE_CACHE_DAYS, MAP_TILE_CACHE_MAX_TILES, PLACES_CACHE_TTL_MINUTES, PLACES_CACHE_MAX_ENTRIES } from '../config';
import { configureProposalAlerts } from './proposalAlert';
import { locationTracker } from './location';
import { startRideTrace } from './location/rideTraceSetup';
import { startProposalWatch } from './proposalWatch';
import { startSessionReplacedWatch } from './sessionReplaced';
import { startFloatingBubble } from './floatingBubble';
import { loadPreferences } from './preferences';
import { routeOpenedNotifications } from './push/firebase';

/**
 * Point d'accroche unique et nommé pour toute configuration à effectuer une seule fois, au tout
 * début du démarrage de l'app (L6-00, critère d'acceptation 7). Même rôle que
 * apps/client/src/bootstrap.ts -- voir ce fichier pour le détail du raisonnement.
 */
let bootstrapped = false;

export function bootstrap(): void {
  if (bootstrapped) return;
  configureMapsProvider({
    apiKey: GOOGLE_MAPS_API_KEY,
    tileUrl: MAP_TILE_URL,
    tileAttribution: MAP_TILE_ATTRIBUTION,
    placesUrl: OSM_PLACES_URL,
    placesBias: PLACES_BIAS,
    routingUrl: ROUTING_URL,
    roadSnapMeters: ROAD_SNAP_METERS,
    tileCacheMaxAgeDays: MAP_TILE_CACHE_DAYS,
    tileCacheMaxTiles: MAP_TILE_CACHE_MAX_TILES,
    placesCacheTtlMinutes: PLACES_CACHE_TTL_MINUTES,
    placesCacheMaxEntries: PLACES_CACHE_MAX_ENTRIES,
  });
  // Paramètres du chauffeur (20 décembre) : lus du téléphone, sans attendre -- d'ici là, les valeurs
  // par défaut (celles d'avant les Paramètres) valent.
  loadPreferences().catch(() => undefined);
  configureProposalAlerts();
  locationTracker.start();
  startRideTrace();
  startProposalWatch();
  startSessionReplacedWatch();
  startFloatingBubble();
  routeOpenedNotifications();
  bootstrapped = true;
}
