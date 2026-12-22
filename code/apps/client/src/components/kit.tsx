import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { Appear, useSurfaceStyle } from '@babana/ui';

/**
 * Briques des écrans (29 novembre) : elles vivent dans `@babana/ui` (`kit.tsx`), partagées avec
 * l'app Chauffeur ; ici seulement la carte. Elle entre de nouveau en cascade (22 décembre) par
 * `Appear`, qui part d'un état visible et se rend dans son état final si l'animation ne
 * s'exécute pas (écran blanc du 4 décembre).
 */
export { BigFigure, Chip, IconTile, SectionLabel, type Tone } from '@babana/ui';

/** Carte bordée, qui entre en cascade (`index`). */
export function Card({
  children,
  index = 0,
  style,
  testID,
  tone,
}: {
  children: React.ReactNode;
  /** Rang de la carte dans l'écran : chaque carte entre un peu après la précédente. */
  index?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** `brand` : la carte vedette d'un écran (le solde, la note retenue), fond teal pâle. */
  tone?: 'brand';
}) {
  const surface = useSurfaceStyle(tone);
  return (
    <Appear index={index} testID={testID} style={[surface, style]}>
      {children}
    </Appear>
  );
}
