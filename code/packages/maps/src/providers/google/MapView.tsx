import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import RNMapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import type { Details, Region } from 'react-native-maps';
import type { LatLng, MapMarker, MapMarkerKind, MapViewProps } from '../../types';
import { markerColorFor } from '../../markerColors';
import { RECENTER_EPSILON, createHeadingTracker } from '../../heading';
import { glideDurationMs, useGlidingPosition } from '../../glide';
import { GOOGLE_DARK_STYLE } from '../../googleDarkStyle';
import { DEFAULT_ZOOM } from '../../defaultZoom';
import { zoomToReveal } from '../../reveal';
import { routeKeyOf } from '../../routeAhead';

/**
 * Seul fichier du paquet, avec `navigation.ts` et `places.ts`, qui importe `react-native-maps` --
 * autorisé par le lint uniquement sous `providers/` (critère d'acceptation 2, `.eslintrc.cjs`).
 * Aucun type du SDK (`Region`, `Marker`...) ne sort de ce fichier : les props publiques
 * (`MapViewProps`, `types.ts`) n'en connaissent aucun (critère d'acceptation 1).
 *
 * Se comporte comme la carte Leaflet (`providers/osm/leafletHtml.ts`) -- constaté le 6 novembre :
 * tout ce qui y avait été corrigé fin octobre manquait ici, et les apps l'ont perdu dès qu'une
 * vraie clé Google a remplacé les tuiles OpenStreetMap :
 *   - seul un geste du doigt est relayé par `onRegionChange` (b74dcde) ;
 *   - la caméra suit la prop `center`, et cadre un nouvel itinéraire en entier ;
 *   - un dessin par rôle (3f9a235) : épingle au départ et à l'arrivée, moto orientée pour le
 *     chauffeur, point pour le client ; tracé bleu sur liseré blanc.
 * Les repères sont des vues React Native, pas des images ni du SVG : aucune dépendance de plus.
 */

const CAMERA_DURATION_MS = 400;
const ROUTE_PADDING = { top: 48, right: 48, bottom: 48, left: 48 };
const ROUTE_CASING = { color: '#ffffff', width: 9 };
const ROUTE_LINE = { color: '#3E7BFA', width: 5 };
const DRIVER_Z_INDEX = 1000;
// Une vue de repère personnalisée doit être retracée tant qu'elle se met en page (sinon Android
// l'affiche vide), puis plus jamais : retracer chaque repère à chaque image coûte la batterie.
const MARKER_SETTLE_MS = 500;

function sameCenter(a: LatLng, b: LatLng): boolean {
  return Math.abs(a.latitude - b.latitude) <= RECENTER_EPSILON && Math.abs(a.longitude - b.longitude) <= RECENTER_EPSILON;
}

function MarkerBody({ kind, inactive }: { kind: MapMarkerKind; inactive?: boolean }) {
  const color = markerColorFor({ kind, inactive });
  if (kind === 'pickup' || kind === 'dropoff' || kind === 'stop') {
    return (
      <View style={styles.pin}>
        <View testID={`babana-marker-${kind}`} style={[styles.pinHead, { backgroundColor: color }]}>
          <View style={styles.pinHole} />
        </View>
      </View>
    );
  }
  if (kind === 'driver') {
    // Moto vue de dessus, mêmes proportions que le SVG de Leaflet (28 x 44 -> 32 x 50).
    return (
      <View style={styles.moto}>
        <View style={[styles.motoWheel, styles.motoWheelFront]} />
        <View style={[styles.motoWheel, styles.motoWheelRear]} />
        <View testID="babana-marker-driver" style={[styles.motoBody, { backgroundColor: color }]} />
        <View style={styles.motoHandlebar} />
        <View style={styles.motoRider} />
        <View style={styles.motoHelmet} />
      </View>
    );
  }
  return (
    <View style={styles.dotBox}>
      <View testID={`babana-marker-${kind}`} style={[styles.dot, { backgroundColor: color }]} />
    </View>
  );
}

function BabanaMarker({ marker, rotation }: { marker: MapMarker; rotation: number }) {
  const isDriver = marker.kind === 'driver';
  // La moto glisse d'une position à la suivante (14 novembre, `glide.ts`) ; les épingles restent.
  // Le glissement vit ici, au-dessus du repère natif : un virage recrée ce dernier sans faire
  // repartir la moto de sa nouvelle position.
  const coordinate = useGlidingPosition(marker.position, isDriver);
  // Sous la nouvelle architecture Android, react-native-maps (1.29) ne lit `rotation` et `flat`
  // qu'à la création du repère natif : un cap changé ensuite est ignoré, et la moto garde son
  // premier cap quel que soit le sens de la route (constaté le 4 décembre). Un repère neuf par cap,
  // au degré près -- le cap accroché à la route ne change qu'aux virages.
  const degrees = Math.round(rotation);
  // Même raison pour la couleur (11 décembre) : le repère natif ne redessine plus son contenu une
  // fois posé (`tracksViewChanges`) -- un chauffeur qui passe en ligne a besoin d'un repère neuf.
  const key = `${isDriver ? degrees : 0}:${marker.inactive ? 'inactive' : 'active'}`;
  return <NativeMarker key={key} marker={marker} coordinate={coordinate} rotation={isDriver ? degrees : 0} />;
}

function NativeMarker({ marker, coordinate, rotation }: { marker: MapMarker; coordinate: LatLng; rotation: number }) {
  const [tracksViewChanges, setTracksViewChanges] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setTracksViewChanges(false), MARKER_SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  const isDriver = marker.kind === 'driver';
  const isPin = marker.kind === 'pickup' || marker.kind === 'dropoff' || marker.kind === 'stop';
  return (
    <Marker
      identifier={marker.id}
      coordinate={coordinate}
      title={marker.label}
      anchor={isPin ? { x: 0.5, y: 1 } : { x: 0.5, y: 0.5 }}
      // `rotation` est un angle à l'écran, calculé ici (cap de la moto moins celui de la carte) :
      // `flat`, qui devait laisser Google tourner la moto avec la carte, est ignoré par Android
      // sous la nouvelle architecture -- carte tournée, la moto restait en travers (4 décembre).
      flat={false}
      rotation={rotation}
      zIndex={isDriver ? DRIVER_Z_INDEX : 1}
      tracksViewChanges={tracksViewChanges}
    >
      <MarkerBody kind={marker.kind} inactive={marker.inactive} />
    </Marker>
  );
}

export function GoogleMapView({ center, markers = [], route, onRegionChange, frameRoute = true, appearance = 'light', recenterSignal, followHeading = false, reveal, bottomInset = 0, style }: MapViewProps) {
  const mapRef = useRef<RNMapView | null>(null);
  const lastCenter = useRef<LatLng>(center);
  const lastCenterAt = useRef<number | null>(null);
  const routeKey = useRef<string | null>(null);
  const lastRecenterSignal = useRef(recenterSignal);
  const headingFor = useRef(createHeadingTracker()).current;
  // Cap de la caméra quand la carte ne porte aucune moto (`followHeading`), déduit des centres
  // successifs ; et la mémoire d'une caméra tournée, pour la ramener au nord ensuite.
  const cameraHeading = useRef(createHeadingTracker()).current;
  const rotated = useRef(false);
  const lastHeading = useRef<number | undefined>(undefined);
  // Motos proches révélées (`reveal`, 7 décembre) : la taille de la carte pour le calcul du zoom,
  // un doigt posé (jamais de cadrage sous le doigt), la dernière clé servie.
  const size = useRef<{ width: number; height: number } | null>(null);
  const touching = useRef(false);
  const revealKey = useRef<string | null>(null);
  const centerNow = useRef(center);
  centerNow.current = center;
  const insetNow = useRef(bottomInset);
  insetNow.current = bottomInset;

  // Un seul cap par moto : son sens de marche -- le long de la route (`roadSnap.ts`), ou son
  // déplacement au-delà du rayon d'accroche. Aucune boussole, aucune orientation du téléphone.
  const motoHeadings = markers.map((marker) => (marker.kind === 'driver' ? marker.bearing ?? headingFor(marker.id, marker.position) : 0));
  const leadIndex = markers.findIndex((marker) => marker.kind === 'driver');
  // En course, la carte tourne au cap de la moto, pas au bruit GPS des centres : immobile sur une
  // route droite, elle ne tourne qu'aux virages (4 décembre).
  const mapHeading = followHeading
    ? Math.round(leadIndex >= 0 ? motoHeadings[leadIndex]! : cameraHeading('camera', center)) % 360
    : 0;
  // Cadrer un itinéraire quand il change -- puis suivre le centre. Même règle que Leaflet : dans
  // la mise à jour où un tracé est cadré, le centre n'arrache pas ce cadrage.
  useEffect(() => {
    let framed = false;
    const key = routeKeyOf(route);
    if (frameRoute && key && route && key !== routeKey.current) {
      mapRef.current?.fitToCoordinates(route.points, { edgePadding: ROUTE_PADDING, animated: true });
      framed = true;
    }
    routeKey.current = key;
    const changed = !sameCenter(lastCenter.current, center);
    const nowMs = Date.now();
    // Une carte qui suit une moto glisse avec elle, sur la même durée (`glide.ts`) : la moto reste
    // au centre au lieu de partir du bord à chaque position.
    const glideMs = changed ? glideDurationMs(lastCenter.current, center, lastCenterAt.current, nowMs) : 0;
    lastCenter.current = center;
    if (changed) lastCenterAt.current = nowMs;
    const recenter = recenterSignal !== lastRecenterSignal.current;
    lastRecenterSignal.current = recenterSignal;
    // Hors `followHeading`, le cap n'est touché que pour ramener au nord une caméra tournée.
    let heading: number | undefined;
    if (followHeading) {
      heading = mapHeading;
      rotated.current = true;
    } else if (rotated.current) {
      heading = 0;
      rotated.current = false;
    }
    const turned = heading !== undefined && heading !== lastHeading.current;
    if (heading !== undefined) lastHeading.current = heading;
    if ((changed || recenter) && !framed) {
      // Le centre seul : le zoom reste celui que le chauffeur ou le cadrage a choisi.
      mapRef.current?.animateCamera(heading === undefined ? { center } : { center, heading }, { duration: glideMs > 0 ? glideMs : CAMERA_DURATION_MS });
    } else if (turned) {
      mapRef.current?.animateCamera({ heading }, { duration: CAMERA_DURATION_MS });
    }
  }, [center, route, frameRoute, recenterSignal, followHeading, mapHeading]);

  // Une fois par clé : élargir autour du centre, jamais resserrer. Le déplacement est programmé
  // (`isGesture` faux) : il n'est jamais relayé comme une désignation.
  useEffect(() => {
    if (!reveal || reveal.key === revealKey.current) return;
    revealKey.current = reveal.key;
    if (touching.current || !size.current) return;
    // Les motos se montrent dans la partie visible, au-dessus d'une feuille (`bottomInset`).
    const zoom = zoomToReveal(centerNow.current, reveal.points, { width: size.current.width, height: Math.max(1, size.current.height - insetNow.current) });
    if (zoom === null) return;
    const at = centerNow.current;
    mapRef.current
      ?.getCamera()
      .then((camera) => {
        if (camera.zoom !== undefined && zoom < camera.zoom) {
          mapRef.current?.animateCamera({ center: at, zoom }, { duration: CAMERA_DURATION_MS });
        }
      })
      .catch(() => {
        // Caméra illisible (carte démontée entre-temps) : rien à révéler.
      });
  }, [reveal]);

  return (
    <RNMapView
      ref={mapRef}
      provider={PROVIDER_GOOGLE}
      style={style ?? styles.fill}
      customMapStyle={appearance === 'light' ? undefined : GOOGLE_DARK_STYLE}
      userInterfaceStyle={appearance === 'light' ? 'light' : 'dark'}
      rotateEnabled={false}
      // Le bas couvert par une feuille (27 décembre) : Google centre et cadre au-dessus, et garde
      // la cible de la caméra au milieu de la partie visible quand la valeur change.
      mapPadding={{ top: 0, right: 0, bottom: bottomInset, left: 0 }}
      // Un zoom, pas une étendue en degrés : le même niveau que Leaflet et Google JS (`defaultZoom.ts`).
      initialCamera={{ center, zoom: DEFAULT_ZOOM, heading: 0, pitch: 0 }}
      onLayout={(event) => {
        size.current = { width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height };
      }}
      onTouchStart={() => {
        touching.current = true;
      }}
      onTouchEnd={() => {
        touching.current = false;
      }}
      onTouchCancel={() => {
        touching.current = false;
      }}
      onMapReady={() => {
        // Un tracé présent dès l'ouverture a pu être cadré avant que la carte n'ait une taille.
        if (frameRoute && route && route.points.length > 0) {
          mapRef.current?.fitToCoordinates(route.points, { edgePadding: ROUTE_PADDING, animated: false });
        }
      }}
      onRegionChangeComplete={(region: Region, details?: Details) => {
        // Seul un geste du doigt est une désignation : un recentrage programmé (prop « centre »,
        // cadrage d'un tracé, ouverture de l'écran) ne doit jamais remplir un champ à la place de
        // l'utilisateur (b74dcde, constaté de nouveau le 6 novembre avec Google).
        if (!details?.isGesture) return;
        onRegionChange?.({ latitude: region.latitude, longitude: region.longitude });
      }}
    >
      {route ? (
        <>
          <Polyline
            coordinates={route.points}
            strokeWidth={ROUTE_CASING.width}
            strokeColor={ROUTE_CASING.color}
            lineCap="round"
            lineJoin="round"
            zIndex={0}
          />
          <Polyline
            coordinates={route.points}
            strokeWidth={ROUTE_LINE.width}
            strokeColor={ROUTE_LINE.color}
            lineCap="round"
            lineJoin="round"
            zIndex={1}
          />
        </>
      ) : null}
      {markers.map((marker, index) => (
        // À l'écran : le sens de marche, moins le cap de la carte -- en course, la moto pointe
        // droit vers le haut, le long de sa route.
        <BabanaMarker key={marker.id} marker={marker} rotation={marker.kind === 'driver' ? (motoHeadings[index]! - mapHeading + 360) % 360 : 0} />
      ))}
    </RNMapView>
  );
}

const WHITE = '#ffffff';
const DARK = '#1F2937';

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  // Épingle : une goutte (carré aux trois coins arrondis, tourné de 45°) dont la pointe touche le lieu.
  pin: { width: 30, height: 38, alignItems: 'center' },
  pinHead: {
    width: 26,
    height: 26,
    marginTop: 2,
    borderTopLeftRadius: 13,
    borderTopRightRadius: 13,
    borderBottomLeftRadius: 13,
    borderBottomRightRadius: 0,
    borderWidth: 2,
    borderColor: WHITE,
    transform: [{ rotate: '45deg' }],
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinHole: { width: 10, height: 10, borderRadius: 5, backgroundColor: WHITE },
  moto: { width: 32, height: 50 },
  motoWheel: { position: 'absolute', left: 12.8, width: 6.4, height: 11.4, borderRadius: 3.2, backgroundColor: DARK },
  motoWheelFront: { top: 1 },
  motoWheelRear: { top: 37.6 },
  motoBody: {
    position: 'absolute',
    left: 9.7,
    top: 8,
    width: 12.6,
    height: 34,
    borderRadius: 6.3,
    borderWidth: 1.5,
    borderColor: WHITE,
  },
  motoHandlebar: { position: 'absolute', left: 2.9, top: 11.4, width: 26.2, height: 3.2, borderRadius: 1.6, backgroundColor: DARK },
  motoRider: {
    position: 'absolute',
    left: 5.7,
    top: 21.7,
    width: 20.6,
    height: 11.4,
    borderRadius: 5.7,
    backgroundColor: '#374151',
    borderWidth: 1,
    borderColor: WHITE,
  },
  motoHelmet: {
    position: 'absolute',
    left: 10.1,
    top: 18.7,
    width: 11.8,
    height: 11.8,
    borderRadius: 5.9,
    backgroundColor: '#111827',
    borderWidth: 1.2,
    borderColor: WHITE,
  },
  dotBox: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: WHITE },
});
