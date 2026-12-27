import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MapMarker, MapViewProps } from '../../types';
import { getGoogleMapsApiKey } from '../google/config';
import { loadGoogleMaps } from './loadGoogleMaps';
import { markerIconUrl } from './markerIcon';
import { useGlidingPosition } from '../../glide';
import { GOOGLE_DARK_STYLE } from '../../googleDarkStyle';
import { DEFAULT_ZOOM } from '../../defaultZoom';
import { zoomToReveal } from '../../reveal';

/**
 * Troisième fournisseur de carte (L6-18, D22) -- Google Maps JavaScript, chargé à la demande.
 * Mêmes props que le fournisseur natif (`MapViewProps`, `types.ts`) : aucun écran ne sait lequel
 * des deux est monté (critère d'acceptation 6).
 *
 * Zoom par défaut à l'ouverture : celui des trois fournisseurs (`defaultZoom.ts`).
 */

export function WebMapView({ center, markers = [], route, onRegionChange, appearance = 'light', recenterSignal, reveal, bottomInset = 0, style }: MapViewProps) {
  // `View` (react-native-web) transmet son ref au noeud DOM sous-jacent au moment du montage
  // réel dans un navigateur -- ce que les types de `react-native` (natif) ne modélisent pas
  // (aucun paquet `react-native-web` en dépendance de type ici) : `any` assumé, jamais un import
  // de type supplémentaire pour une seule ligne.
  const containerRef = useRef<any>(null);
  const mapRef = useRef<GoogleMap | null>(null);
  const polylineRef = useRef<GooglePolyline | null>(null);
  const [ready, setReady] = useState(false);

  // `center` n'est lu qu'au montage -- même sémantique que `initialRegion` du fournisseur natif
  // (providers/google/MapView.tsx) : un changement ultérieur de position ne doit pas faire
  // sauter la carte sous les doigts de l'utilisateur qui est justement en train de la faire
  // glisser (onRegionChange), sans quoi la boucle "je bouge la carte -> l'écran recalcule center
  // -> la carte se replace au centre d'origine" ne convergerait jamais.
  const initialCenterRef = useRef(center);
  const onRegionChangeRef = useRef(onRegionChange);
  onRegionChangeRef.current = onRegionChange;
  // Un cadrage programmé (`reveal`) est suivi d'un « idle » qui n'est pas un geste : le relayer
  // remplirait le champ actif avec le départ (7 décembre).
  const skipNextIdle = useRef(false);

  useEffect(() => {
    let cancelled = false;

    loadGoogleMaps(getGoogleMapsApiKey())
      .then(() => {
        if (cancelled) return;
        const container = containerRef.current as unknown as Element | null;
        const maps = window.google?.maps;
        if (!container || !maps) return;

        const map = new maps.Map(container, {
          center: { lat: initialCenterRef.current.latitude, lng: initialCenterRef.current.longitude },
          zoom: DEFAULT_ZOOM,
          disableDefaultUI: true,
          clickableIcons: false,
        });
        map.addListener('idle', () => {
          if (skipNextIdle.current) {
            skipNextIdle.current = false;
            return;
          }
          const nextCenter = map.getCenter();
          if (nextCenter) {
            onRegionChangeRef.current?.({ latitude: nextCenter.lat(), longitude: nextCenter.lng() });
          }
        });
        mapRef.current = map;
        setReady(true);
      })
      .catch(() => {
        // Dégradation déjà signalée à l'utilisateur (WebDemoBanner) -- aucun écran n'existe pour
        // afficher une erreur propre à ce paquet (même choix que providers/google/navigation.ts
        // face à l'absence d'app Maps).
      });

    return () => {
      cancelled = true;
    };
    // La position initiale est capturée une seule fois (initialCenterRef) -- volontairement hors
    // des dépendances, même règle que ci-dessus.
  }, []);

  // Bouton « recentrer » (28 novembre) : seule exception à la lecture unique de `center` -- un
  // geste explicite, jamais une position qui arrive. Les cartes raster de Google ne tournent pas.
  const centerRef = useRef(center);
  centerRef.current = center;
  // Le bas couvert par une feuille (`bottomInset`), tel que la carte l'a déjà pris en compte.
  const insetRef = useRef(0);
  const lastRecenterSignal = useRef(recenterSignal);
  useEffect(() => {
    if (!ready || recenterSignal === lastRecenterSignal.current) return;
    lastRecenterSignal.current = recenterSignal;
    mapRef.current?.setCenter({ lat: centerRef.current.latitude, lng: centerRef.current.longitude });
    // Le centre au milieu de la partie visible, au-dessus d'une feuille (`bottomInset`).
    if (insetRef.current) mapRef.current?.panBy(0, insetRef.current / 2);
  }, [ready, recenterSignal]);

  // La feuille a bougé (27 décembre) : la carte glisse de la moitié de l'écart, le centre reste au
  // milieu de la partie visible. Un déplacement programmé : l'« idle » qui suit n'est pas un geste.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const moved = bottomInset - insetRef.current;
    insetRef.current = bottomInset;
    if (!moved) return;
    skipNextIdle.current = true;
    map.panBy(0, moved / 2);
  }, [ready, bottomInset]);

  // Motos proches révélées (7 décembre) : une fois par clé, élargir autour du centre, jamais
  // resserrer -- même règle que les fournisseurs natifs (`reveal.ts`).
  const revealKey = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !reveal || reveal.key === revealKey.current) return;
    revealKey.current = reveal.key;
    const div = map.getDiv();
    const zoom = zoomToReveal(centerRef.current, reveal.points, { width: div.clientWidth, height: Math.max(1, div.clientHeight - insetRef.current) });
    const current = map.getZoom();
    if (zoom === null || current === undefined || zoom >= current) return;
    skipNextIdle.current = true;
    map.setCenter({ lat: centerRef.current.latitude, lng: centerRef.current.longitude });
    map.setZoom(zoom);
    if (insetRef.current) map.panBy(0, insetRef.current / 2);
  }, [ready, reveal]);

  // Thème de l'app (15 novembre) : style sombre de Google, ou le style par défaut.
  useEffect(() => {
    if (!ready) return;
    mapRef.current?.setOptions({ styles: appearance === 'light' ? null : GOOGLE_DARK_STYLE });
  }, [ready, appearance]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || typeof window === 'undefined') return undefined;
    const maps = window.google?.maps;
    if (!maps) return undefined;

    polylineRef.current?.setMap(null);
    polylineRef.current = route
      ? new maps.Polyline({
          path: route.points.map((point) => ({ lat: point.latitude, lng: point.longitude })),
          map,
          strokeColor: '#0A7D3D',
          strokeWeight: 4,
        })
      : null;

    return () => {
      polylineRef.current?.setMap(null);
    };
  }, [ready, route]);

  // Un composant par repère, créé une fois et déplacé ensuite : la moto glisse d'une position à
  // la suivante (14 novembre, `glide.ts`) au lieu d'être recréée à chaque mise à jour.
  const map = ready ? mapRef.current : null;
  return (
    <View ref={containerRef} style={style ?? styles.fill}>
      {map ? markers.map((marker) => <WebMarker key={marker.id} map={map} marker={marker} />) : null}
    </View>
  );
}

function WebMarker({ map, marker }: { map: GoogleMap; marker: MapMarker }) {
  const instance = useRef<GoogleMarker | null>(null);
  const position = useGlidingPosition(marker.position, marker.kind === 'driver');

  useEffect(() => {
    const maps = typeof window === 'undefined' ? undefined : window.google?.maps;
    if (!maps) return undefined;
    instance.current = new maps.Marker({
      position: { lat: marker.position.latitude, lng: marker.position.longitude },
      map,
      title: marker.label,
      icon: markerIconUrl(marker.kind, marker.inactive),
    });
    return () => {
      instance.current?.setMap(null);
      instance.current = null;
    };
    // Recréé seulement si la carte, le rôle ou l'état (à l'arrêt) changent ; position et libellé se
    // mettent à jour en place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, marker.kind, marker.inactive]);

  useEffect(() => {
    instance.current?.setPosition({ lat: position.latitude, lng: position.longitude });
  }, [position]);

  useEffect(() => {
    instance.current?.setTitle(marker.label ?? null);
  }, [marker.label]);

  return null;
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
