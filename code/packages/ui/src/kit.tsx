import React from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { makeStyles } from './theme';

/**
 * Briques des écrans des deux apps, d'après les maquettes Stitch (29 novembre) : petits intitulés
 * en capitales, chiffres en grand, cartes bordées, pastilles d'état, tuiles d'icône. Un écran
 * compose ces briques au lieu de redessiner sa propre carte -- c'est ce qui fait que les écrans se
 * ressemblent d'une app à l'autre.
 *
 * Rien d'animé ici (ce paquet reste compatible avec l'export web sans Reanimated) : chaque app
 * habille `Surface` de ses propres entrées en cascade (`components/kit.tsx`).
 *
 * Aucune bibliothèque d'icônes dans le dépôt (pas de dépendance nouvelle sans nécessité) : les
 * tuiles portent un glyphe texte, teinté par le ton de la tuile.
 */

export type Tone = 'brand' | 'neutral' | 'warning' | 'danger';

/** Intitulé de section : petites capitales espacées, discret. */
export function SectionLabel({ children, trailing, testID }: { children: string; trailing?: React.ReactNode; testID?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.labelRow}>
      <Text style={styles.label} testID={testID} accessibilityRole="header">
        {children.toLocaleUpperCase('fr-FR')}
      </Text>
      {trailing}
    </View>
  );
}

/** Grand montant ou score, avec son unité en plus petit : « 18 450 FCFA », « 84 / 100 ». */
export function BigFigure({
  value,
  unit,
  testID,
  danger,
  size = 40,
}: {
  value: string;
  unit?: string;
  testID?: string;
  danger?: boolean;
  size?: number;
}) {
  const styles = useStyles();
  return (
    <View style={styles.figureRow}>
      <Text
        testID={testID}
        style={[styles.figure, { fontSize: size }, danger ? styles.dangerText : null]}
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        {value}
      </Text>
      {unit ? <Text style={[styles.unit, danger ? styles.dangerText : null]}>{unit}</Text> : null}
    </View>
  );
}

/** Pastille d'état : « En attente », « Validé », « À corriger »… Le ton, jamais la couleur seule. */
export function Chip({
  label,
  tone = 'neutral',
  testID,
  style,
}: {
  label: string;
  tone?: Tone;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  return (
    <View testID={testID} style={[styles.chip, styles[`chip_${tone}`], style]}>
      <Text style={[styles.chipText, styles[`chipText_${tone}`]]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Tuile carrée arrondie devant une ligne : un glyphe, teinté par le ton. */
export function IconTile({ glyph, tone = 'brand', size = 40 }: { glyph: string; tone?: Tone; size?: number }) {
  const styles = useStyles();
  return (
    <View style={[styles.tile, styles[`chip_${tone}`], { width: size, height: size, borderRadius: size * 0.3 }]}>
      <Text style={[styles.tileGlyph, styles[`chipText_${tone}`], { fontSize: size * 0.45 }]}>{glyph}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  label: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.1 },
  card: {
    backgroundColor: c.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    padding: 16,
    gap: 12,
  },
  cardBrand: { backgroundColor: c.brandSoft, borderColor: c.brandBorder },
  figureRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  figure: { color: c.ink, fontWeight: '800', letterSpacing: -0.8, flexShrink: 1 },
  unit: { color: c.brandText, fontSize: 16, fontWeight: '700' },
  dangerText: { color: c.dangerText },
  chip: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: '700' },
  chip_brand: { backgroundColor: c.brandSoft, borderColor: c.brandBorder },
  chip_neutral: { backgroundColor: c.surfaceMuted, borderColor: c.border },
  chip_warning: { backgroundColor: c.warningSoft, borderColor: c.warningBorder },
  chip_danger: { backgroundColor: c.dangerSoft, borderColor: c.dangerBorder },
  chipText_brand: { color: c.brandText },
  chipText_neutral: { color: c.inkSoft },
  chipText_warning: { color: c.warningText },
  chipText_danger: { color: c.dangerText },
  tile: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  tileGlyph: { fontWeight: '800' },
}));

/** Style d'une carte bordée -- `tone: 'brand'` pour la carte vedette d'un écran (fond teal pâle). */
export function useSurfaceStyle(tone?: 'brand'): StyleProp<ViewStyle> {
  const styles = useStyles();
  return [styles.card, tone === 'brand' ? styles.cardBrand : null];
}

/** Carte bordée, immobile. */
export function Surface({
  children,
  style,
  testID,
  tone,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  tone?: 'brand';
}) {
  const surface = useSurfaceStyle(tone);
  return (
    <View testID={testID} style={[surface, style]}>
      {children}
    </View>
  );
}
