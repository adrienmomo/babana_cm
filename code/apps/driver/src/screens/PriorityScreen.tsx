import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Appear } from '@babana/ui';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { apiClient, authClient } from '../auth';
import { PriorityBar, newDriverPointsLocked } from '../components/PriorityBar';
import { formatLocalDay } from '../format';
import { makeStyles } from '../theme';
import { Card, IconTile, SectionLabel, type Tone } from '../components/kit';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Ma priorité » (19 novembre) : ouverte depuis la carte et depuis le profil. Le total, la barre
 * par sorte de points, puis le détail de chacune -- valeurs et maximums tels que le serveur les
 * envoie (`driverPriority` de `GET /me`), relus à l'ouverture. « Courses acceptées » ouvre le
 * journal des points, « Note des clients » le calcul des points de note.
 */
type Props = NativeStackScreenProps<DriverParamList, 'Priority'>;

type Detail = {
  key: 'rides' | 'stars' | 'new';
  title: string;
  value: string;
  ratio: number;
  text: string;
  locked?: boolean;
  target?: 'RidePoints' | 'StarPoints';
};

/** Même couleur par sorte de points que la barre du total (`PriorityBar`). */
const DETAIL_GLYPHS: Record<Detail['key'], string> = { rides: '✓', stars: '★', new: '+' };
const DETAIL_TONES: Record<Detail['key'], Tone> = { rides: 'brand', stars: 'warning', new: 'neutral' };

/** Part remplie d'une jauge : un dessin des chiffres du serveur, rien de recalculé. */
function share(points: number, max: number): number {
  return max > 0 ? Math.min(1, Math.max(0, points / max)) : 0;
}

export function PriorityScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const [priority, setPriority] = useState<http.DriverPriority | undefined>(() => authClient.getUser()?.driverPriority);

  useEffect(() => {
    let cancelled = false;
    authClient.refreshUser(apiClient).then(
      (state) => {
        if (!cancelled && state.user?.driverPriority) setPriority(state.user.driverPriority);
      },
      () => undefined // hors connexion : celle de la session reste affichée
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (!priority) {
    return (
      <View style={[styles.container, styles.empty]} testID="priority-unavailable">
        <Text style={styles.muted}>{t("Votre priorité n'est pas disponible pour le moment.")}</Text>
      </View>
    );
  }

  const locked = newDriverPointsLocked(priority);
  const allDetails: Detail[] = [
    {
      key: 'rides',
      title: t('Courses acceptées'),
      value: `${priority.ridePoints} / ${priority.ridePointsMax}`,
      ratio: share(priority.ridePoints, priority.ridePointsMax),
      text: t('Une proposition laissée sans réponse ou une course acceptée puis annulée fait perdre des points. Chaque course terminée en rend.'),
      target: 'RidePoints',
    },
    {
      key: 'stars',
      title: t('Note des clients'),
      value: `${priority.starPoints} / ${priority.starPointsMax}`,
      ratio: share(priority.starPoints, priority.starPointsMax),
      text: t('Une bonne note moyenne de vos clients vous rapporte des points.'),
      target: 'StarPoints',
    },
    {
      key: 'new',
      title: t('Nouveau chauffeur'),
      value: `${priority.newDriverPoints} / ${priority.newDriverPointsMax}`,
      ratio: share(priority.newDriverPoints, priority.newDriverPointsMax),
      text: locked
        ? t('Période de bienvenue terminée : ces points sont verrouillés.')
        : priority.newDriverUntil
        ? t("Bonus de bienvenue jusqu'au {date}.", { date: formatLocalDay(priority.newDriverUntil) })
        : t('Bonus de bienvenue.'),
      locked,
    },
  ];
  const details = allDetails.filter((detail) => detail.key !== 'new' || priority.newDriverPointsMax > 0);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="priority-screen">
      {/* Maquette Stitch (29 novembre) : le total en carte vedette, chaque sorte de points en
          carte avec sa tuile et sa propre jauge. */}
      <Card tone="brand" index={0}>
        <SectionLabel>{t('Votre priorité')}</SectionLabel>
        <Text testID="priority-total" style={styles.total}>
          {priority.total}
          <Text style={styles.totalMax}>{t(' / {max} points', { max: priority.max })}</Text>
        </Text>
        <PriorityBar priority={priority} />
        <Text style={styles.muted}>
          {t(
            "Un chauffeur tout près du client reçoit la course en premier. Sinon, elle est proposée d'abord au chauffeur qui a le plus de points."
          )}
        </Text>
      </Card>

      {details.map((detail, rowIndex) => {
        const target = detail.target;
        return (
          <Appear index={rowIndex + 1} key={detail.key}>
            <Pressable
              testID={`priority-detail-${detail.key}`}
              accessibilityRole={target ? 'button' : undefined}
              disabled={!target}
              onPress={target ? () => navigation.navigate(target) : undefined}
              style={({ pressed }) => [styles.card, detail.locked ? styles.lockedCard : null, pressed ? styles.pressed : null]}
            >
              <View style={styles.detailHeader}>
                <IconTile
                  glyph={detail.locked ? '🔒' : DETAIL_GLYPHS[detail.key]}
                  tone={detail.locked ? 'neutral' : DETAIL_TONES[detail.key]}
                />
                <Text style={[styles.detailTitle, detail.locked ? styles.lockedText : null]}>{detail.title}</Text>
                <View style={styles.detailEnd}>
                  <Text style={[styles.detailValue, detail.locked ? styles.lockedText : null]}>{detail.value}</Text>
                  {target ? <Text style={styles.chevron}>›</Text> : null}
                </View>
              </View>
              <View style={styles.meter}>
                <View
                  style={[
                    styles.meterFill,
                    { width: `${detail.ratio * 100}%` },
                    detail.locked ? styles.meterLocked : styles[`meter_${detail.key}`],
                  ]}
                />
              </View>
              <Text style={styles.muted}>{detail.text}</Text>
            </Pressable>
          </Appear>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    backgroundColor: c.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    padding: 16,
    gap: 12,
  },
  lockedCard: { backgroundColor: c.surfaceMuted },
  caption: { color: c.muted, fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  total: { color: c.ink, fontSize: 44, fontWeight: '800', letterSpacing: -0.8 },
  totalMax: { color: c.muted, fontSize: 18, fontWeight: '600' },
  detailHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  detailTitle: { color: c.ink, fontSize: 16, fontWeight: '700', flex: 1 },
  meter: { height: 6, borderRadius: 3, backgroundColor: c.surfaceMuted, overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3 },
  meter_rides: { backgroundColor: c.brand },
  meter_stars: { backgroundColor: c.warning },
  meter_new: { backgroundColor: c.info },
  meterLocked: { backgroundColor: c.borderStrong },
  detailValue: { color: c.ink, fontSize: 17, fontWeight: '700' },
  lockedText: { color: c.muted },
  pressed: { opacity: 0.7 },
  detailEnd: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chevron: { color: c.subtle, fontSize: 24 },
  muted: { color: c.muted, fontSize: 14, lineHeight: 20 },
}));
