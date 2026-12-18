import React from 'react';
import type { MapProvider, MapViewProps } from './types';
import { googleMapProvider } from './providers/google';
import { OsmMapView } from './providers/osm/MapView';
import { getMapTiles, getOsmPlacesUrl } from './providers/osm/config';
import * as osmPlaces from './providers/osm/places';

/**
 * Le seul endroit qui choisit un fournisseur concret. Natif : la carte est celle d'OpenStreetMap
 * quand l'app a configuré une adresse de tuiles (`configureMapsProvider({ tileUrl })`), celle de
 * Google sinon ; de même, la recherche de lieu et le géocodage inverse passent par le service
 * OpenStreetMap (Photon) quand l'app en a configuré l'adresse (`placesUrl`), par Google sinon.
 * La navigation reste un lien vers l'app de guidage dans tous les cas. Le choix se lit au rendu, ici -- jamais dans un écran (critère
 * d'acceptation 6 de L6-18, "aucune branche conditionnelle dans les écrans").
 * `MapView.tsx`, `navigation.ts` et `places.ts` ne font que relayer `activeMapProvider`.
 */
function ConfiguredMapView(props: MapViewProps) {
  const tiles = getMapTiles();
  return tiles
    ? React.createElement(OsmMapView, { ...props, tileUrlTemplate: tiles.url, tileAttribution: tiles.attribution, tileCache: tiles.cache })
    : React.createElement(googleMapProvider.MapView, props);
}

export const activeMapProvider: MapProvider = {
  ...googleMapProvider,
  MapView: ConfiguredMapView,
  searchPlace: (query) => (getOsmPlacesUrl() ? osmPlaces.searchPlace(query) : googleMapProvider.searchPlace(query)),
  reverseGeocode: (point) => (getOsmPlacesUrl() ? osmPlaces.reverseGeocode(point) : googleMapProvider.reverseGeocode(point)),
};
