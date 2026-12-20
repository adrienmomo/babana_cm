import React from 'react';
import { Pressable, View } from 'react-native';
import { makeStyles, shadow } from '../theme';
import { t, useLocale } from '@babana/i18n';

/**
 * Recentrer la carte sur le chauffeur (28 novembre) : au-dessus du bouton de sécurité, en bas à
 * droite. Une cible dessinée (anneau et point) -- aucune image, aucune police d'icônes.
 */
export const RECENTER_BUTTON_SIZE = 48;

export function RecenterButton({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  useLocale();
  return (
    <Pressable
      testID="map-recenter"
      accessibilityRole="button"
      accessibilityLabel={t('Recentrer la carte sur ma position')}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}
    >
      <View style={styles.ring}>
        <View style={styles.dot} />
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  button: {
    width: RECENTER_BUTTON_SIZE,
    height: RECENTER_BUTTON_SIZE,
    borderRadius: RECENTER_BUTTON_SIZE / 2,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  pressed: { backgroundColor: c.surfaceMuted },
  ring: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2.5,
    borderColor: c.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.ink },
}));
