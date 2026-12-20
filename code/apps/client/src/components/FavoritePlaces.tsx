import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import type { http } from '@babana/contracts';
import { makeStyles } from '@babana/ui';
import { fetchPlaces, PLACE_GLYPHS, placeName, placeToPoint } from '../places';
import type { RidePoint } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * Adresses enregistrées sur l'accueil (FAVORITE-PLACES, 20 décembre, sur le modèle de Yango) : une
 * rangée de pastilles -- Maison, Travail, puis les lieux nommés. Une adresse enregistrée se touche
 * comme une destination récente ; Maison ou Travail manquant propose de l'ajouter. Relue à chaque
 * `reloadSignal` ; un échec (hors connexion) n'affiche rien, la recherche reste là.
 */
export function FavoritePlaces({
  reloadSignal,
  onSelect,
  onAdd,
}: {
  reloadSignal: number;
  onSelect: (point: RidePoint) => void;
  onAdd: (kind: 'home' | 'work') => void;
}) {
  const styles = useStyles();
  useLocale();
  const [places, setPlaces] = useState<http.ClientPlace[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPlaces()
      .then((loaded) => {
        if (!cancelled) setPlaces(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reloadSignal]);

  if (!places) return null;
  const missing = (['home', 'work'] as const).filter((kind) => !places.some((place) => place.kind === kind));

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} testID="favorite-places">
      {places.map((place) => (
        <Pressable
          key={place.id}
          testID={`favorite-place-${place.id}`}
          accessibilityRole="button"
          accessibilityLabel={`${placeName(place)}, ${place.label}`}
          onPress={() => onSelect(placeToPoint(place))}
          style={({ pressed }) => [styles.chip, pressed ? styles.pressed : null]}
        >
          <Text style={styles.glyph}>{PLACE_GLYPHS[place.kind]}</Text>
          <Text style={styles.label} numberOfLines={1}>
            {placeName(place)}
          </Text>
        </Pressable>
      ))}
      {missing.map((kind) => (
        <Pressable
          key={kind}
          testID={`favorite-add-${kind}`}
          accessibilityRole="button"
          onPress={() => onAdd(kind)}
          style={({ pressed }) => [styles.chip, styles.addChip, pressed ? styles.pressed : null]}
        >
          <Text style={styles.glyph}>{PLACE_GLYPHS[kind]}</Text>
          <Text style={styles.addLabel}>{kind === 'home' ? t('Ajouter Maison') : t('Ajouter Travail')}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  row: { gap: 8, paddingVertical: 4 },
  chip: {
    minHeight: 40,
    maxWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  addChip: { borderStyle: 'dashed', borderColor: c.borderStrong },
  pressed: { opacity: 0.7 },
  glyph: { fontSize: 15 },
  label: { color: c.ink, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  addLabel: { color: c.inkSoft, fontSize: 14, fontWeight: '600' },
}));
