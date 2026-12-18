import type { LatLng } from './types';
import { configureGoogleMapsProvider } from './providers/google/config';
import { setMapTiles, setOsmPlacesUrl } from './providers/osm/config';
import { setRoutingUrl } from './routingConfig';
import { setRoadSnapMeters } from './roadSnap';
import { setPlacesCache } from './placesCache';

export interface MapsConfig {
  /** Clé Google pour la recherche de lieu et le géocodage inverse (appels REST). */
  apiKey: string;
  searchUrl?: string;
  /** Géocodage inverse (Geocoding API de Google, ou mock-maps en développement -- D19, D43). */
  geocodeUrl?: string;
  /** Adresse des tuiles OpenStreetMap (`{r}` accepté : tuiles @2x sur écran dense). Absente : la
   * carte reste celle de Google. */
  tileUrl?: string;
  /** Crédit exigé par le fournisseur de tuiles -- requis dès que `tileUrl` est posée. */
  tileAttribution?: string;
  /** Service de recherche au format Photon (données OpenStreetMap) : recherche de lieu et
   * géocodage inverse. Absent : ceux de Google (`searchUrl`, `geocodeUrl`). */
  placesUrl?: string;
  /** Point vers lequel la recherche OpenStreetMap rapproche ses résultats (la ville servie). */
  placesBias?: LatLng;
  /** Service de routage au format OSRM (itinéraires, `fetchRoute`). Absent : pas d'itinéraire. */
  routingUrl?: string;
  /** Distance (m) sous laquelle une moto est posée sur la route la plus proche et tournée dans
   * son sens (`roadSnap.ts`) ; au-delà, sa position brute. Absente : aucune accroche. */
  roadSnapMeters?: number;
  /** Tuiles OpenStreetMap gardées par la carte (18 décembre) : durée en jours et nombre maximal.
   * Absents ou nuls : rien n'est gardé au-delà du cache HTTP de la WebView. */
  tileCacheMaxAgeDays?: number;
  tileCacheMaxTiles?: number;
  /** Réponses de recherche de lieu et de géocodage inverse gardées en mémoire (18 décembre) :
   * durée en minutes et nombre maximal. Absents ou nuls : rien n'est gardé. */
  placesCacheTtlMinutes?: number;
  placesCacheMaxEntries?: number;
}

/**
 * Point de configuration unique du paquet (L6-00, critère 7). Importe seulement des modules de
 * configuration sans SDK -- jamais le barrel d'un fournisseur (voir `index.ts`, L6-18).
 */
export function configureMapsProvider(config: MapsConfig): void {
  configureGoogleMapsProvider({ apiKey: config.apiKey, searchUrl: config.searchUrl, geocodeUrl: config.geocodeUrl });
  setMapTiles(
    config.tileUrl,
    config.tileAttribution,
    config.tileCacheMaxAgeDays && config.tileCacheMaxTiles
      ? { maxAgeDays: config.tileCacheMaxAgeDays, maxTiles: config.tileCacheMaxTiles }
      : undefined
  );
  setOsmPlacesUrl(config.placesUrl, config.placesBias);
  setRoutingUrl(config.routingUrl);
  setRoadSnapMeters(config.roadSnapMeters);
  setPlacesCache(
    config.placesCacheTtlMinutes && config.placesCacheMaxEntries
      ? { ttlMinutes: config.placesCacheTtlMinutes, maxEntries: config.placesCacheMaxEntries }
      : undefined
  );
}
