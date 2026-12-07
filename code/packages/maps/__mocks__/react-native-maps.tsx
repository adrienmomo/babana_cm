import React from 'react';
import { View } from 'react-native';

/**
 * Double de test pour `react-native-maps` (L6-01, critère d'acceptation 4) -- activé
 * explicitement par `jest.mock('react-native-maps')` dans le seul test qui rend réellement
 * `<GoogleMapView>` (test/MapView.test.tsx). Le reste du paquet ne charge jamais ce module, réel
 * ou simulé.
 *
 * Les méthodes de caméra sont des `jest.fn` partagées (`__camera`) : c'est par elles qu'un test
 * voit la carte suivre un centre ou cadrer un tracé. `onRegionChangeComplete` est relayée telle
 * quelle, pour qu'un test simule un geste (`{ isGesture: true }`) ou un déplacement programmé.
 */
export const __camera = {
  animateCamera: jest.fn(),
  fitToCoordinates: jest.fn(),
  // Zoom courant de la caméra (7 décembre, motos proches révélées) : un test le règle avec
  // `mockResolvedValue({ zoom })`.
  getCamera: jest.fn(async () => ({ zoom: 17 })),
};

interface MockMapViewProps {
  children?: React.ReactNode;
  testID?: string;
  onRegionChangeComplete?: (...args: unknown[]) => void;
}

const MockMapView = React.forwardRef<typeof __camera, MockMapViewProps>(function MockMapViewRender(
  { children, testID },
  ref
) {
  React.useImperativeHandle(ref, () => __camera);
  return <View testID={testID ?? 'mock-map-view'}>{children}</View>;
});

/**
 * Une création de repère natif par appel, avec son `identifier`. Sous la nouvelle architecture
 * Android, `rotation` et `flat` ne sont lus qu'à la création du repère natif (4 décembre) : c'est
 * par ce compte qu'un test voit qu'un nouveau cap recrée bien le repère.
 */
export const __markerMounts = jest.fn();

function MockMarker({ testID, children, identifier }: { testID?: string; children?: React.ReactNode; identifier?: string }) {
  // L'identifiant de la création, figé : l'effet ne court qu'une fois par repère natif.
  const [createdAs] = React.useState(identifier);
  React.useEffect(() => {
    __markerMounts(createdAs);
  }, [createdAs]);
  return <View testID={testID ?? 'mock-map-marker'}>{children}</View>;
}

function MockPolyline({ testID }: { testID?: string }) {
  return <View testID={testID ?? 'mock-map-polyline'} />;
}

function MockUrlTile({ testID }: { testID?: string }) {
  return <View testID={testID ?? 'mock-map-url-tile'} />;
}

export const PROVIDER_GOOGLE = 'google';
export const UrlTile = MockUrlTile;
export const Marker = MockMarker;
export const Polyline = MockPolyline;
export default MockMapView;
