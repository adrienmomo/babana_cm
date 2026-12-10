import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { makeStyles } from '@babana/ui';

/**
 * Une ligne de lieu (10 décembre, « Votre trajet » sur le modèle de Yango) : un pictogramme, le
 * nom, une seconde ligne (adresse, ou ce que fait la ligne), et à droite une distance. Partagée par
 * les destinations récentes, les résultats de recherche et « Votre position ».
 */
export function PlaceRow({
  testID,
  glyph,
  title,
  subtitle,
  trailing,
  tone = 'neutral',
  onPress,
  disabled = false,
}: {
  testID?: string;
  glyph: string;
  title: string;
  subtitle?: string | null;
  trailing?: string | null;
  /** `warning` : la seconde ligne dit un échec (« Localisation refusée »). */
  tone?: 'neutral' | 'warning';
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.glyphBox}>
        <Text style={styles.glyph}>{glyph}</Text>
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, tone === 'warning' ? styles.subtitleWarning : null]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <Text style={styles.trailing}>{trailing}</Text> : null}
    </Pressable>
  );
}

/** Ligne grise pendant un chargement : la liste garde sa forme, rien ne saute à l'arrivée des résultats. */
export function PlaceRowSkeleton({ testID }: { testID?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.row} testID={testID}>
      <View style={[styles.glyphBox, styles.skeleton]} />
      <View style={styles.text}>
        <View style={[styles.skeletonLine, styles.skeleton]} />
        <View style={[styles.skeletonLineShort, styles.skeleton]} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  rowPressed: { backgroundColor: c.surfaceMuted },
  glyphBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.surfaceMuted,
  },
  glyph: { fontSize: 17, color: c.inkSoft },
  text: { flex: 1, gap: 2 },
  title: { color: c.ink, fontSize: 16, fontWeight: '600' },
  subtitle: { color: c.muted, fontSize: 13 },
  subtitleWarning: { color: c.warningText },
  trailing: { color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  skeleton: { backgroundColor: c.border },
  skeletonLine: { height: 12, width: '70%', borderRadius: 6 },
  skeletonLineShort: { height: 10, width: '45%', borderRadius: 5, marginTop: 6 },
}));
