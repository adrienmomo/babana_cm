import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MAP_MARKER_COLORS, MapView, type LatLng, type MapMarker } from '@babana/maps';
import { ApiError, quickMessageLabels, StreamLivenessWatchdog, translateApiError, type ConnectionState } from '@babana/api-client';
import { Button, CancelRideSheet, MessageBubble, makeStyles, useTheme, Avatar, MessageGlyph, UnreadMessageBadge } from '@babana/ui';
import { SlidingSheet } from '../components/SlidingSheet';
import { RideChat, useRideChatUnread } from '../components/RideChat';
import type { http, realtime } from '@babana/contracts';
import { classLabel, driverDisplayName } from '../components/driverFormatting';
import { CallButton } from '../components/CallButton';
import { EmergencyButton } from '../components/EmergencyButton';
import { ShareTripButton } from '../components/ShareTripButton';
import { HelmetCheck } from '../components/HelmetCheck';
import { RideCheckPrompt } from '../components/RideCheckPrompt';
import { TrustedContactShare } from '../components/TrustedContactShare';
import { fetchTrustedContacts } from '../trustedContacts';
import { formatEta } from '../format';
import { ensureRealtimeConnected, onRealtimeConnectionStateChange, onRealtimeMessage, realtimeClient } from '../realtime';
import type { ClientParamList } from '../navigation/types';
import { apiClient } from '../auth';
import { CLIENT_CANCEL_REASONS } from '../cancelReasons';
import { useKeepScreenAwake } from '../keepAwake';
import { t, useLocale } from '@babana/i18n';

/**
 * Suivi de course (L6-09) : voir le chauffeur arriver, puis suivre le trajet jusqu'à la fin.
 * **Affiche, ne dérive rien** (spécification) : position et ETA viennent tels quels de
 * `driver.position` (L3-09), jamais recalculés ici.
 *
 * **Partage de trajet (L8-03) et bouton d'urgence (L8-04)**, tous deux atteignables en un geste
 * depuis cet écran (24 août, amoa/questions/REPONSES-2026-08-29.md) -- l'un et l'autre n'ont de
 * sens que pendant que client et chauffeur sont réunis (`assigned`/`in_progress` côté serveur,
 * `babana_ride.py::TOGETHER_STATES`), donc pendant toute la durée où cet écran est affiché,
 * approche comme course.
 *
 * **Bouton d'appel du chauffeur** (D42, 2 septembre -- amoa/questions/REPONSES-2026-09-02.md
 * §1, referme l'écart `amoa/questions/L6-09.md`) : `ride.assigned` porte désormais `phoneNumber`.
 * Absent, jamais inerte (`CallButton`, même discipline que Share/Emergency) : rien ne s'affiche
 * tant que le profil chauffeur n'a pas fini de synchroniser (D30).
 *
 * **Itinéraire et « Sur place », miroirs de l'écran du chauffeur** : le chauffeur calcule le tracé
 * (vers le client, puis vers la destination) et l'affiche ; le service temps réel nous le
 * rediffuse tel quel (`ride.route`) -- les deux écrans montrent le **même** chemin, rien n'est
 * recalculé ici. `driver.arrived` (« Sur place ») prévient que le chauffeur est au point de prise
 * en charge. Les deux sont rejoués à l'abonnement `ride.track` : une reconnexion retrouve l'état.
 */

type Props = NativeStackScreenProps<ClientParamList, 'Tracking'>;

type Phase = 'approach' | 'course';

function isDriverPositionMessage(message: realtime.ServerToClientMessage): message is realtime.DriverPositionMessage {
  return message.type === 'driver.position';
}

function isRideRouteMessage(message: realtime.ServerToClientMessage): message is realtime.RideRouteMessage {
  return message.type === 'ride.route';
}

function isDriverArrivedMessage(message: realtime.ServerToClientMessage): message is realtime.DriverArrivedMessage {
  return message.type === 'driver.arrived';
}

function isChatMessage(message: realtime.ServerToClientMessage): message is realtime.ChatMessageMessage {
  return message.type === 'chat.message';
}

// Messages rapides du client, avec le libellé que le chauffeur lira aussi (`@babana/api-client`).


function isRideStartedMessage(message: realtime.ServerToClientMessage): message is realtime.RideStartedMessage {
  return message.type === 'ride.started';
}

function isRideCheckMessage(message: realtime.ServerToClientMessage): message is realtime.RideCheckMessage {
  return message.type === 'ride.check';
}

function isRideCancelledMessage(message: realtime.ServerToClientMessage): message is realtime.RideCancelledMessage {
  return message.type === 'ride.cancelled';
}

function isRideCompletedMessage(message: realtime.ServerToClientMessage): message is realtime.RideCompletedMessage {
  return message.type === 'ride.completed';
}

function isRideTrackAckMessage(message: realtime.ServerToClientMessage): message is realtime.RideTrackAckMessage {
  return message.type === 'ride.track.ack';
}

/** « 2:05 » -- minutes et secondes, jamais négatif. */
function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function secondsSince(at: number): number {
  return Math.max(0, Math.round((Date.now() - at) / 1000));
}

export function TrackingScreen({ route, navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  // Décision du 14 novembre : l'écran ne s'éteint pas tant qu'une carte est ouverte.
  useKeepScreenAwake(navigation);
  const { rideId, origin, destination, driver } = route.params;
  const [chatOpen, setChatOpen] = useState(false);
  const unreadChat = useRideChatUnread(rideId);

  const [phase, setPhase] = useState<Phase>('approach');
  // La hauteur de carte couverte par la feuille (27 décembre) : la carte garde son centre au-dessus.
  const [sheetCover, setSheetCover] = useState(0);
  const [driverPosition, setDriverPosition] = useState<LatLng | null>(null);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [lastPositionAt, setLastPositionAt] = useState<number | null>(null);
  const [trace, setTrace] = useState<LatLng[]>([]);
  // Le tracé du chauffeur, tel quel : `phase` dit s'il mène au client ou à la destination.
  const [sharedRoute, setSharedRoute] = useState<{ phase: 'approach' | 'transit'; points: LatLng[] } | null>(null);
  const [driverArrived, setDriverArrived] = useState(false);
  // L4-16 : avis d'enregistrement du trajet, texte du serveur reçu avec ride.started.
  const [securityNotice, setSecurityNotice] = useState<string | null>(null);
  // HELMET (20 décembre) : la question du casque, posée quand la course démarre.
  const [askHelmet, setAskHelmet] = useState(false);
  // RIDE-CHECK (20 décembre) : « Tout va bien ? », posée par le service temps réel.
  const [rideCheck, setRideCheck] = useState<realtime.RideCheckMessage['payload'] | null>(null);
  // TRUSTED-CONTACTS (20 décembre) : les proches à qui envoyer le lien de suivi d'un geste. Un
  // échec de lecture (hors connexion) laisse le partage par le sélecteur natif, comme avant.
  const [trustedContacts, setTrustedContacts] = useState<http.TrustedContact[]>([]);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchTrustedContacts().then(
      (contacts) => {
        if (!cancelled && Array.isArray(contacts)) setTrustedContacts(contacts);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, []);
  // Arrêts de la course (L6-21), relus du serveur à chaque retour sur l'écran -- après un ajout,
  // notamment. Jamais d'heure ni d'attente : le client n'en est pas informé pendant la course.
  const [rideStops, setRideStops] = useState<http.RideStop[]>([]);

  useEffect(() => {
    const load = () => {
      apiClient
        .request('rideStops', { pathParams: { id: rideId } })
        .then((response) => setRideStops((response as http.RideStopsResponse | undefined)?.stops ?? []))
        .catch(() => {});
    };
    load();
    return navigation.addListener('focus', load);
  }, [navigation, rideId]);
  // Heure d'arrivée d'Odoo et délai de grâce : le chauffeur voit le même compteur, depuis la même heure.
  const [arrival, setArrival] = useState<{ arrivedAtMs: number; graceSeconds: number } | null>(null);
  // Dernier message rapide du chauffeur, affiché jusqu'à ce que le client le ferme.
  const [incomingMessage, setIncomingMessage] = useState<realtime.QuickMessageCode | null>(null);
  // 6 novembre : annuler en disant pourquoi, et apprendre pourquoi le chauffeur a annulé (L4-12 :
  // le message porte l'acteur et le motif -- jusqu'ici cet écran ne le lisait pas du tout).
  const [cancelSheetOpen, setCancelSheetOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelledNotice, setCancelledNotice] = useState<realtime.RideCancelledMessage['payload'] | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(() => realtimeClient.getState());
  // Silence de diffusion détecté par abonnement (L3-20, D47 -- amoa/questions/
  // L3-05-nearby-list-goes-silently-empty.md) : c'est précisément le risque nommé par ce défaut
  // -- `connectionState` peut rester `connected` pendant que `driver.position` s'est tu, et sans
  // ce mécanisme rien ne le distinguerait d'une course simplement calme.
  const [positionStreamStale, setPositionStreamStale] = useState(false);
  // Lu de façon synchrone dans le gestionnaire de `driver.position` -- `phase` (état React) y
  // serait périmé, l'effet ci-dessous ne s'exécutant qu'une fois (dépendances [rideId]).
  const phaseRef = useRef<Phase>('approach');
  // La fin se montre une fois : le message et la relecture de l'issue peuvent arriver tous deux.
  const finishedRef = useRef(false);

  // Le résumé de fin affiche exactement ce que le serveur a écrit -- jamais une distance ou une
  // durée reconstituée depuis les positions accumulées ci-dessous, qui ne sont qu'un affichage,
  // pas une source de vérité (spécification, "ce qu'un client relira en cas de litige").
  function showSummary(summary: Pick<realtime.RideCompletedMessage['payload'], 'distanceMeters' | 'durationSeconds' | 'amount' | 'breakdown'>) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    navigation.replace('RideSummary', {
      rideId,
      distanceMeters: summary.distanceMeters,
      durationSeconds: summary.durationSeconds,
      amount: summary.amount,
      breakdown: summary.breakdown,
    });
  }

  // Issue relue au serveur (`GET /rides/{id}/outcome`) quand un message de fin a pu se perdre.
  // Hors connexion : rien -- la prochaine connexion rétablie relira.
  // Le retour au premier plan et la reconnexion arrivent souvent ensemble : une seule relecture.
  const checkingRef = useRef(false);
  async function checkOutcome() {
    if (finishedRef.current || checkingRef.current) return;
    checkingRef.current = true;
    let outcome: http.RideOutcomeResponse;
    try {
      outcome = (await apiClient.request('rideOutcome', { pathParams: { id: rideId } })) as http.RideOutcomeResponse;
    } catch {
      return;
    } finally {
      checkingRef.current = false;
    }
    if (outcome.outcome === 'completed') {
      showSummary(outcome);
    } else if (outcome.outcome === 'cancelled') {
      setCancelSheetOpen(false);
      setCancelledNotice({ rideId: outcome.rideId, cancelledBy: outcome.cancelledBy, ...(outcome.reason ? { reason: outcome.reason } : {}) });
    }
  }

  useEffect(() => {
    ensureRealtimeConnected();
    const subscribe = () => realtimeClient.send('ride.track', { rideId });
    subscribe();

    // La cadence attendue de `driver.position` n'est plus une copie locale (D50) : le watchdog
    // n'est créé qu'à la réception de `ride.track.ack`, qui porte `broadcastIntervalMs`. Un
    // réabonnement (reconnexion, `resubscribe`) produit un nouvel accusé, donc une cadence à jour.
    let watchdog: StreamLivenessWatchdog | null = null;
    const stopWatchdog = () => {
      watchdog?.stop();
      watchdog = null;
    };

    const unsubscribeMessages = onRealtimeMessage((message) => {
      if (isRideTrackAckMessage(message)) {
        stopWatchdog();
        // Nouvel accusé (souvent la réponse à un réabonnement pour silence) : la surveillance
        // repart de zéro, le silence affiché aussi -- sinon l'ancienne surveillance, arrêtée sans
        // jamais signaler la reprise, laissait le bandeau affiché pour de bon (31 octobre).
        setPositionStreamStale(false);
        watchdog = new StreamLivenessWatchdog({
          expectedIntervalMs: message.payload.broadcastIntervalMs,
          onStale: () => setPositionStreamStale(true),
          onRecovered: () => setPositionStreamStale(false),
          // Réabonne sur la connexion existante -- un battement de cœur sur la connexion
          // confirmerait que tout va bien pendant qu'un flux applicatif est mort (D47), c'est
          // pourquoi la surveillance porte ici sur l'abonnement, pas sur `connectionState`.
          resubscribe: subscribe,
        });
        watchdog.start();
        return;
      }
      if (isDriverPositionMessage(message) && message.payload.rideId === rideId) {
        watchdog?.recordActivity();
        setDriverPosition(message.payload.position);
        setEtaSeconds(message.payload.etaSeconds);
        // Heure de RÉCEPTION, sur l'horloge de ce téléphone : l'âge affiché (« il y a N s ») se
        // mesure entre deux instants du même téléphone. L'heure d'émission du serveur, comparée à
        // une horloge de téléphone décalée, donnait « 0 s » ou « 57 600 s » (31 octobre).
        setLastPositionAt(Date.now());
        if (phaseRef.current === 'course') {
          setTrace((previous) => [...previous, message.payload.position]);
        }
      } else if (isRideRouteMessage(message) && message.payload.rideId === rideId) {
        setSharedRoute({ phase: message.payload.phase, points: message.payload.points });
      } else if (isChatMessage(message) && message.payload.rideId === rideId) {
        if (message.payload.from === 'driver') setIncomingMessage(message.payload.code);
      } else if (isDriverArrivedMessage(message) && message.payload.rideId === rideId) {
        setDriverArrived(true);
        // Le chemin d'approche est parcouru : la carte passe au trajet (15 novembre). Le tracé du
        // trajet, calculé par le chauffeur dès « Sur place », a pu arriver avant ce message.
        setSharedRoute((current) => (current && current.phase === 'transit' ? current : null));
        // Âge de l'arrivée mesuré entre deux heures du SERVEUR (émission du message, arrivée), puis
        // reporté sur l'horloge de ce téléphone -- jamais l'heure du serveur comparée à l'horloge
        // locale, qui peut dériver de plusieurs minutes.
        const ageMs = Math.max(0, Date.parse(message.emittedAt) - Date.parse(message.payload.arrivedAt));
        setArrival({
          arrivedAtMs: Date.now() - (Number.isNaN(ageMs) ? 0 : ageMs),
          graceSeconds: message.payload.noShowGraceSeconds,
        });
      } else if (isRideStartedMessage(message) && message.payload.rideId === rideId) {
        phaseRef.current = 'course';
        setPhase('course');
        setTrace([]);
        setDriverArrived(false);
        setSecurityNotice(message.payload.securityNotice || null);
        setAskHelmet(true);
        // Le chemin vers le client n'a plus sa place sur la carte du trajet -- mais le tracé du
        // trajet a pu arriver AVANT ce message (rien ne les ordonne) : celui-là reste.
        setSharedRoute((current) => (current && current.phase === 'transit' ? current : null));
      } else if (isRideCheckMessage(message) && message.payload.rideId === rideId) {
        setRideCheck(message.payload);
      } else if (isRideCancelledMessage(message) && message.payload.rideId === rideId) {
        setCancelSheetOpen(false);
        setCancelledNotice(message.payload);
      } else if (isRideCompletedMessage(message) && message.payload.rideId === rideId) {
        showSummary(message.payload);
      } else if (message.type === 'session.synced' && message.payload.activeRideId !== rideId) {
        // Connexion rétablie, et le serveur ne compte plus cette course comme la nôtre en cours :
        // terminée ou annulée pendant la coupure. Le message de fin, poussé une seule fois, est
        // perdu -- l'issue se relit (15 novembre).
        checkOutcome();
      }
    });

    // Coupure puis reconnexion (le cas courant, CLAUDE.md) : ride.track n'a pas de politique de
    // rejeu automatique côté client (pas d'abonnement mémorisé comme nearby.subscribe) --
    // réémis explicitement ici à chaque connexion rétablie, sans quoi le suivi se fige
    // silencieusement après la moindre coupure.
    const unsubscribeConnectionState = onRealtimeConnectionStateChange((state) => {
      setConnectionState(state);
      if (state === 'connected') subscribe();
    });

    // App remise au premier plan (15 novembre) : la connexion a pu survivre à l'arrière-plan sans
    // qu'aucun message n'y soit lu -- `ride.completed` compris. Sans coupure, pas de
    // `session.synced` : l'issue se relit ici, une requête par retour, sans écriture.
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') checkOutcome();
    });

    return () => {
      stopWatchdog();
      unsubscribeMessages();
      unsubscribeConnectionState();
      appState.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rideId]);

  // Un tick par seconde pour rafraîchir « il y a N s » -- même mécanisme que le compte à rebours
  // de WaitingScreen.
  const [, forceTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const gamme = classLabel(driver.motorcycleClass);
  const disconnected = connectionState !== 'connected';

  // Le tracé du chauffeur prime ; à défaut, en course, la trace des positions reçues (un affichage,
  // pas une source de vérité). Le centre suit le chauffeur, ou à défaut le début du tracé reçu.
  const mapRoute =
    sharedRoute && sharedRoute.points.length > 1
      ? { points: sharedRoute.points }
      : phase === 'course' && trace.length > 1
        ? { points: trace }
        : undefined;
  // Chauffeur sur place : la carte montre le trajet qui attend le client (cadré sur le tracé dès
  // qu'il arrive) et ne suit plus la moto, qui ne bouge plus guère -- la suivre décadrerait le trajet.
  const mapCenter: LatLng | null =
    driverArrived && phase === 'approach' ? origin.position : (driverPosition ?? sharedRoute?.points[0] ?? null);

  // La prise en charge n'a plus de sens une fois la course commencée -- et son épingle recouvrait
  // alors le chauffeur, qui est exactement là (24 octobre).
  const markers: MapMarker[] = [
    ...(phase === 'course' ? [] : [{ id: 'pickup', kind: 'pickup' as const, position: origin.position, label: t('Prise en charge') }]),
    { id: 'dropoff', kind: 'dropoff' as const, position: destination.position, label: t('Arrivée') },
    ...rideStops
      .filter((stop) => stop.kind === 'planned' && !stop.left)
      .map((stop) => ({ id: `stop-${stop.id}`, kind: 'stop' as const, position: stop.position, label: stop.label ?? t('Arrêt') })),
    ...(driverPosition ? [{ id: 'driver', kind: 'driver' as const, position: driverPosition, label: driver.firstName ?? undefined }] : []),
  ];

  function backHome() {
    // Remise à zéro, comme l'annulation depuis l'attente : un retour ne doit jamais ramener au
    // suivi d'une course annulée.
    navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  }

  async function handleCancel(reason: string | null) {
    setCancelling(true);
    setCancelError(null);
    try {
      await apiClient.request('cancelRide', { pathParams: { id: rideId }, body: reason ? { reason } : {} });
      // Fermer la feuille avant de quitter l'écran : aucune fenêtre modale ne doit survivre au
      // démontage.
      setCancelSheetOpen(false);
      backHome();
    } catch (cause) {
      setCancelError(cause instanceof ApiError ? translateApiError(cause) : t("L'annulation a échoué. Réessayez."));
      setCancelling(false);
    }
  }

  if (cancelledNotice) {
    return (
      <View style={[styles.container, styles.cancelledScreen]} testID="tracking-cancelled">
        <Text style={styles.cancelledTitle}>
          {cancelledNotice.cancelledBy === 'driver' ? t('Votre chauffeur a annulé la course.') : t('La course a été annulée.')}
        </Text>
        {cancelledNotice.reason ? <Text style={styles.cancelledReason}>{t('Motif : « {reason} »', { reason: cancelledNotice.reason })}</Text> : null}
        <Button testID="tracking-cancelled-home" label={t('Commander une autre course')} onPress={backHome} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.mapWrap} testID="tracking-map">
        {mapCenter ? (
          <MapView
            appearance={colors.scheme}
            center={mapCenter}
            markers={markers}
            route={mapRoute}
            bottomInset={sheetCover}
            style={styles.map}
          />
        ) : (
          <View style={styles.mapLoading}>
            <ActivityIndicator size="large" />
            <Text style={styles.mapLoadingText}>{t('En attente de la position du chauffeur…')}</Text>
          </View>
        )}
      </View>

      {!disconnected && !positionStreamStale && lastPositionAt !== null ? (
        <Text style={styles.freshness} testID="tracking-freshness">
          {t('Position mise à jour il y a {seconds} s', { seconds: secondsSince(lastPositionAt) })}
        </Text>
      ) : null}

      {/* Maquette Stitch (29 novembre) : la carte en haut, une feuille dessous -- l'étape, le
          chauffeur, les actions, le trajet. */}
      {/* Baissée, la feuille garde l'étape et laisse la carte (27 décembre). Elle se rouvre d'elle-
          même à chaque étape, au contrôle « Tout va bien ? », à la question du casque, à l'alerte
          de sécurité et quand le chauffeur peut annuler : rien de tout cela sous le bord. */}
      <SlidingSheet
        testID="tracking-sheet"
        style={styles.sheet}
        onCover={setSheetCover}
        openKey={[
          phase,
          driverArrived ? 'arrived' : '',
          rideCheck ? 'check' : '',
          askHelmet ? 'helmet' : '',
          securityNotice ?? '',
          arrival && Date.now() - arrival.arrivedAtMs >= arrival.graceSeconds * 1000 ? 'no-show' : '',
        ].join('|')}
        peek={
          <Text style={styles.phaseTitle} testID="tracking-phase">
            {phase === 'course' ? t('Course en cours') : driverArrived ? t('Votre chauffeur est arrivé') : t('Votre chauffeur arrive')}
          </Text>
        }
      >

      {rideCheck ? (
        <RideCheckPrompt
          check={rideCheck}
          onAnswer={(safe) => realtimeClient.send('ride.check.answer', { rideId, safe })}
          onDone={() => setRideCheck(null)}
        />
      ) : null}

      {phase === 'course' && askHelmet ? <HelmetCheck rideId={rideId} onDone={() => setAskHelmet(false)} /> : null}

      {phase === 'course' && securityNotice ? (
        <Text style={styles.securityNotice} testID="tracking-security-notice">
          {securityNotice}
        </Text>
      ) : null}

      {phase === 'approach' && driverArrived ? (
        <View style={styles.arrivedBanner} testID="tracking-arrived">
          <Text style={styles.arrivedText}>{t('Votre chauffeur est sur place. Rejoignez-le pour commencer la course.')}</Text>
          {arrival ? (
            <>
              <Text style={styles.arrivedWait} testID="tracking-waiting">
                {t('Il vous attend depuis {duration}', { duration: formatClock((Date.now() - arrival.arrivedAtMs) / 1000) })}
              </Text>
              {Date.now() - arrival.arrivedAtMs < arrival.graceSeconds * 1000 ? (
                <Text style={styles.arrivedHint}>
                  {/* Compte à rebours arrondi au-dessus : « 4:30 » tant que la seconde n'est pas écoulée. */}
                  {t('Il pourra annuler dans {duration} si vous n’êtes pas là.', {
                    duration: formatClock(Math.ceil(arrival.graceSeconds - (Date.now() - arrival.arrivedAtMs) / 1000)),
                  })}
                </Text>
              ) : (
                <Text style={styles.noShowWarning} testID="tracking-no-show-warning">
                  {t('Votre chauffeur peut maintenant annuler la course. Rejoignez-le vite ou envoyez-lui un message.')}
                </Text>
              )}
            </>
          ) : null}
        </View>
      ) : null}

      {disconnected ? (
        <View style={styles.connectionBanner} testID="tracking-connection-banner">
          <Text style={styles.connectionText}>
            {lastPositionAt === null
              ? t('Connexion en cours -- position pas encore reçue.')
              : t('Connexion perdue -- dernière position il y a {seconds} s.', { seconds: secondsSince(lastPositionAt) })}
          </Text>
        </View>
      ) : positionStreamStale ? (
        // Silence de diffusion sur une connexion par ailleurs vivante (L3-20, D47) -- distinct du
        // bandeau ci-dessus : `connectionState` reste `connected` ici, c'est précisément le
        // risque que ce bandeau existe pour attraper. « position datée de N secondes » plutôt
        // qu'un marqueur figé ou un silence (spécification).
        <View style={styles.connectionBanner} testID="tracking-stale-banner">
          <Text style={styles.connectionText}>
            {lastPositionAt === null
              ? t('Position pas encore reçue -- nouvelle tentative en cours…')
              : t('Position non mise à jour depuis {seconds} s -- nouvelle tentative en cours…', { seconds: secondsSince(lastPositionAt) })}
          </Text>
        </View>
      ) : null}

      <View style={styles.driverCard} testID="tracking-driver-card">
        {/* Photo validée au back-office ; sans elle, ses initiales (15 novembre). */}
        <Avatar name={driverDisplayName(driver)} photoUrl={driver.photoUrl} size={48} testID="tracking-driver-avatar" />
        <View style={styles.driverInfo}>
          <Text style={styles.driverName} testID="tracking-driver-name">
            {driverDisplayName(driver)}
          </Text>
          <Text style={styles.driverMeta} testID="tracking-plate">
            {gamme ? `${gamme} · ` : ''}
            {driver.licensePlate ?? t('Immatriculation indisponible')}
          </Text>
        </View>
        {/* Sur place, plus d'ETA : « ≈ 1 min » à côté de « Votre chauffeur est arrivé » se contredirait. */}
        {phase === 'approach' && !driverArrived && etaSeconds !== null ? (
          <Text style={styles.eta} testID="tracking-eta">
            {formatEta(etaSeconds)}
          </Text>
        ) : null}
      </View>

      {incomingMessage ? (
        <MessageBubble
          testID="tracking-incoming-message"
          author={t('Votre chauffeur')}
          text={quickMessageLabels()[incomingMessage]}
          onDismiss={() => setIncomingMessage(null)}
        />
      ) : null}

      {chatOpen ? <RideChat rideId={rideId} onClose={() => setChatOpen(false)} /> : null}

      <View style={styles.actionsRow} testID="tracking-actions">
        <CallButton phoneNumber={driver.phoneNumber} />
        <Pressable
          testID="tracking-chat"
          accessibilityRole="button"
          accessibilityLabel={unreadChat ? t('Messages, {count} non lus', { count: unreadChat }) : t('Messages')}
          onPress={() => setChatOpen(true)}
          style={({ pressed }) => [styles.chatAction, pressed && styles.chatActionPressed]}
        >
          <MessageGlyph />
          <UnreadMessageBadge count={unreadChat} />
        </Pressable>
        <ShareTripButton rideId={rideId} openShareSheet={trustedContacts.length === 0} onShareChange={setShareUrl} />
        <EmergencyButton rideId={rideId} />
      </View>

      {shareUrl && trustedContacts.length > 0 ? <TrustedContactShare url={shareUrl} contacts={trustedContacts} /> : null}

      <View style={styles.pointsSummary}>
        <View style={styles.stop}>
          <View style={[styles.dot, { backgroundColor: MAP_MARKER_COLORS.pickup }]} />
          <Text style={styles.pointText} numberOfLines={1}>
            {t('Départ : {place}', { place: origin.label })}
          </Text>
        </View>
        <View style={styles.stop}>
          <View style={[styles.dot, { backgroundColor: MAP_MARKER_COLORS.dropoff }]} />
          <Text style={styles.pointText} numberOfLines={1}>
            {t('Arrivée : {place}', { place: destination.label })}
          </Text>
        </View>
      </View>

      {/* Jusqu'au démarrage seulement : en course, le client ne peut plus annuler (C-03) -- le
          bouton d'urgence reste son recours. */}
      {phase === 'course' ? (
        <Button
          testID="tracking-add-stop"
          label={t('Ajouter un arrêt')}
          variant="secondary"
          onPress={() => navigation.navigate('AddStop', { rideId, center: driverPosition ?? destination.position })}
        />
      ) : null}
      {phase !== 'course' ? (
        <Button testID="tracking-cancel" label={t('Annuler la course')} variant="secondary" onPress={() => setCancelSheetOpen(true)} disabled={cancelling} />
      ) : null}
      <CancelRideSheet
        visible={cancelSheetOpen && phase !== 'course'}
        title={t('Annuler la course ?')}
        reasons={CLIENT_CANCEL_REASONS}
        reasonRequired={false}
        busy={cancelling}
        error={cancelError}
        onConfirm={handleCancel}
        onDismiss={() => setCancelSheetOpen(false)}
      />
      </SlidingSheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    flex: 1,
    backgroundColor: c.canvas,
  },
  sheet: {
    gap: 10,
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
  stop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  cancelledScreen: {
    justifyContent: 'center',
    gap: 16,
    padding: 24,
  },
  cancelledTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: c.ink,
    textAlign: 'center',
  },
  cancelledReason: {
    fontSize: 16,
    color: c.inkSoft,
    textAlign: 'center',
  },
  phaseTitle: {
    color: c.ink,
    fontSize: 20,
    fontWeight: '800',
  },
  connectionBanner: {
    backgroundColor: c.warningSoft,
    borderRadius: 14,
    padding: 10,
  },
  connectionText: {
    color: c.warningText,
  },
  arrivedBanner: {
    backgroundColor: c.brandSoft,
    borderWidth: 1,
    borderColor: c.brandBorder,
    borderRadius: 16,
    padding: 12,
  },
  arrivedText: {
    color: c.brandText,
    fontWeight: '600',
  },
  arrivedWait: {
    color: c.brandText,
    fontWeight: '700',
    marginTop: 4,
  },
  securityNotice: {
    color: c.muted,
    fontSize: 13,
    marginBottom: 8,
  },
  arrivedHint: {
    color: c.brandText,
    fontSize: 13,
  },
  noShowWarning: {
    color: c.warningText,
    fontWeight: '600',
    marginTop: 2,
  },
  driverCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceMuted,
  },
  driverInfo: {
    flex: 1,
    gap: 2,
  },
  driverName: {
    color: c.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  driverMeta: {
    fontSize: 13,
    color: c.muted,
  },
  eta: {
    fontSize: 18,
    fontWeight: '800',
    color: c.brandText,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  chatAction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chatActionPressed: { opacity: 0.75 },
  mapWrap: {
    flex: 1,
    minHeight: 200,
  },
  map: {
    flex: 1,
  },
  mapLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: c.surfaceMuted,
  },
  mapLoadingText: {
    color: c.muted,
  },
  freshness: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    fontSize: 12,
    color: c.inkSoft,
    backgroundColor: c.surfaceGlass,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  pointsSummary: {
    gap: 6,
  },
  pointText: {
    flex: 1,
    color: c.ink,
    fontWeight: '600',
  },
}));
