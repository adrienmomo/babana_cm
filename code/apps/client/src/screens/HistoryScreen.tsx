import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Appear, Button, Chip, makeStyles, type Tone } from '@babana/ui';
import { asRideId } from '@babana/navigation';
import { ApiError, translateApiError } from '@babana/api-client';
import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { RideChat } from '../components/RideChat';
import { formatMoney, formatRideDate } from '../format';
import type { ClientParamList } from '../navigation/types';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * « Mes courses » (L6-10, version minimale de démonstration). Les courses terminées, de la plus
 * récente à la plus ancienne, chargées page par page (la taille est fixée par le serveur) : jamais
 * tout l'historique au premier affichage. Une course payée ouvre sa facture.
 */

type Props = NativeStackScreenProps<ClientParamList, 'History'>;

export const STATUS_LABELS: Record<http.RideHistoryStatus, string> = {
  settled: tl('Payée'),
  completed: tl('Terminée'),
  cancelled: tl('Annulée'),
};

const STATUS_TONES: Record<http.RideHistoryStatus, Tone> = { settled: 'brand', completed: 'neutral', cancelled: 'danger' };

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'loaded' };

export function HistoryScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const [chatRide, setChatRide] = useState<string | null>(null);
  const [rides, setRides] = useState<http.RideHistoryEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(async (cursor: string | null) => {
    return (await apiClient.request('rideHistory', { query: cursor ? { cursor } : {} })) as http.RideHistoryResponse;
  }, []);

  const loadFirst = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const page = await fetchPage(null);
      setRides(page.rides);
      setNextCursor(page.nextCursor);
      setState({ status: 'loaded' });
    } catch (cause) {
      setState({
        status: 'error',
        message: cause instanceof ApiError ? translateApiError(cause) : t('Impossible de charger vos courses. Réessayez.'),
      });
    }
  }, [fetchPage]);

  useEffect(() => {
    loadFirst();
  }, [loadFirst]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchPage(nextCursor);
      setRides((current) => [...current, ...page.rides]);
      setNextCursor(page.nextCursor);
    } catch {
      // La page suivante se redemande au prochain défilement : rien de perdu de ce qui est affiché.
    } finally {
      setLoadingMore(false);
    }
  }

  if (state.status === 'loading') {
    return (
      <View style={styles.centered} testID="history-loading">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <View style={styles.centered} testID="history-error">
        <Text style={styles.error}>{state.message}</Text>
        <Button label={t('Réessayer')} variant="secondary" onPress={loadFirst} testID="history-retry" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
    {chatRide ? <RideChat rideId={asRideId(chatRide)} onClose={() => setChatRide(null)} readOnly /> : null}
    <FlatList
      testID="history-list"
      style={styles.container}
      contentContainerStyle={rides.length === 0 ? styles.centered : styles.content}
      data={rides}
      keyExtractor={(ride) => ride.id}
      onEndReached={loadMore}
      onEndReachedThreshold={0.5}
      ListEmptyComponent={
        <Text style={styles.empty} testID="history-empty">
          {t('Aucune course pour le moment.')}
        </Text>
      }
      ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.footer} /> : null}
      renderItem={({ item, index }) => (
        <Appear index={index}>
          <Pressable
            testID={`history-row-${item.id}`}
            disabled={!item.invoiceAvailable}
            onPress={() => navigation.navigate('Invoice', { rideId: asRideId(item.id) })}
            style={styles.row}
          >
            {item.thirdParty ? <Text style={styles.place}>{t('Course commandée pour un tiers')}</Text> : null}
            <View style={styles.rowHeader}>
              <Text style={styles.date}>{formatRideDate(item.requestedAt)}</Text>
              <Chip label={t(STATUS_LABELS[item.status])} tone={STATUS_TONES[item.status]} />
            </View>
            {/* Maquette Stitch (29 novembre) : départ et arrivée en itinéraire vertical, le montant à droite. */}
            <View style={styles.body}>
              <View style={styles.route}>
                <View style={styles.stop}>
                  <View style={[styles.dot, styles.dotFrom]} />
                  <Text style={styles.place} numberOfLines={1}>
                    {item.pickupLabel ?? t('Départ')}
                  </Text>
                </View>
                <View style={styles.connector} />
                <View style={styles.stop}>
                  <View style={[styles.dot, styles.dotTo]} />
                  <Text style={styles.place} numberOfLines={1}>
                    {item.dropoffLabel ?? t('Arrivée')}
                  </Text>
                </View>
              </View>
              <Text style={[styles.amount, item.status === 'cancelled' ? styles.amountCancelled : null]}>
                {item.status === 'cancelled' ? '—' : formatMoney(item.amount)}
              </Text>
            </View>
            {item.invoiceAvailable ? <Text style={styles.invoiceLink}>{t('Voir la facture ›')}</Text> : null}
          </Pressable>
          {item.chatAvailable ? <Button label={t('Conversation')} variant="secondary" onPress={() => setChatRide(item.id)} /> : null}
          {/* RIDE-REPORT (20 décembre) : objet oublié, prix contesté, comportement, détour. */}
          <Pressable
            testID={`history-${item.id}-report`}
            accessibilityRole="button"
            onPress={() =>
              navigation.navigate('RideReport', {
                rideId: item.id,
                rideLabel: `${formatRideDate(item.requestedAt)} · ${item.pickupLabel ?? t('Départ')} → ${item.dropoffLabel ?? t('Arrivée')}`,
              })
            }
            style={styles.reportLink}
          >
            <Text style={styles.reportLabel}>{t('Signaler un problème')}</Text>
          </Pressable>
        </Appear>
      )}
    />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  reportLink: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 4 },
  reportLabel: { color: c.muted, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, gap: 12 },
  centered: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  row: {
    gap: 10,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  date: { color: c.muted, fontSize: 13, fontWeight: '600' },
  body: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  route: { flex: 1 },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotFrom: { backgroundColor: c.brand },
  dotTo: { backgroundColor: c.ink },
  connector: { width: 2, height: 10, marginLeft: 4, backgroundColor: c.border },
  place: { flex: 1, color: c.ink, fontSize: 15, fontWeight: '600' },
  amount: { color: c.ink, fontSize: 17, fontWeight: '800' },
  amountCancelled: { color: c.muted },
  invoiceLink: { color: c.brandText, fontWeight: '700', alignSelf: 'flex-end' },
  empty: { color: c.muted },
  error: { color: c.dangerText, textAlign: 'center' },
  footer: { marginVertical: 12 },
}));
