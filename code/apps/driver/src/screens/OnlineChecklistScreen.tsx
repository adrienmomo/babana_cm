import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { makeStyles } from '../theme';
import { Card, IconTile } from '../components/kit';
import { blockerLine, type BlockerLine } from '../onlineBlockerActions';
import { refreshOnlineReadiness, resolveDeviceBlocker } from '../onlineReadiness';
import { useOnlineReadiness } from '../useOnlineReadiness';
import { takeSelfie } from '../selfie';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Pour passer en ligne » (1er décembre) : ouvert par la barre rouge de l'accueil et par la
 * bascule grisée. Une ligne par motif (`onlineReadiness.ts`), chacune ouvre ce qui le règle --
 * réglage du téléphone, fenêtre de permission, selfie, solde, profil. La liste se relit au retour
 * (réglages, autre écran) : une ligne réglée disparaît d'elle-même.
 */
type Props = NativeStackScreenProps<DriverParamList, 'OnlineChecklist'>;

export function OnlineChecklistScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const { blockers } = useOnlineReadiness(navigation);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(line: BlockerLine) {
    setError(null);
    const { action } = line;
    if (action.kind === 'navigate') {
      navigation.navigate(action.route);
      return;
    }
    setBusy(line.key);
    try {
      if (action.kind === 'device') {
        await resolveDeviceBlocker(action.code);
      } else {
        const outcome = await takeSelfie();
        if (outcome.kind === 'too-heavy') setError(t('La photo est trop lourde. Reprenez-la.'));
      }
    } catch {
      setError(t("Le selfie n'a pas pu être envoyé. Réessayez."));
    } finally {
      setBusy(null);
      await refreshOnlineReadiness();
    }
  }

  if (blockers.length === 0) {
    return (
      <View style={[styles.container, styles.done]} testID="online-checklist-done">
        <IconTile glyph="✓" tone="brand" size={56} />
        <Text style={styles.doneTitle}>{t('Tout est en ordre')}</Text>
        <Text style={styles.doneText}>{t('Vous pouvez passer en ligne depuis la carte.')}</Text>
        <Pressable testID="online-checklist-back" accessibilityRole="button" onPress={() => navigation.goBack()} style={styles.backButton}>
          <Text style={styles.backLabel}>{t('Retour à la carte')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="online-checklist">
      <Text style={styles.intro}>
        {blockers.length === 1
          ? t('Une action est nécessaire avant de recevoir des courses.')
          : t('{count} actions sont nécessaires avant de recevoir des courses.', { count: blockers.length })}
      </Text>
      <Card style={styles.list}>
        {blockers.map((blocker, index) => {
          const line = blockerLine(blocker);
          return (
            <Animated.View key={line.key}>
              {index > 0 ? <View style={styles.separator} /> : null}
              <Pressable
                testID={`online-blocker-${line.key}`}
                accessibilityRole="button"
                accessibilityHint={line.detail}
                disabled={busy !== null}
                onPress={() => run(line)}
                style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
              >
                <IconTile glyph={line.glyph} tone="danger" />
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{busy === line.key ? t('Un instant…') : line.title}</Text>
                  <Text style={styles.rowDetail}>{line.detail}</Text>
                </View>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            </Animated.View>
          );
        })}
      </Card>
      {error ? (
        <Text style={styles.error} testID="online-checklist-error">
          {error}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, gap: 14 },
  intro: { color: c.inkSoft, fontSize: 15, paddingHorizontal: 4 },
  list: { paddingVertical: 4, gap: 0 },
  separator: { height: 1, backgroundColor: c.border, marginLeft: 52 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderRadius: 12 },
  rowPressed: { backgroundColor: c.surfaceMuted },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: c.ink, fontSize: 16, fontWeight: '700' },
  rowDetail: { color: c.muted, fontSize: 14 },
  chevron: { color: c.subtle, fontSize: 22 },
  error: { color: c.dangerText, textAlign: 'center' },
  done: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  doneTitle: { color: c.ink, fontSize: 20, fontWeight: '700' },
  doneText: { color: c.muted, fontSize: 15, textAlign: 'center' },
  backButton: { marginTop: 8, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 999, backgroundColor: c.brand },
  backLabel: { color: c.onBrand, fontWeight: '700', fontSize: 16 },
}));
