import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Text, View } from 'react-native';
import { MAP_MARKER_COLORS, MapView, type MapMarker } from '@babana/maps';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button, CancelRideSheet, makeStyles, useTheme } from '@babana/ui';
import { SlidingSheet } from '../components/SlidingSheet';
import { asDriverId } from '@babana/navigation';
import { ApiError, reportMetric, translateApiError, userMessage } from '@babana/api-client';
import type { http, realtime } from '@babana/contracts';
import { apiClient } from '../auth';
import { formatMoney } from '../format';
import { ensureRealtimeConnected, onRealtimeMessage, realtimeClient } from '../realtime';
import type { ClientParamList } from '../navigation/types';
import { useKeepScreenAwake } from '../keepAwake';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * Attente d'un chauffeur. La course part au chauffeur disponible le plus proche, choisi par le
 * serveur (D10 retiré) ; s'il refuse ou ne répond pas, le serveur sollicite de lui-même le suivant
 * (D11 retiré). Cet écran lance la recherche, dit où elle en est, et ne décide jamais rien : chaque
 * issue lui vient du serveur -- `ride.assigned` (un chauffeur a accepté), `ride.rejected` (un
 * chauffeur a décliné, le suivant est sollicité), `ride.unmatched` (plus personne : « Réessayer » ou
 * « Annuler »).
 *
 * Personne dans le premier cercle : le serveur répond `searching` (202) et élargit lui-même la
 * recherche après un délai (31 octobre) -- l'écran le dit et attend, l'issue arrive par les mêmes
 * messages.
 */

type Props = NativeStackScreenProps<ClientParamList, 'Waiting'>;

type Phase =
  | { kind: 'searching' }
  | { kind: 'widening' }
  | { kind: 'proposed' }
  | { kind: 'moving-on'; reason: realtime.RideRejectedMessage['payload']['reason'] }
  | { kind: 'unmatched' }
  | { kind: 'failed'; message: string };

const MOVING_ON_MESSAGES: Record<realtime.RideRejectedMessage['payload']['reason'], string> = {
  driver_rejected: tl("Ce chauffeur n'est pas disponible."),
  driver_timeout: tl("Ce chauffeur n'a pas répondu."),
};

function statusText(phase: Phase): string {
  switch (phase.kind) {
    case 'searching':
      return t('Recherche du chauffeur le plus proche…');
    case 'widening':
      return t('Personne tout près : la recherche s’élargit…');
    case 'proposed':
      return t('Un chauffeur proche a reçu votre demande…');
    case 'moving-on':
      return `${t(MOVING_ON_MESSAGES[phase.reason])} ${t("Recherche d'un autre chauffeur…")}`;
    case 'unmatched':
      return userMessage('NO_DRIVER_AVAILABLE');
    case 'failed':
      return phase.message;
  }
}

/**
 * Attente rouverte après une relance de l'app (7 décembre) : proposée, un chauffeur a la demande
 * sous les yeux -- on attend sa réponse. Sinon la recherche est passée (ou se termine) sans
 * chauffeur : la main au client, « Réessayer » ou « Annuler ». Un chauffeur trouvé entre-temps
 * arrive quand même par `ride.assigned`.
 */
function initialPhase(resumedState: ClientParamList['Waiting']['resumedState']): Phase {
  if (resumedState === 'proposed') return { kind: 'proposed' };
  if (resumedState) return { kind: 'unmatched' };
  return { kind: 'searching' };
}

function isRideAssigned(message: realtime.ServerToClientMessage): message is realtime.RideAssignedMessage {
  return message.type === 'ride.assigned';
}

function isRideRejected(message: realtime.ServerToClientMessage): message is realtime.RideRejectedMessage {
  return message.type === 'ride.rejected';
}

function isRideUnmatched(message: realtime.ServerToClientMessage): message is realtime.RideUnmatchedMessage {
  return message.type === 'ride.unmatched';
}

function isSessionSynced(message: realtime.ServerToClientMessage): message is realtime.SessionSyncedMessage {
  return message.type === 'session.synced';
}

export function WaitingScreen({ route, navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  // Décision du 14 novembre : l'écran ne s'éteint pas tant qu'une carte est ouverte.
  useKeepScreenAwake(navigation);
  const { rideId, amount, origin, destination, requestedAt, resumedState } = route.params;
  const [phase, setPhase] = useState<Phase>(() => initialPhase(resumedState));
  // La hauteur de carte couverte par la feuille (27 décembre) : la carte garde son centre au-dessus.
  const [sheetCover, setSheetCover] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  // 6 novembre : « Annuler » demande d'abord pourquoi (facultatif pour le client).
  const [cancelSheetOpen, setCancelSheetOpen] = useState(false);
  // Refus essuyés sur cette course -- instrumentés à l'abandon (L6-08, critère 5).
  const rejections = useRef(0);
  // Une recherche lancée par montage, pas deux (montage double en développement).
  const started = useRef(false);

  const dispatch = useCallback(async () => {
    setPhase({ kind: 'searching' });
    try {
      const response = (await apiClient.request('dispatchRide', { pathParams: { id: rideId }, body: {} })) as http.DispatchRideResponse;
      setPhase(response.searching ? { kind: 'widening' } : { kind: 'proposed' });
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'NO_DRIVER_AVAILABLE') {
        setPhase({ kind: 'unmatched' });
      } else if (cause instanceof ApiError && cause.code === 'RIDE_INVALID_TRANSITION') {
        // La course n'est plus à commander : une recherche est déjà en cours (écran rouvert,
        // requête rejouée) -- son issue arrivera par le temps réel, comme les autres.
        setPhase({ kind: 'proposed' });
      } else if (cause instanceof ApiError) {
        setPhase({ kind: 'failed', message: translateApiError(cause) });
      } else if (realtimeClient.getState() !== 'connected') {
        setPhase({ kind: 'failed', message: t('Hors connexion : la recherche nécessite une connexion. Réessayez une fois reconnecté.') });
      } else {
        setPhase({ kind: 'failed', message: t('La recherche a échoué. Réessayez.') });
      }
    }
  }, [rideId]);

  useEffect(() => {
    ensureRealtimeConnected();
    // Attente rouverte après une relance : la recherche a déjà eu lieu. La relancer reste une
    // décision du client (« Réessayer »), jamais un effet de la relance (invariant 1).
    if (!started.current && !resumedState) {
      started.current = true;
      dispatch();
    }
  }, [dispatch, resumedState]);

  useEffect(
    () =>
      onRealtimeMessage((message) => {
        if (isRideAssigned(message) && message.payload.rideId === rideId) {
          navigation.replace('Tracking', {
            rideId,
            origin,
            destination,
            driver: {
              driverId: asDriverId(message.payload.driverId),
              firstName: message.payload.firstName,
              lastName: message.payload.lastName ?? null,
              photoUrl: message.payload.photoUrl,
              motorcycleClass: message.payload.motorcycleClass,
              licensePlate: message.payload.licensePlate,
              phoneNumber: message.payload.phoneNumber,
            },
          });
        } else if (isRideRejected(message) && message.payload.rideId === rideId) {
          rejections.current += 1;
          setPhase({ kind: 'moving-on', reason: message.payload.reason });
        } else if (isRideUnmatched(message) && message.payload.rideId === rideId) {
          setPhase({ kind: 'unmatched' });
        } else if (
          isSessionSynced(message) &&
          message.payload.rideStateKnown &&
          message.payload.activeRideId === rideId &&
          message.payload.activeRideState === 'rejected'
        ) {
          // Reconnexion : `ride.unmatched` a pu partir pendant la coupure. Une course restée
          // « rejected » côté Odoo est une course pour laquelle plus personne n'est sollicité.
          setPhase({ kind: 'unmatched' });
        }
      }),
    [rideId, navigation, origin, destination]
  );

  async function handleCancel(reason: string | null) {
    setCancelling(true);
    setCancelError(null);
    try {
      await apiClient.request('cancelRide', { pathParams: { id: rideId }, body: reason ? { reason } : {} });
      // Critère 5 (L6-08) : instrumenter chaque abandon avec son rang (nombre de refus déjà
      // essuyés sur cette course) et son délai depuis la commande -- la donnée que L9-09 mesure.
      reportMetric('client.ride_abandoned', {
        rejectionStreak: rejections.current,
        elapsedMs: Date.now() - requestedAt,
      });
      setCancelSheetOpen(false);
      // Remise à zéro : l'attente est seule dans la pile (transitions.ts) -- navigate empilerait
      // l'accueil par-dessus, et un retour ramènerait à l'attente d'une course annulée.
      navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
    } catch (cause) {
      setCancelError(cause instanceof ApiError ? translateApiError(cause) : t("L'annulation a échoué. Réessayez."));
      setCancelling(false);
      setCancelSheetOpen(false);
    }
  }

  const searching =
    phase.kind === 'searching' || phase.kind === 'widening' || phase.kind === 'proposed' || phase.kind === 'moving-on';

  const markers: MapMarker[] = [
    { id: 'pickup', kind: 'pickup', position: origin.position, label: t('Départ') },
    { id: 'dropoff', kind: 'dropoff', position: destination.position, label: t('Arrivée') },
  ];

  return (
    <View style={styles.container}>
      <View style={styles.mapWrap}>
        <MapView appearance={colors.scheme} center={origin.position} markers={markers} bottomInset={sheetCover} style={styles.map} />
        {/* La recherche se voit : un halo qui pulse autour du point de départ, au centre de la carte. */}
        {searching ? <SearchPulse bottomInset={sheetCover} /> : null}
      </View>
      {/* Maquette Stitch (29 novembre) : une feuille -- l'état de la recherche, le trajet en
          étapes, le prix en carte. */}
      {/* Baissée, la feuille garde l'état de la recherche et laisse la carte ; elle se rouvre à
          chaque changement d'état -- « Réessayer » ne reste jamais sous le bord (27 décembre). */}
      <SlidingSheet
        testID="waiting-sheet"
        style={styles.card}
        openKey={phase.kind}
        onCover={setSheetCover}
        peek={
          <View style={styles.statusRow}>
            {searching ? <ActivityIndicator size="small" testID="waiting-spinner" /> : null}
            <Text style={styles.title} testID="waiting-status">
              {statusText(phase)}
            </Text>
          </View>
        }
      >
      <View style={styles.routeCard}>
        <View style={styles.stop}>
          <View style={[styles.dot, { backgroundColor: MAP_MARKER_COLORS.pickup }]} />
          <Text style={styles.route} numberOfLines={1}>
            {origin.label}
          </Text>
        </View>
        <View style={styles.connector} />
        <View style={styles.stop}>
          <View style={[styles.dot, { backgroundColor: MAP_MARKER_COLORS.dropoff }]} />
          <Text style={styles.route} numberOfLines={1}>
            {destination.label}
          </Text>
        </View>
      </View>
      <View style={styles.priceCard}>
        <Text style={styles.amount}>{formatMoney(amount)}</Text>
        <Text style={styles.payment}>{t('Paiement en espèces au chauffeur')}</Text>
      </View>
      {phase.kind === 'unmatched' || phase.kind === 'failed' ? (
        <Button testID="retry-dispatch" label={t('Réessayer')} onPress={dispatch} />
      ) : null}
      {cancelError ? <Text style={styles.error}>{cancelError}</Text> : null}
      <Button testID="cancel-waiting" label={t('Annuler')} variant="secondary" onPress={() => setCancelSheetOpen(true)} disabled={cancelling} />
      <CancelRideSheet
        visible={cancelSheetOpen}
        title={t('Arrêter la recherche ?')}
        reasons={[]}
        reasonRequired={false}
        askReason={false}
        busy={cancelling}
        onConfirm={handleCancel}
        onDismiss={() => setCancelSheetOpen(false)}
      />
      </SlidingSheet>
    </View>
  );
}

/** Halo qui s'agrandit et s'efface en boucle, centré sur la carte (donc sur le point de départ). */
function SearchPulse({ bottomInset }: { bottomInset: number }) {
  const styles = useStyles();
  useLocale();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(progress, { toValue: 1, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [progress]);
  return (
    // Centré sur le départ, au milieu de la partie visible au-dessus de la feuille.
    <View style={[styles.pulseLayer, { bottom: bottomInset }]} pointerEvents="none" testID="search-pulse">
      {/* Deux ondes décalées d'une demi-période : la recherche ne marque jamais de pause. */}
      {[0, 0.5].map((offset) => (
        <Animated.View
          key={offset}
          style={[
            styles.pulse,
            {
              opacity: progress.interpolate({ inputRange: [0, 1], outputRange: offset ? [0.25, 0.5] : [0.5, 0] }),
              transform: [
                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: offset ? [0.65, 1.0] : [0.3, 1] }) },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    flex: 1,
  },
  mapWrap: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  pulseLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulse: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: MAP_MARKER_COLORS.pickup,
  },
  card: {
    gap: 12,
    padding: 16,
    paddingTop: 10,
    marginTop: -20,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: c.surface,
    shadowColor: c.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -3 },
    elevation: 8,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  routeCard: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceMuted },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  connector: { width: 2, height: 10, marginLeft: 4, backgroundColor: c.border },
  priceCard: {
    alignItems: 'center',
    gap: 2,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.brandBorder,
    backgroundColor: c.brandSoft,
  },
  route: {
    flex: 1,
    color: c.ink,
    fontWeight: '600',
  },
  payment: {
    color: c.inkSoft,
    fontWeight: '600',
  },
  title: {
    // Un titre de deux lignes (« la recherche s'élargit… ») ne pousse plus la roue hors de l'écran.
    flexShrink: 1,
    color: c.ink,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  amount: {
    color: c.ink,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  error: {
    color: c.dangerText,
    textAlign: 'center',
  },
}));
