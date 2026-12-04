import React, { useMemo } from 'react';
import { activeMapProvider } from './activeProvider';
import { routeForDisplay } from './routeAhead';
import { useRoadSnappedMarkers } from './roadSnap';
import type { MapMarker, MapViewProps } from './types';

/**
 * Composant carte public (L6-01). Un écran importe `MapView` d'ici, jamais d'un fournisseur --
 * c'est ce qui rend L6-18 (fournisseur web) invisible pour les écrans.
 *
 * Le tracé y est coupé derrière la moto (3 décembre, `routeAhead.ts`) : une fois pour les trois
 * fournisseurs, aucun écran n'a à le faire. Les motos y sont aussi posées sur la route, dans son
 * sens (4 décembre, `roadSnap.ts`) -- avant la coupe du tracé, qui part alors de la moto accrochée.
 */
const NO_MARKERS: MapMarker[] = [];

export function MapView(props: MapViewProps) {
  const { route } = props;
  const markers = useRoadSnappedMarkers(props.markers ?? NO_MARKERS, route);
  const shown = useMemo(() => routeForDisplay(route, markers), [route, markers]);
  return <activeMapProvider.MapView {...props} markers={markers} route={shown} />;
}
