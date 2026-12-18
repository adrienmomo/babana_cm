/**
 * Fond de carte OpenStreetMap : adresse des tuiles raster (`https://.../{z}/{x}/{y}.png`, ou
 * `...{y}{r}.png` pour un fournisseur qui sert des tuiles @2x aux écrans denses) et crédit exigé par
 * sa licence. Injectés par l'app au démarrage (invariant 5 : jamais codés en dur ici), via
 * `configureMapsProvider`.
 *
 * `undefined` = pas de carte OSM : la carte reste celle de Google. Ce n'est volontairement pas un
 * repli vers `tile.openstreetmap.org` (D43) : ce serveur public interdit l'usage intensif et
 * identifie les clients ; la production pointe vers un fournisseur de tuiles dont les conditions
 * conviennent, jamais vers une adresse par défaut que personne n'a choisie.
 *
 * L'attribution suit la même règle (24 octobre) : elle dépend du fournisseur choisi, elle n'a donc
 * pas de texte par défaut -- un crédit OpenStreetMap figé aurait cité le mauvais fournisseur dès
 * qu'on en change, sans que rien ne le signale.
 */
export interface MapTiles {
  url: string;
  attribution: string;
  /** Tuiles gardées par la page (18 décembre, `tileCache.ts`). Absent : rien n'est gardé. */
  cache?: { maxAgeDays: number; maxTiles: number };
}

let tiles: MapTiles | undefined;

export function setMapTiles(
  url: string | undefined,
  attribution: string | undefined,
  cache?: { maxAgeDays: number; maxTiles: number }
): void {
  if (!url) {
    tiles = undefined;
    return;
  }
  if (!attribution) {
    throw new Error(
      '@babana/maps: BABANA_MAP_TILE_ATTRIBUTION est requise avec BABANA_MAP_TILE_URL -- le crédit ' +
        'exigé par le fournisseur de tuiles n\'a pas de valeur par défaut (D43).'
    );
  }
  tiles = { url, attribution, cache };
}

export function getMapTiles(): MapTiles | undefined {
  return tiles;
}

/** Réservé aux tests. */
export function _resetMapTileUrlForTests(): void {
  tiles = undefined;
}

/**
 * Recherche de lieu et géocodage inverse sur les données OpenStreetMap (6 décembre, version 3 des
 * apps : OpenStreetMap seul, ni carte ni recherche Google) : adresse d'un service au format Photon
 * (`<url>/api`, `<url>/reverse`). Photon plutôt que Nominatim : la recherche part pendant la
 * frappe (`PlaceSearchField`), ce que le service public de Nominatim interdit.
 *
 * `undefined` = recherche Google, comme pour les tuiles : aucune adresse par défaut (D43).
 */
let placesUrl: string | undefined;
let placesBias: { latitude: number; longitude: number } | undefined;

export function setOsmPlacesUrl(url: string | undefined, bias?: { latitude: number; longitude: number }): void {
  placesUrl = url ? url.replace(/\/+$/, '') : undefined;
  placesBias = bias;
}

/** Point vers lequel la recherche rapproche ses résultats (la ville servie), posé par l'app. */
export function getOsmPlacesBias(): { latitude: number; longitude: number } | undefined {
  return placesBias;
}

export function getOsmPlacesUrl(): string | undefined {
  return placesUrl;
}

/** Réservé aux tests. */
export function _resetOsmPlacesUrlForTests(): void {
  placesUrl = undefined;
  placesBias = undefined;
}
