import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { fetchRecentDestinations } from '../recentDestinations';
import type { RidePoint } from '../navigation/types';
import { PlaceRow } from './PlaceRow';
import { t, useLocale } from '@babana/i18n';

/**
 * Destinations récentes : une ligne par lieu, touchée d'un doigt (10 décembre, sur le modèle de
 * Yango -- l'accueil et « Votre trajet » les montrent avant toute saisie). Chargées une fois ; un
 * échec (hors connexion, serveur) n'affiche simplement rien -- la recherche reste là.
 */
export function RecentDestinations({ onSelect }: { onSelect: (point: RidePoint) => void }) {
  useLocale();
  const [points, setPoints] = useState<RidePoint[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchRecentDestinations()
      .then((loaded) => {
        if (!cancelled) setPoints(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (points.length === 0) return null;

  return (
    <View testID="recent-destinations">
      {points.map((point, index) => (
        <PlaceRow
          key={point.label}
          testID={`recent-destination-${index}`}
          glyph="🕘"
          // « vers » marque une approximation au moment de la désignation ; ici c'est un lieu connu.
          title={point.label.replace(/^vers\s+/i, '')}
          subtitle={t('Course récente')}
          onPress={() => onSelect(point)}
        />
      ))}
    </View>
  );
}
