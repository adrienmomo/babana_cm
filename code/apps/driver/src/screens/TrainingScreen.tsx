import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { makeStyles } from '../theme';
import { Card, Chip } from '../components/kit';
import type { DriverParamList } from '../navigation/types';
import { plural, t, useLocale } from '@babana/i18n';

/**
 * « Se former » (TRAINING, 21 décembre ; « Formation » chez Yango Pro), ouvert depuis le profil :
 * les fiches que l'agence rédige dans le back-office, dans la langue du chauffeur. Une fiche se
 * déplie, puis « J'ai compris » la marque lue -- l'agence voit qui l'a lue. Une fiche se corrige
 * sans nouvelle version de l'app.
 */
type Props = NativeStackScreenProps<DriverParamList, 'Training'>;

type State = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; cards: http.TrainingCard[] };

/** « 2 à lire » sur la ligne du profil ; rien quand tout est lu. */
export function trainingSummary(cards: readonly http.TrainingCard[]): string | undefined {
  const unread = cards.filter((card) => !card.read).length;
  return unread > 0 ? t('{count} à lire', { count: unread }) : undefined;
}

export function TrainingScreen(_props: Props) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [openId, setOpenId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [failedId, setFailedId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const response = (await apiClient.request('training')) as http.TrainingResponse;
      setState({ status: 'loaded', cards: response.cards });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const understood = useCallback(
    async (id: number) => {
      setBusyId(id);
      setFailedId(null);
      try {
        const { card } = (await apiClient.request('markTrainingRead', { pathParams: { id: String(id) } })) as http.MarkTrainingReadResponse;
        setState((previous) =>
          previous.status === 'loaded' ? { status: 'loaded', cards: previous.cards.map((item) => (item.id === card.id ? card : item)) } : previous
        );
        setOpenId(null);
      } catch (error) {
        // Archivée par l'agence entre-temps : la liste relue ne la montre plus.
        if ((error as { code?: string }).code === 'TRAINING_CARD_NOT_FOUND') load();
        else setFailedId(id);
      } finally {
        setBusyId(null);
      }
    },
    [load]
  );

  if (state.status === 'loading') return <ActivityIndicator style={styles.loading} testID="training-loading" />;
  if (state.status === 'error') {
    return (
      <Pressable testID="training-error" accessibilityRole="button" onPress={load} style={styles.container}>
        <Text style={styles.muted}>{t('La formation n’a pas pu être chargée. Toucher pour réessayer.')}</Text>
      </Pressable>
    );
  }
  if (state.cards.length === 0) {
    return (
      <View style={[styles.container, styles.empty]} testID="training-empty">
        <Text style={styles.muted}>{t('Aucune fiche pour le moment.')}</Text>
      </View>
    );
  }

  const read = state.cards.filter((card) => card.read).length;
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="training">
      <Card tone="brand" style={styles.hero}>
        <Text style={styles.heroTitle}>{t('Les bons gestes, en quelques minutes')}</Text>
        <Text style={styles.progress} testID="training-progress">
          {plural(read, '{count} fiche lue sur {total}', '{count} fiches lues sur {total}', { total: state.cards.length })}
        </Text>
      </Card>
      {state.cards.map((card) => {
        const expanded = card.id === openId;
        return (
          <Card key={card.id} style={styles.card}>
            <Pressable
              testID={`training-${card.id}`}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setOpenId(expanded ? null : card.id)}
              style={styles.header}
            >
              <Text style={styles.title}>{card.title}</Text>
              {card.read ? <Chip label={t('✓ Lue')} tone="brand" style={styles.chip} testID={`training-${card.id}-read`} /> : null}
              <Text style={styles.chevron}>{expanded ? '−' : '+'}</Text>
            </Pressable>
            {expanded ? (
              <View style={styles.bodyBlock}>
                <Text style={styles.body} testID={`training-${card.id}-body`}>
                  {card.body}
                </Text>
                {card.read ? null : (
                  <Pressable
                    testID={`training-${card.id}-understood`}
                    accessibilityRole="button"
                    disabled={busyId === card.id}
                    onPress={() => understood(card.id)}
                    style={styles.button}
                  >
                    {busyId === card.id ? <ActivityIndicator /> : <Text style={styles.buttonLabel}>{t('J’ai compris')}</Text>}
                  </Pressable>
                )}
                {failedId === card.id ? (
                  <Text style={styles.error} testID={`training-${card.id}-failed`}>
                    {t('Pas de réseau. Réessayez.')}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </Card>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  loading: { paddingVertical: 32 },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  muted: { color: c.muted, fontSize: 15, textAlign: 'center', padding: 24 },
  hero: { gap: 6, paddingVertical: 18 },
  heroTitle: { color: c.ink, fontSize: 18, fontWeight: '800' },
  progress: { color: c.inkSoft, fontSize: 15, fontWeight: '600' },
  card: { paddingVertical: 4 },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  title: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  chip: { alignSelf: 'center' },
  chevron: { color: c.brandText, fontSize: 22, fontWeight: '700', width: 20, textAlign: 'center' },
  bodyBlock: { gap: 12, paddingBottom: 12 },
  body: { color: c.inkSoft, fontSize: 15, lineHeight: 22 },
  button: { minHeight: 50, borderRadius: 999, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { color: c.onBrand, fontSize: 16, fontWeight: '700' },
  error: { color: c.dangerText, fontSize: 14, textAlign: 'center' },
}));
