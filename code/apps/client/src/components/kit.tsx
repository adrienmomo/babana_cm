import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSurfaceStyle } from '@babana/ui';

/**
 * Briques des écrans (29 novembre) : elles vivent dans `@babana/ui` (`kit.tsx`), partagées avec
 * l'app Chauffeur ; ici seulement la carte. Elle n'entre plus en cascade (4 décembre) : une animation
 * d'entrée qui ne s'exécute pas laisse la carte invisible (`test/config/no-layout-animations.test.ts`).
 */
export { BigFigure, Chip, IconTile, SectionLabel, type Tone } from '@babana/ui';

/** Carte bordée. */
export function Card({
  children,
  style,
  testID,
  tone,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** `brand` : la carte vedette d'un écran (le solde, la note retenue), fond teal pâle. */
  tone?: 'brand';
}) {
  const surface = useSurfaceStyle(tone);
  return (
    <View testID={testID} style={[surface, style]}>
      {children}
    </View>
  );
}
