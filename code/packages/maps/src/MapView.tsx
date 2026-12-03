import React, { useMemo } from 'react';
import { activeMapProvider } from './activeProvider';
import { routeForDisplay } from './routeAhead';
import type { MapViewProps } from './types';

/**
 * Composant carte public (L6-01). Un écran importe `MapView` d'ici, jamais d'un fournisseur --
 * c'est ce qui rend L6-18 (fournisseur web) invisible pour les écrans.
 *
 * Le tracé y est coupé derrière la moto (3 décembre, `routeAhead.ts`) : une fois pour les trois
 * fournisseurs, aucun écran n'a à le faire.
 */
export function MapView(props: MapViewProps) {
  const { route, markers } = props;
  const shown = useMemo(() => routeForDisplay(route, markers ?? []), [route, markers]);
  return <activeMapProvider.MapView {...props} route={shown} />;
}
