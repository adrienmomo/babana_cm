import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import type { MapViewProps } from '../../types';
import { buildLeafletHtml, updateScript, type TileCacheSettings } from './leafletHtml';
import { zoomToReveal } from '../../reveal';
import { subscribeMapCacheClear } from '../../mapCache';

/**
 * Carte Leaflet / OpenStreetMap dans une WebView -- aucun SDK Google Maps, donc aucune clé pour la
 * carte elle-même. Même contrat que `GoogleMapView` (`MapViewProps`) : aucun écran ne change. La
 * recherche de lieu et la navigation restent celles du fournisseur Google (`activeProvider.ts`).
 *
 * Importe `react-native-webview` : autorisé par le lint sous `providers/` uniquement.
 *
 * La page n'est chargée qu'une fois (`source.html` figé au premier rendu, `useMemo` sans
 * dépendance) : ce sont les mises à jour de props qui sont injectées ensuite -- recharger la page à
 * chaque position du chauffeur referait télécharger Leaflet et les tuiles sur un forfait compté.
 */
export interface OsmMapViewProps extends MapViewProps {
  tileUrlTemplate: string;
  tileAttribution: string;
  /** Tuiles gardées par la page (`tileCache.ts`). Absent : chargées par Leaflet, sans garde. */
  tileCache?: TileCacheSettings;
}

export function OsmMapView({ center, markers = [], route, onRegionChange, frameRoute, appearance = 'light', recenterSignal, followHeading, reveal, bottomInset = 0, style, tileUrlTemplate, tileAttribution, tileCache }: OsmMapViewProps) {
  const webViewRef = useRef<{ injectJavaScript: (script: string) => void } | null>(null);
  const loaded = useRef(false);

  // Figé au premier rendu, volontairement.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => buildLeafletHtml({ tileUrlTemplate, tileAttribution, tileCache, center, markers, route, frameRoute, appearance, followHeading }), []);

  // Motos proches révélées (7 décembre) : le zoom est calculé ici, à la taille réelle de la carte
  // (`zoomToReveal`, commun aux trois fournisseurs) ; la page ne fait que l'appliquer, une fois par
  // clé. Une clé reçue avant la taille de la carte part dès que celle-ci est connue.
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const revealState = useMemo(() => {
    if (!reveal || !size) return undefined;
    // Les motos se montrent dans la partie visible, au-dessus d'une feuille.
    const zoom = zoomToReveal(center, reveal.points, { width: size.width, height: Math.max(1, size.height - bottomInset) });
    return zoom === null ? undefined : { key: reveal.key, zoom };
    // Calculé pour une clé, au centre de ce moment-là : un centre qui bouge ensuite ne recadre pas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal?.key, size]);

  const push = useCallback(() => {
    if (!loaded.current) return;
    webViewRef.current?.injectJavaScript(updateScript({ center, markers, route, frameRoute, appearance, recenterSignal, followHeading, reveal: revealState, bottomInset }));
  }, [center, markers, route, frameRoute, appearance, recenterSignal, followHeading, revealState, bottomInset]);

  // Premier rendu : la page porte déjà l'état initial. Ensuite, chaque changement est poussé.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    push();
  }, [push]);

  // Une carte redimensionnée (27 décembre, feuilles qu'on baisse) : la page reprend sa taille. La
  // première mesure n'est qu'une mise en place -- la page s'est déjà ouverte à cette taille.
  const measured = useRef<{ width: number; height: number } | null>(null);
  useEffect(() => {
    if (!size) return;
    const previous = measured.current;
    measured.current = size;
    if (!previous || (previous.width === size.width && previous.height === size.height)) return;
    webViewRef.current?.injectJavaScript('window.babanaResize && window.babanaResize(); true;');
  }, [size]);

  // « Vider le cache de la carte » (Paramètres) : la page vide son magasin de tuiles.
  useEffect(
    () =>
      subscribeMapCacheClear(() => {
        webViewRef.current?.injectJavaScript('window.babanaClearTiles && window.babanaClearTiles(); true;');
      }),
    []
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let message: { type?: string; latitude?: number; longitude?: number };
      try {
        message = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (message.type === 'moveend' && typeof message.latitude === 'number' && typeof message.longitude === 'number') {
        onRegionChange?.({ latitude: message.latitude, longitude: message.longitude });
      }
    },
    [onRegionChange]
  );

  return (
    <View
      testID="osm-map"
      style={[styles.fill, style]}
      onLayout={(event) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
    >
      <WebView
        ref={(instance) => {
          webViewRef.current = instance;
        }}
        originWhitelist={['https://*', 'about:*']}
        source={{ html, baseUrl: 'https://localhost/' }}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        setSupportMultipleWindows={false}
        onLoadEnd={() => {
          loaded.current = true;
          push();
        }}
        onMessage={onMessage}
        style={styles.fill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
