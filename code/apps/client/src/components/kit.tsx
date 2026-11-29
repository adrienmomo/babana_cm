import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSurfaceStyle } from '@babana/ui';
import { enterUp, layout } from '../motion';

/**
 * Briques des écrans (29 novembre) : elles vivent dans `@babana/ui` (`kit.tsx`), partagées avec
 * l'app Chauffeur ; ici seulement la carte animée -- elle entre en cascade et glisse quand sa taille
 * change (Reanimated, propre à chaque app).
 */
export { BigFigure, Chip, IconTile, SectionLabel, type Tone } from '@babana/ui';

/** Carte bordée, qui entre en cascade (`index`) et glisse quand sa taille change. */
export function Card({
  children,
  index = 0,
  style,
  testID,
  tone,
}: {
  children: React.ReactNode;
  index?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** `brand` : la carte vedette d'un écran (le solde, la note retenue), fond teal pâle. */
  tone?: 'brand';
}) {
  const surface = useSurfaceStyle(tone);
  return (
    <Animated.View testID={testID} entering={enterUp(index)} layout={layout} style={[surface, style]}>
      {children}
    </Animated.View>
  );
}
