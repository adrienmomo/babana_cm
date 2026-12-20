import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button, StarRating } from '@babana/ui';
import { asRideId } from '@babana/navigation';
import { RideChat } from '../components/RideChat';
import { ApiError, translateApiError } from '@babana/api-client';
import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { offlineRunner } from '../offline';
import { formatMoney, formatRideDate } from '../format';
import { buttonLabelsOf, buttonsOf, makeStyles, radius } from '../theme';
import { Chip, type Tone } from '../components/kit';
import type { DriverParamList } from '../navigation/types';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * « Mes courses » du chauffeur (2 novembre) : ses courses terminées, de la plus récente à la plus
 * ancienne, page par page (`GET /drivers/me/rides`). Sur chacune, la note qu'il a donnée à son
 * client -- qu'il pose ou corrige d'un appui. Le droit de noter vient du serveur
 * (`clientRatingAllowed`, invariant 3) : une course annulée n'a pas d'étoiles.
 *
 * Une correction passe par la file hors connexion, comme à l'encaissement : affichée aussitôt,
 * rétablie seulement si le serveur la refuse.
 */
type Props = NativeStackScreenProps<DriverParamList, 'RideHistory'>;

export const DRIVER_STATUS_LABELS: Record<http.RideHistoryStatus, string> = {
  settled: tl('Encaissée'),
  completed: tl('Terminée'),
  cancelled: tl('Annulée'),
};

const STATUS_TONES: Record<http.RideHistoryStatus, Tone> = { settled: 'brand', completed: 'neutral', cancelled: 'danger' };

type LoadState = { status: 'loading' } | { status: 'error' } | { status: 'loaded' };

export function RideHistoryScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const [chatRide, setChatRide] = useState<string | null>(null);
  const [rides, setRides] = useState<http.DriverRideHistoryEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [loadingMore, setLoadingMore] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const fetchPage = useCallback(async (cursor: string | null) => {
    return (await apiClient.request('driverRideHistory', { query: cursor ? { cursor } : {} })) as http.DriverRideHistoryResponse;
  }, []);

  const loadFirst = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const page = await fetchPage(null);
      setRides(page.rides);
      setNextCursor(page.nextCursor);
      setState({ status: 'loaded' });
    } catch {
      setState({ status: 'error' });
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

  function setRating(rideId: string, rating: number | null) {
    setRides((current) => current.map((ride) => (ride.id === rideId ? { ...ride, clientRating: rating } : ride)));
  }

  async function rate(ride: http.DriverRideHistoryEntry, rating: number) {
    const previous = ride.clientRating;
    setRating(ride.id, rating);
    setErrors(({ [ride.id]: _dropped, ...rest }) => rest);
    try {
      await offlineRunner.attempt('rateClient', { pathParams: { id: ride.id }, body: { rating } });
    } catch (cause) {
      // Une erreur réseau ne rejette jamais (mise en file) : seul un refus du serveur arrive ici.
      setRating(ride.id, previous);
      setErrors((current) => ({
        ...current,
        [ride.id]: cause instanceof ApiError ? translateApiError(cause) : t('La note n’a pas pu être enregistrée.'),
      }));
    }
  }

  if (state.status === 'loading') {
    return (
      <View style={styles.centered} testID="driver-history-loading">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <View style={styles.centered} testID="driver-history-error">
        <Text style={styles.muted}>{t('Impossible de charger vos courses pour le moment.')}</Text>
        <Pressable testID="driver-history-retry" accessibilityRole="button" onPress={loadFirst} style={styles.retryButton}>
          <Text style={styles.retryLabel}>{t('Réessayer')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
    {chatRide ? <RideChat rideId={asRideId(chatRide)} onClose={() => setChatRide(null)} readOnly /> : null}
    <FlatList
      testID="driver-history-list"
      style={styles.container}
      contentContainerStyle={rides.length === 0 ? styles.centered : styles.content}
      data={rides}
      keyExtractor={(ride) => ride.id}
      onEndReached={loadMore}
      onEndReachedThreshold={0.5}
      ListEmptyComponent={<Text style={styles.muted}>{t('Aucune course pour le moment.')}</Text>}
      ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.footer} /> : null}
      renderItem={({ item }) => (
        <Animated.View testID={`history-row-${item.id}`} style={styles.row}>
          <View style={styles.rowHeader}>
            <Text style={styles.date}>{formatRideDate(item.requestedAt)}</Text>
            <Chip label={t(DRIVER_STATUS_LABELS[item.status])} tone={STATUS_TONES[item.status]} />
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
          {item.chatAvailable ? <Button label={t('Conversation')} variant="secondary" onPress={() => setChatRide(item.id)} /> : null}
          {item.clientRatingAllowed ? (
            <View style={styles.rating}>
              <Text style={styles.ratingLabel}>{item.clientRating === null ? t('Notez votre client') : t('Votre note du client')}</Text>
              <StarRating value={item.clientRating} onChange={(value) => rate(item, value)} size={28} testIDPrefix={`history-${item.id}`} />
              {errors[item.id] ? (
                <Text testID={`history-${item.id}-error`} style={styles.error}>
                  {errors[item.id]}
                </Text>
              ) : null}
            </View>
          ) : null}
          {/* RIDE-REPORT (20 décembre) : objet trouvé, comportement du client, paiement non reçu. */}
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
        </Animated.View>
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
    borderRadius: radius.card,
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
  rating: { gap: 2, paddingTop: 6, borderTopWidth: 1, borderColor: c.border, marginTop: 4 },
  ratingLabel: { color: c.muted, fontSize: 13 },
  error: { color: c.dangerText },
  muted: { color: c.muted, textAlign: 'center' },
  footer: { paddingVertical: 16 },
  retryButton: { ...buttonsOf(c).base, ...buttonsOf(c).md, ...buttonsOf(c).secondary },
  retryLabel: { ...buttonLabelsOf(c).base, ...buttonLabelsOf(c).secondary },
}));
