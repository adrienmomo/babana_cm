import type { LatLng, PlaceResult } from '../../types';
import { getOsmPlacesBias, getOsmPlacesUrl } from './config';

/**
 * Recherche de lieu et géocodage inverse au format Photon (données OpenStreetMap), le pendant de
 * `providers/google/places.ts` quand l'app configure `placesUrl` (`configure.ts`). Même contrat :
 * des `PlaceResult` propres au paquet, `null` quand aucun libellé n'est trouvé.
 *
 * Résultats limités au Cameroun (comme `regionCode: 'cm'` côté Google) et rapprochés du point de
 * biais que l'app configure (Douala) : sans biais, « marché central » remonte ceux de Yaoundé,
 * Maroua, Malabo ou N'Djaména avant celui de Douala (constaté le 6 décembre sur photon.komoot.io ;
 * un cadre géographique seul laissait passer Malabo et N'Djaména). Photon ne filtre pas par pays :
 * on en demande davantage, on garde ceux du Cameroun.
 */
const COUNTRY_CODE = 'CM';
const SEARCH_LIMIT = 8;
const SEARCH_FETCHED = 20;
/**
 * Identité de l'app auprès du service. Sans elle, le `fetch` d'Android part avec celle d'OkHttp
 * (`okhttp/4.x.y`), que photon.komoot.io refuse en 403 : constaté le 7 décembre sur la version 3
 * publiée -- recherche muette, départ et arrivée affichés en coordonnées. Les tests Jest (Node)
 * ne voient pas ce refus : leur `fetch` est mocké, et celui de Node a sa propre identité.
 */
const USER_AGENT = 'Babana';

interface PhotonProperties {
  name?: string;
  housenumber?: string;
  street?: string;
  district?: string;
  locality?: string;
  city?: string;
  countrycode?: string;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: PhotonProperties;
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

function requirePlacesUrl(): string {
  const url = getOsmPlacesUrl();
  if (!url) {
    throw new Error("@babana/maps: configureMapsProvider({ placesUrl }) doit être appelé au démarrage de l'app (D43).");
  }
  return url;
}

/** « Lieu, rue, quartier, ville » sans répétition : un repère se reconnaît à son quartier. */
function labelOf(p: PhotonProperties): string | null {
  const street = p.street ? [p.housenumber, p.street].filter(Boolean).join(' ') : undefined;
  const parts = [p.name, street, p.district ?? p.locality, p.city].filter((part): part is string => !!part);
  const unique = parts.filter((part, i) => parts.indexOf(part) === i);
  return unique.length > 0 ? unique.join(', ') : null;
}

function toPlaceResult(feature: PhotonFeature): PlaceResult | null {
  const coordinates = feature.geometry?.coordinates;
  const label = feature.properties ? labelOf(feature.properties) : null;
  if (!coordinates || !label) return null;
  return { label, position: { latitude: coordinates[1], longitude: coordinates[0] } };
}

async function getFeatures(url: URL, what: string): Promise<PhotonFeature[]> {
  const response = await fetch(url.toString(), { headers: { 'User-Agent': USER_AGENT } });
  const body = (await response.json().catch(() => null)) as PhotonResponse | null;
  if (!response.ok || body === null) {
    throw new Error(`@babana/maps: ${what} échoué (HTTP ${response.status}).`);
  }
  return body.features ?? [];
}

export async function searchPlace(query: string): Promise<PlaceResult[]> {
  const url = new URL(`${requirePlacesUrl()}/api`);
  url.searchParams.set('q', query);
  url.searchParams.set('lang', 'fr');
  url.searchParams.set('limit', String(SEARCH_FETCHED));
  const bias = getOsmPlacesBias();
  if (bias) {
    url.searchParams.set('lat', String(bias.latitude));
    url.searchParams.set('lon', String(bias.longitude));
  }

  const features = await getFeatures(url, 'recherche de lieu');
  return features
    .filter((feature) => feature.properties?.countrycode === COUNTRY_CODE)
    .map(toPlaceResult)
    .filter((result): result is PlaceResult => result !== null)
    .slice(0, SEARCH_LIMIT);
}

export async function reverseGeocode(point: LatLng): Promise<string | null> {
  const url = new URL(`${requirePlacesUrl()}/reverse`);
  url.searchParams.set('lat', String(point.latitude));
  url.searchParams.set('lon', String(point.longitude));
  url.searchParams.set('lang', 'fr');

  const features = await getFeatures(url, 'géocodage inverse');
  const properties = features[0]?.properties;
  return properties ? labelOf(properties) : null;
}
