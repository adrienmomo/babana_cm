import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { asRideId, StatusBarTint } from '@babana/navigation';
import { Appear, Avatar, SlidingSheet } from '@babana/ui';
import { MapView, type LatLng, type MapMarker } from '@babana/maps';
import type { ConnectionState } from '@babana/api-client';
import type { realtime } from '@babana/contracts';
import { AvailabilityToggle } from '../components/AvailabilityToggle';
import {
  RECENTER_BUTTON_SIZE,
  RecenterButton,
} from '../components/RecenterButton';
import {
  SECURITY_BUTTON_SIZE,
  SecurityCenter,
} from '../components/SecurityCenter';
import { getCurrentPosition } from '../location';
import { useDriverPosition } from '../location/useDriverPosition';
import {
  ARRIVAL_RADIUS_METERS,
  POSITION_IMPRECISE_METERS,
  ROUTE_DEVIATION_METERS,
  ROUTE_REFRESH_MS,
  ROUTE_RETRY_COOLDOWN_MS,
} from '../../config';
import { ProposalPanel } from '../rideFlow/ProposalPanel';
import {
  ActiveRidePanel,
  type ActiveRideResume,
  type RideFlowSettings,
  type RideMapState,
} from '../rideFlow/ActiveRidePanel';
import { replaceWithSettlement } from '../navigation/transitions';
import { cardsOf, makeStyles, radius, shadow, useColors } from '../theme';
import { usePreferences } from '../preferences';
import { fetchActivity, fetchWallet } from '../api/cash';
import { formatMoney, ridesLabel } from '../format';
import { apiClient, authClient } from '../auth';
import {
  ensureRealtimeConnected,
  onRealtimeConnectionStateChange,
  onRealtimeMessage,
  realtimeClient,
} from '../realtime';
import { isProposalHandled, markProposalHandled } from '../proposalDedup';
import { consumePendingProposalNavigation } from '../push/handlers';
import { attachProposalHost } from '../proposalWatch';
import { PressableScale } from '../components/PressableScale';
import { useOnlineReadiness } from '../useOnlineReadiness';
import { refreshOnlineReadiness } from '../onlineReadiness';
import { EASE_IN_OUT } from '../motion';
import type {
  ActiveRideParams,
  DriverParamList,
  ProposalParams,
} from '../navigation/types';
import { getLocale, t, useLocale } from '@babana/i18n';

/**
 * Écran d'accueil (L6-11) : l'écran permanent de l'app Chauffeur (`navigation/types.ts`) -- la
 * carte, qui ne quitte jamais l'écran pendant une course. Il porte la bascule en ligne/hors ligne,
 * et c'est lui qui héberge tout le déroulé sur cette même carte (`rideFlow/`) :
 *
 *   repos -> proposition (Refuser/Accepter prennent la place des deux boutons flottants)
 *         -> approche (l'itinéraire vers le client s'affiche) -> « Sur place » à proximité
 *         -> « Commencer la course » -> trajet (l'itinéraire vers la destination se charge)
 *         -> « Terminer » -> écran de règlement.
 *
 * L'écoute des messages qui ouvrent une proposition (`proposal.new`, et
 * `session.synced.activeProposal` -- une proposition retrouvée après reconnexion ou relance, L7-04)
 * vit ici ; la notification qui ouvre l'app (`Home: { proposal }`) aboutit au même endroit.
 */

type Props = NativeStackScreenProps<DriverParamList, 'Home'>;

// Centre de la carte tant que la position du chauffeur n'est pas connue (ou refusée) -- même
// repère que l'app Client : jamais un écran vide, jamais une position inventée pour le chauffeur
// (le repère « chauffeur » n'apparaît qu'avec une vraie lecture).
const DOUALA_DEFAULT_CENTER: LatLng = { latitude: 4.0511, longitude: 9.7679 };

type Flow =
  | { kind: 'idle' }
  | { kind: 'proposal'; params: ProposalParams }
  | { kind: 'ride'; ride: ActiveRideParams; resume?: ActiveRideResume };

const IDLE: Flow = { kind: 'idle' };

// Course directe : un pilote sur sa moto (dessin fourni par le maître d'ouvrage, 28 novembre),
// détouré en masque et teinté en vert par le thème, sur fond blanc. Assez grand pour un pouce
// ganté, sans masquer la carte.
const DIRECT_RIDE_ICON = require('../assets/direct-ride.png');
// Portefeuille du bouton « Solde » (dessin de l'app, 28 novembre), teinté par le thème.
const WALLET_ICON = require('../assets/wallet.png');
const DIRECT_RIDE_BUTTON_SIZE = 56;
const MAP_CONTROLS_GAP = 12;
// Barre rouge « Commandes indisponibles » (1er décembre) : fine, collée au haut de l'écran.
const BLOCKED_BAR_HEIGHT = 44;

/** La course que `session.synced` demande de rouvrir, ou `null`. L'attente « Sur place » est
 * mesurée entre deux heures du serveur, puis reportée sur l'horloge de ce téléphone -- même règle
 * que `driver.arrived` dans le panneau. */
function resumedRideFrom(
  payload: realtime.SessionSyncedMessage['payload'],
): { ride: ActiveRideParams; resume?: ActiveRideResume } | null {
  const { activeRide, activeRideId, activeRideState } = payload;
  if (!payload.rideStateKnown || !activeRide || !activeRideId) return null;
  if (activeRideState !== 'assigned' && activeRideState !== 'in_progress')
    return null;
  const ride: ActiveRideParams = {
    rideId: asRideId(activeRideId),
    origin: activeRide.origin,
    destination: activeRide.destination,
    amount: activeRide.amount,
    distanceMeters: activeRide.distanceMeters,
    clientPhoneNumber: activeRide.clientPhoneNumber,
    ...(activeRide.thirdParty ? { thirdParty: true } : {}),
    pickupNote: activeRide.pickupNote,
    directClientName: activeRide.directClientName,
  };
  if (activeRideState === 'in_progress')
    return { ride, resume: { stage: 'transit' } };
  if (activeRide.arrivedAt) {
    const ageMs = Math.max(
      0,
      Date.parse(payload.serverTime) - Date.parse(activeRide.arrivedAt),
    );
    return {
      ride,
      resume: {
        stage: 'arrived',
        arrivedAtLocalMs: Date.now() - (Number.isNaN(ageMs) ? 0 : ageMs),
        noShowGraceSeconds: activeRide.noShowGraceSeconds,
      },
    };
  }
  return { ride };
}

// États de course qui interdisent le passage hors ligne (L3-04, critère 2) -- mêmes valeurs que
// `TOGETHER_STATES` côté Odoo (`babana_ride.py`, cité dans TrackingScreen.tsx côté Client) : un
// chauffeur affecté ou en course est engagé, jamais entre les deux.
const ACTIVE_RIDE_STATES: ReadonlySet<
  realtime.SessionSyncedMessage['payload']['activeRideState']
> = new Set(['assigned', 'in_progress']);

function isSessionSyncedMessage(
  message: realtime.ServerToClientMessage,
): message is realtime.SessionSyncedMessage {
  return message.type === 'session.synced';
}

function isProposalNewMessage(
  message: realtime.ServerToClientMessage,
): message is realtime.ProposalNewMessage {
  return message.type === 'proposal.new';
}

const RIDE_SETTINGS: RideFlowSettings = {
  arrivalRadiusMeters: ARRIVAL_RADIUS_METERS,
  routeRetryCooldownMs: ROUTE_RETRY_COOLDOWN_MS,
  routeDeviationMeters: ROUTE_DEVIATION_METERS,
  routeRefreshMs: ROUTE_REFRESH_MS,
};

/** Montant du jour quand le chauffeur l'a masqué (Paramètres). */
export const HIDDEN_AMOUNT = '•••• FCFA';

export function HomeScreen({ navigation, route }: Props) {
  const styles = useStyles();
  useLocale();
  const preferences = usePreferences();
  const colors = useColors();
  const user = authClient.getUser();
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    realtimeClient.getState(),
  );
  // Lu depuis session.synced (activeRideState), jamais deviné (invariant 3) -- session.resync est
  // déjà envoyé automatiquement à chaque connexion établie, initiale ou après coupure
  // (@babana/api-client/realtime/connection.ts), donc une réponse arrive sans action de cet écran.
  const [inCourse, setInCourse] = useState(false);
  const [flow, setFlow] = useState<Flow>(IDLE);
  // Lu de façon synchrone par les gestionnaires de messages (l'effet d'abonnement ne s'exécute
  // qu'une fois) : deux propositions ne s'affichent jamais ensemble (L6-12, critère 5).
  const flowRef = useRef<Flow>(IDLE);
  // Ce que le panneau de course demande à la carte de dessiner (étape + itinéraire).
  const [rideMap, setRideMap] = useState<RideMapState | null>(null);
  // 28 novembre : « N commandes » du jour remplace l'encaissé -- le compte d'Odoo (dernière barre
  // de `GET /drivers/me/activity`, la journée en cours), jamais recompté ici (invariant 3). `null`
  // tant qu'il n'est pas connu, affiché « — » plutôt qu'un zéro inventé.
  const [ridesToday, setRidesToday] = useState<number | null>(null);
  // Dessous, en gras : l'encaissé du jour -- la même dernière barre d'activité (montant des courses
  // réglées aujourd'hui), le chiffre d'Odoo, jamais recalculé.
  const [collectedToday, setCollectedToday] = useState<number | null>(null);
  // Bouton « Solde » (28 novembre) : le solde tel qu'Odoo le tient, en rouge quand le passage en
  // ligne est bloqué (`blocked`, décidé par le serveur). `null` tant qu'il n'est pas connu.
  const [wallet, setWallet] = useState<{
    balance: number;
    blocked: boolean;
  } | null>(null);
  // Bouton « recentrer » : chaque appui ramène la carte sur le chauffeur (`recenterSignal`).
  const [recenterSignal, setRecenterSignal] = useState(0);
  // La feuille de l'accueil se baisse pour la carte (27 décembre) : la hauteur couverte, posée
  // (pour la carte) et image par image (pour les boutons qui flottent au-dessus de son bord).
  const [sheetCover, setSheetCover] = useState(0);
  const sheetCoverValue = useSharedValue(0);
  const floatStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -sheetCoverValue.value }] }));
  // 19 novembre : la priorité du chauffeur, telle que le serveur l'envoie (`GET /me`), relue avec
  // la recette -- une course terminée ou une proposition expirée la fait bouger.
  const [priority, setPriority] = useState(() => user?.driverPriority);
  // 1er décembre : ce qui empêche le passage en ligne (téléphone et serveur). Non vide : la bascule
  // et « Course directe » sont grisées, et la barre rouge ouvre la liste des actions.
  const { blockers } = useOnlineReadiness(navigation);
  const blocked = blockers.length > 0;
  // La barre d'état rouge ne vaut que pour l'accueil : rendue à son thème dès qu'un autre écran
  // passe devant.
  const [focused, setFocused] = useState(true);
  useEffect(() => {
    const offFocus = navigation.addListener('focus', () => setFocused(true));
    const offBlur = navigation.addListener('blur', () => setFocused(false));
    return () => {
      offFocus();
      offBlur();
    };
  }, [navigation]);

  // Dernière position connue (`useDriverPosition`) : une lecture ponctuelle à l'ouverture, puis les
  // positions du téléphone, en ligne comme hors ligne (11 décembre) ; à la réouverture, la
  // dernière gardée sur le téléphone. `null` : rien de connu, la carte reste sur le centre par
  // défaut. La moto est grise tant que la position ne part pas au serveur (`live`) ou n'est pas
  // encore fraîche (`fresh`).
  const { position, live, fresh, accuracyMeters } = useDriverPosition(focused);
  // 13 décembre : la position des services Google avant le GPS. Dit, jamais bloquant.
  const imprecise = fresh && accuracyMeters !== null && accuracyMeters > POSITION_IMPRECISE_METERS;

  const changeFlow = useCallback((next: Flow) => {
    flowRef.current = next;
    setFlow(next);
    if (next.kind !== 'ride') setRideMap(null);
  }, []);

  useEffect(() => {
    ensureRealtimeConnected();
    // Cet écran écoute les propositions : tant qu'il est monté, `proposalWatch` (app fermée) se tait.
    const detachProposalHost = attachProposalHost();

    // Le registre partagé (`proposalDedup`) couvre en plus le cas où le WebSocket et la
    // notification annoncent la même proposition (L7-04, critère 2).
    function openProposal(params: ProposalParams): void {
      if (flowRef.current.kind !== 'idle') return;
      changeFlow({ kind: 'proposal', params });
    }

    function openProposalFromRealtime(
      params: Extract<ProposalParams, { source?: 'realtime' }>,
    ): void {
      if (isProposalHandled(params.rideId) || flowRef.current.kind !== 'idle')
        return;
      markProposalHandled(params.rideId);
      openProposal(params);
    }

    // Démarrage à froid depuis un appui sur la notification, avant que la navigation ne soit
    // prête (`push/handlers.ts`) : la proposition en attente est ouverte ici, une fois montés.
    const pending = consumePendingProposalNavigation();
    if (pending) {
      openProposal({
        source: 'notification',
        rideId: asRideId(pending.rideId),
        expiresAt: pending.expiresAt,
      });
    }

    const unsubscribeConnectionState =
      onRealtimeConnectionStateChange(setConnectionState);

    const unsubscribeMessages = onRealtimeMessage(message => {
      if (isSessionSyncedMessage(message)) {
        // `rideStateKnown: false` -> Odoo était injoignable : l'état de course est indéterminé,
        // on garde celui qu'on a (L7-04, 6 septembre). `activeProposal`, lui, est fiable quel que
        // soit ce drapeau -- il est lu en Redis.
        if (message.payload.rideStateKnown) {
          setInCourse(ACTIVE_RIDE_STATES.has(message.payload.activeRideState));
        }
        // 6 novembre (L3-11, état complet) : une app relancée en pleine course retombait sur
        // l'accueil. La course se rouvre à son étape réelle -- sauf si elle est déjà à l'écran
        // (simple reconnexion : le panneau en cours sait déjà où il en est).
        const resumed = resumedRideFrom(message.payload);
        if (resumed) {
          const current = flowRef.current;
          if (
            current.kind !== 'ride' ||
            current.ride.rideId !== resumed.ride.rideId
          ) {
            changeFlow({ kind: 'ride', ...resumed });
          }
        }
        // L7-04 : une proposition active retrouvée par resynchronisation (app relancée en pleine
        // proposition, ou reconnexion réseau) -- l'app n'a jamais reçu `proposal.new`, c'est
        // `session.synced` qui la lui apprend, avec sa **véritable** échéance. `null` explicite
        // quand il n'y en a pas : rien à ouvrir, aucune inférence.
        const active = message.payload.activeProposal;
        if (active) {
          openProposalFromRealtime({
            source: 'realtime',
            rideId: asRideId(active.rideId),
            origin: active.origin,
            destination: active.destination,
            amount: active.amount,
            distanceMeters: active.distanceMeters,
            distanceToOriginMeters: active.distanceToOriginMeters,
            expiresAt: active.expiresAt,
            emittedAt: active.emittedAt,
            ...(active.thirdParty ? { thirdParty: true } : {}),
            pickupNote: active.pickupNote,
            serverNow: message.payload.serverTime,
          });
        }
      } else if (isProposalNewMessage(message)) {
        // Le message entier est transmis (pas seulement rideId) : `proposal.new` ne repasse
        // jamais deux fois sur `onRealtimeMessage`. `emittedAt` vient de l'enveloppe -- signalé
        // au serveur à l'affichage réel (`proposal.seen`, L7-04).
        openProposalFromRealtime({
          source: 'realtime',
          rideId: asRideId(message.payload.rideId),
          origin: message.payload.origin,
          destination: message.payload.destination,
          amount: message.payload.amount,
          distanceMeters: message.payload.distanceMeters,
          distanceToOriginMeters: message.payload.distanceToOriginMeters,
          expiresAt: message.payload.expiresAt,
          emittedAt: message.emittedAt,
          ...(message.payload.thirdParty ? { thirdParty: true } : {}),
          pickupNote: message.payload.pickupNote,
          serverNow: message.emittedAt,
        });
      }
    });

    return () => {
      detachProposalHost();
      unsubscribeConnectionState();
      unsubscribeMessages();
    };
  }, [changeFlow]);

  // Relu à l'ouverture et à chaque retour sur l'accueil : après un règlement (qui remplace la pile,
  // donc remonte cet écran) ou une demande faite depuis l'écran « Solde ». Et au retour au repos
  // (2 décembre) : une course annulée ou une proposition manquée se déroulent ici, sans quitter
  // l'écran, et changent la priorité.
  const reloadStatsRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchWallet().then(
        next => {
          if (!cancelled)
            setWallet({ balance: next.balance, blocked: next.blocked });
        },
        () => undefined,
      );
      fetchActivity().then(
        activity => {
          const today = activity.day[activity.day.length - 1];
          if (!cancelled && today) {
            setRidesToday(today.rides);
            setCollectedToday(today.collected);
          }
        },
        () => undefined, // hors connexion : on garde le dernier chiffre connu
      );
      authClient.refreshUser(apiClient).then(
        state => {
          if (!cancelled && state.user?.driverPriority)
            setPriority(state.user.driverPriority);
        },
        () => undefined,
      );
    };
    load();
    reloadStatsRef.current = load;
    const unsubscribeFocus = navigation.addListener('focus', load);
    return () => {
      cancelled = true;
      reloadStatsRef.current = () => undefined;
      unsubscribeFocus();
    };
  }, [navigation]);

  const previousFlowKind = useRef(flow.kind);
  useEffect(() => {
    if (flow.kind === 'idle' && previousFlowKind.current !== 'idle') reloadStatsRef.current();
    previousFlowKind.current = flow.kind;
  }, [flow.kind]);

  // Course directe (27 novembre) : créée par `DirectRideScreen`, elle s'ouvre ici « Sur place » --
  // le chauffeur est déjà avec son client, il n'a plus qu'à glisser « Commencer ».
  const directRide = route.params?.directRide;
  useEffect(() => {
    if (!directRide || flowRef.current.kind !== 'idle') return;
    setInCourse(true);
    changeFlow({
      kind: 'ride',
      ride: directRide.ride,
      resume: {
        stage: 'arrived',
        arrivedAtLocalMs: Date.now(),
        noShowGraceSeconds: directRide.noShowGraceSeconds,
      },
    });
    navigation.setParams({ directRide: undefined });
  }, [directRide, changeFlow, navigation]);

  // Notification touchée app déjà ouverte (`push/handlers.ts` -> `navigate('Home', { proposal })`).
  const notifiedProposal = route.params?.proposal;
  useEffect(() => {
    if (notifiedProposal && flowRef.current.kind === 'idle') {
      changeFlow({ kind: 'proposal', params: notifiedProposal });
    }
  }, [notifiedProposal, changeFlow]);

  const handleAccepted = useCallback(
    (ride: ActiveRideParams) => {
      setInCourse(true);
      changeFlow({ kind: 'ride', ride });
    },
    [changeFlow],
  );
  const handleDismissed = useCallback(() => changeFlow(IDLE), [changeFlow]);
  // Course terminée autrement que par « Terminer » (annulée) : le chauffeur est libre -- sans cela
  // `inCourse`, posé à l'acceptation, resterait vrai et la bascule hors ligne bloquée.
  const handleRideEnded = useCallback(() => {
    setInCourse(false);
    changeFlow(IDLE);
  }, [changeFlow]);
  const handleSettle = useCallback(
    (params: DriverParamList['Settlement']) =>
      replaceWithSettlement(navigation, params),
    [navigation],
  );
  const handleMapState = useCallback(
    (state: RideMapState) => setRideMap(state),
    [],
  );
  const handleRecenter = useCallback(() => setRecenterSignal(n => n + 1), []);
  const getSecurityPosition = useCallback(() => getCurrentPosition(), []);

  function goToWallet() {
    navigation.navigate('Wallet');
  }
  function openChecklist() {
    navigation.navigate('OnlineChecklist');
  }

  const ride = flow.kind === 'ride' ? flow.ride : null;
  const markers: MapMarker[] = [];
  // Hors ligne, ou position pas encore fraîche, la moto reste sur la carte, en gris (11 décembre).
  if (position) markers.push({ id: 'me', kind: 'driver', position, inactive: !live || !fresh });
  if (ride && rideMap) {
    markers.push(
      rideMap.stage === 'transit'
        ? { id: 'dropoff', kind: 'dropoff', position: ride.destination }
        : { id: 'pickup', kind: 'pickup', position: ride.origin },
    );
    // L6-21 : les arrêts prévus restants, une épingle chacun, dès qu'ils sont connus.
    for (const stop of rideMap.stops) {
      markers.push({
        id: `stop-${stop.id}`,
        kind: 'stop',
        position: stop.position,
        label: stop.label ?? undefined,
      });
    }
  }
  // La carte suit toujours le chauffeur, course comprise (demande du 6 novembre) : elle cadre
  // l'itinéraire quand il change (fournisseur de carte), puis revient sur son repère au relevé
  // suivant. Avant le premier relevé : la prise en charge en course, Douala sinon.
  const center = position ?? (ride ? ride.origin : DOUALA_DEFAULT_CENTER);

  return (
    <View style={styles.container}>
      <MapView
        appearance={colors.scheme}
        center={center}
        frameRoute={false}
        // En course, le sens de la marche en haut (3 décembre) ; au repos, le nord.
        followHeading={Boolean(ride)}
        markers={markers}
        recenterSignal={recenterSignal}
        route={ride && rideMap?.route ? rideMap.route : undefined}
        // Au repos, la moto au milieu de la partie visible, au-dessus de la feuille.
        bottomInset={flow.kind === 'idle' ? sheetCover : 0}
        style={styles.map}
      />

      {flow.kind === 'idle' && blocked ? (
        <>
          {/* La barre continue sous l'heure et la batterie : la barre d'état prend sa couleur, le
              temps que l'accueil est à l'écran (StatusBarTint : edge-to-edge, 18 décembre). */}
          {focused ? (
            <>
              <StatusBar barStyle="light-content" />
              <StatusBarTint color={colors.danger} />
            </>
          ) : null}
          <Appear kind="fade" style={styles.blockedBar}>
            <Pressable
              testID="home-blocked-bar"
              accessibilityRole="button"
              accessibilityLabel={t("Commandes indisponibles -- voir ce qu'il faut corriger")}
              onPress={openChecklist}
              style={styles.blockedBarPress}
            >
              <Text style={styles.blockedBarText} numberOfLines={1}>
                {t('Commandes indisponibles')}
              </Text>
              <View style={styles.blockedBarChevron}>
                <Text style={styles.blockedBarChevronGlyph}>›</Text>
              </View>
            </Pressable>
          </Appear>
        </>
      ) : null}

      {flow.kind === 'idle' ? (
        <>
          {/* Avatar en haut à droite : le profil (priorité, documents, déconnexion). Seulement au
              repos -- pendant une proposition ou une course, rien ne doit détourner du déroulé. */}
          <Appear
            kind="pop"
            style={[
              styles.profileButton,
              blocked ? styles.belowBlockedBar : null,
            ]}
          >
            <PressableScale
              testID="home-open-profile"
              accessibilityRole="button"
              accessibilityLabel={t('Mon profil')}
              pressedScale={0.92}
              onPress={() => navigation.navigate('Account')}
            >
              <Avatar
                name={user?.displayName ?? ''}
                photoUrl={user?.photoUrl ?? null}
                size={44}
                testID="home-profile-avatar"
              />
            </PressableScale>
          </Appear>

          <Appear
            kind="fade"
            style={[styles.statusChip, blocked ? styles.belowBlockedBar : null]}
            pointerEvents="none"
          >
            <StatusDot state={connectionState} />
            <Text style={styles.connectionState} testID="connection-state">
              {connectionState === 'connected'
                ? t('Connexion au service établie')
                : connectionState === 'connecting'
                ? t('Connexion en cours…')
                : t('Hors connexion')}
            </Text>
          </Appear>

          {/* 13 décembre : « Position imprécise », sous la pastille de connexion -- un simple
              avertissement, la position compte et les commandes arrivent. */}
          {imprecise && accuracyMeters !== null ? (
            <Appear
              kind="fade"
              style={[styles.imprecisionChip, blocked ? styles.belowBlockedBar : null]}
              pointerEvents="none"
              testID="home-position-imprecise"
            >
              <Text style={styles.imprecisionText}>{t('Position imprécise · ± {accuracy}', { accuracy: formatAccuracy(accuracyMeters) })}</Text>
            </Appear>
          ) : null}

          {/* Panneau du bas, collé au bord de l'écran : la priorité (vers « Ma priorité ») et l'encaissé
              du jour (vers « Ma caisse ») sur une ligne, la bascule à glisser dessous -- au pouce, sur une moto, sans quitter la carte
              des yeux (D20). Pendant une proposition ou une course, le panneau du déroulé prend sa place. */}
          <SlidingSheet
            testID="home-bottom-panel"
            style={styles.sheetPanel}
            onCover={setSheetCover}
            coverValue={sheetCoverValue}
            // La ligne Priorité · Encaissé en haut, la bascule en bas (maître d'ouvrage, 27 décembre) :
            // baissée, la ligne monte et s'efface sous la poignée, la bascule reste -- passer hors
            // ligne ne demande jamais de rouvrir la feuille.
            peekPlacement="bottom"
            peek={
              <AvailabilityToggle
                inCourse={inCourse}
                onNavigateToWallet={goToWallet}
                blocked={blocked}
                onOpenChecklist={openChecklist}
                onRefused={refreshOnlineReadiness}
              />
            }
          >
            <View style={styles.panelRow} testID="home-panel-row">
              <Pressable
                testID="home-go-to-priority"
                accessibilityRole="button"
                accessibilityLabel={
                  priority
                    ? t('Priorité : {total} sur {max} points', { total: priority.total, max: priority.max })
                    : t('Priorité')
                }
                onPress={() => navigation.navigate('Priority')}
                android_ripple={{ color: colors.border, borderless: false }}
                style={styles.panelTile}
              >
                <View style={styles.tileLine}>
                  <Text style={styles.todayLabel}>{t('Priorité')}</Text>
                  <Text style={styles.chevron}>›</Text>
                </View>
                <View style={styles.tileLine} testID="home-priority-value">
                  <Text style={styles.todayAmount}>
                    {priority ? String(priority.total) : '—'}
                  </Text>
                  {priority ? (
                    <Text
                      style={styles.priorityMax}
                    >{`/ ${priority.max}`}</Text>
                  ) : null}
                </View>
              </Pressable>
              <Pressable
                testID="home-go-to-cash"
                accessibilityRole="button"
                onPress={() => navigation.navigate('Cash')}
                android_ripple={{ color: colors.border }}
                style={[styles.panelTile, styles.panelTileEnd]}
              >
                <View testID="home-today-total" style={styles.todayTotal}>
                  <View style={styles.tileLine}>
                    <Text style={styles.todayLabel} testID="home-today-rides">
                      {ridesToday === null ? '—' : ridesLabel(ridesToday)}
                    </Text>
                    <Text style={styles.chevron}>›</Text>
                  </View>
                  {/* « Masquer mes revenus » (Paramètres, 20 décembre) : la carte se voit dans la
                      rue ; le montant reste lisible dans « Ma caisse ». */}
                  <Text
                    style={styles.todayAmount}
                    testID="home-today-amount"
                    accessibilityLabel={preferences.hideEarnings ? t('Montant masqué') : undefined}
                  >
                    {collectedToday === null
                      ? '—'
                      : preferences.hideEarnings
                        ? HIDDEN_AMOUNT
                        : formatMoney(collectedToday)}
                  </Text>
                </View>
              </Pressable>
            </View>
          </SlidingSheet>
          {/* Les boutons de la carte flottent au-dessus du bord de la feuille et la suivent pendant
              le geste : une couche hors de la feuille, déplacée de la hauteur couverte. */}
          <Animated.View style={[styles.floatLayer, floatStyle]} pointerEvents="box-none" testID="home-map-floats">
            {/* Course directe (27 novembre) : un client arrête le chauffeur dans la rue, sans
                l'application. Bouton rond flottant sur la carte, en bas à gauche, ancré au-dessus
                du panneau -- il suit sa hauteur, quelle qu'elle soit. */}
            {/* Sécurité (28 novembre), en bas à droite, et « recentrer » juste au-dessus -- même
                ancrage que la course directe, en face. */}
            <View style={styles.rightFloat} testID="home-map-controls">
              <Appear kind="pop" index={1}>
                <RecenterButton onPress={handleRecenter} />
              </Appear>
              <Appear kind="pop" index={2}>
                <SecurityCenter
                  rideId={null}
                  getPosition={getSecurityPosition}
                />
              </Appear>
            </View>
            {/* « Solde » (28 novembre), au-dessus de la course directe : ouvre « Argent ». L'icône seule,
                ni libellé ni montant (demande du maître d'ouvrage) ; rouge quand le serveur dit le
                passage en ligne bloqué, et le lecteur d'écran annonce le solde. */}
            <Appear kind="pop" index={1} style={styles.moneyFloat} testID="home-open-money-float">
            <PressableScale
              testID="home-open-money"
              accessibilityRole="button"
              accessibilityLabel={
                wallet ? t('Solde : {amount}', { amount: formatMoney(wallet.balance) }) : t('Solde')
              }
              onPress={() => navigation.navigate('Money')}
              hitSlop={6}
              pressedScale={0.9}
              style={() => styles.moneyButton}
            >
              <Image
                source={WALLET_ICON}
                style={[
                  styles.moneyIcon,
                  wallet?.blocked ? styles.moneyBlocked : null,
                ]}
                testID="home-wallet-icon"
                accessibilityIgnoresInvertColors
              />
            </PressableScale>
            </Appear>
            <Appear kind="pop" index={2} style={styles.directRideFloat} testID="home-direct-ride-float">
            <PressableScale
              testID="home-direct-ride"
              accessibilityRole="button"
              accessibilityLabel={
                blocked
                  ? t("Course directe indisponible -- voir ce qu'il faut corriger")
                  : t("Course directe : prendre un client sans l'application")
              }
              accessibilityState={{ disabled: blocked }}
              // Grisée tant que le passage en ligne est bloqué : un appui mène à ce qu'il faut corriger.
              onPress={() =>
                blocked ? openChecklist() : navigation.navigate('DirectRide')
              }
              hitSlop={8}
              pressedScale={0.9}
              style={() => [
                styles.directRide,
                blocked ? styles.directRideBlocked : null,
              ]}
            >
              <Image
                source={DIRECT_RIDE_ICON}
                style={[
                  styles.directRideIcon,
                  blocked ? styles.directRideIconBlocked : null,
                ]}
                testID="home-direct-ride-icon"
                accessibilityIgnoresInvertColors
              />
            </PressableScale>
            </Appear>
          </Animated.View>
        </>
      ) : null}

      {flow.kind === 'proposal' ? (
        <View
          key={`proposal-${flow.params.rideId}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="box-none"
        >
          <ProposalPanel
            // Une autre proposition (autre course) repart d'un panneau neuf.
            key={flow.params.rideId}
            params={flow.params}
            onDismiss={handleDismissed}
            onAccepted={handleAccepted}
          />
        </View>
      ) : null}

      {flow.kind === 'ride' ? (
        <View
          key={`ride-${flow.ride.rideId}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="box-none"
        >
          <ActiveRidePanel
            key={flow.ride.rideId}
            ride={flow.ride}
            resume={flow.resume}
            position={position}
            settings={RIDE_SETTINGS}
            onMapState={handleMapState}
            onSettle={handleSettle}
            onEnded={handleRideEnded}
            onRecenter={handleRecenter}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Pastille d'état de la connexion : teal fixe connecté, ambre qui bat en reconnexion, rouge
 * hors connexion -- l'état se lit du coin de l'œil, le libellé à côté le dit en toutes lettres. */
/** « ± 800 m », « ± 1,2 km » : la précision d'une position, arrondie comme on la dit. */
function formatAccuracy(meters: number): string {
  if (meters < 1_000) return `${Math.round(meters / 10) * 10} m`;
  const km = (meters / 1_000).toFixed(1);
  return `${getLocale() === 'fr' ? km.replace('.', ',') : km} km`;
}

function StatusDot({ state }: { state: ConnectionState }) {
  const colors = useColors();
  const beat = useSharedValue(1);
  const connecting = state === 'connecting';
  useEffect(() => {
    if (!connecting) {
      cancelAnimation(beat);
      beat.value = withTiming(1);
      return;
    }
    beat.value = withRepeat(
      withSequence(
        withTiming(0.35, { duration: 520, easing: EASE_IN_OUT }),
        withTiming(1, { duration: 520, easing: EASE_IN_OUT }),
      ),
      -1,
    );
    return () => cancelAnimation(beat);
  }, [connecting, beat]);
  const style = useAnimatedStyle(() => ({ opacity: beat.value }));
  const color =
    state === 'connected'
      ? colors.brand
      : connecting
      ? colors.warning
      : colors.danger;
  return (
    <Animated.View
      testID="connection-dot"
      style={[dotStyles.dot, { backgroundColor: color }, style]}
    />
  );
}

const useStyles = makeStyles(c => ({
  container: {
    flex: 1,
  },
  map: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  profileButton: {
    position: 'absolute',
    top: 8,
    right: 12,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: c.surface,
    ...shadow,
  },

  blockedBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: BLOCKED_BAR_HEIGHT,
    backgroundColor: c.danger,
  },
  blockedBarPress: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 48,
  },
  blockedBarText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  blockedBarChevron: {
    position: 'absolute',
    right: 12,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockedBarChevronGlyph: {
    color: c.danger,
    fontSize: 20,
    fontWeight: '800',
    marginTop: -3,
  },
  // Avatar et pastille de connexion passent sous la barre rouge.
  belowBlockedBar: {
    marginTop: BLOCKED_BAR_HEIGHT,
  },
  statusChip: {
    ...cardsOf(c).floating,
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    paddingVertical: 6,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  connectionState: {
    color: c.inkSoft,
    fontWeight: '600',
  },
  imprecisionChip: {
    ...cardsOf(c).floating,
    position: 'absolute',
    top: 56,
    alignSelf: 'center',
    paddingVertical: 5,
    paddingHorizontal: 12,
    backgroundColor: c.warningSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.warningBorder,
  },
  imprecisionText: {
    color: c.warningText,
    fontSize: 13,
    fontWeight: '600',
  },
  // Feuille du bas : pleine largeur, coins du haut arrondis seulement -- elle sort du bord de
  // l'écran. Posée et glissée par `SlidingSheet` (27 décembre).
  sheetPanel: {
    backgroundColor: c.surface,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 20,
    gap: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
    ...shadow,
    shadowOffset: { width: 0, height: -3 },
  },
  panelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'stretch',
    gap: 10,
  },
  // Deux cartes côte à côte (29 novembre) : un libellé discret, un grand chiffre.
  panelTile: {
    flex: 1,
    // 48 à 56 dp (décision du 28 novembre : deux accès compacts).
    minHeight: 56,
    justifyContent: 'center',
    gap: 2,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: c.surfaceMuted,
    overflow: 'hidden',
  },
  panelTileEnd: {
    alignItems: 'flex-end',
  },
  tileLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  chevron: {
    color: c.subtle,
    fontSize: 13,
  },
  priorityMax: {
    color: c.muted,
    fontSize: 15,
    fontWeight: '600',
  },
  todayTotal: {
    alignItems: 'flex-end',
  },
  todayLabel: {
    color: c.muted,
    fontSize: 13,
  },
  // Couche sans hauteur collée au bas de l'écran : les boutons s'y placent au-dessus du bord de la
  // feuille (décalages négatifs), et elle monte avec la feuille.
  floatLayer: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 0 },
  rightFloat: {
    position: 'absolute',
    right: 16,
    // Même ancrage que la course directe : 16 dp au-dessus du bord du panneau.
    top: -(RECENTER_BUTTON_SIZE + MAP_CONTROLS_GAP + SECURITY_BUTTON_SIZE + 16),
    gap: MAP_CONTROLS_GAP,
    alignItems: 'center',
  },
  /** Placement de la course directe, porté par son entrée (`Appear`) : l'entrée et l'enfoncement
   * n'écrivent pas tous deux \`transform\`. */
  directRideFloat: {
    position: 'absolute',
    left: 16,
    top: -(DIRECT_RIDE_BUTTON_SIZE + 16),
  },
  directRide: {
    width: DIRECT_RIDE_BUTTON_SIZE,
    height: DIRECT_RIDE_BUTTON_SIZE,
    borderRadius: DIRECT_RIDE_BUTTON_SIZE / 2,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  /** Placement du solde, porté par son entrée (`Appear`), comme la course directe. */
  moneyFloat: {
    position: 'absolute',
    left: 16,
    top: -(
      DIRECT_RIDE_BUTTON_SIZE +
      16 +
      MAP_CONTROLS_GAP +
      DIRECT_RIDE_BUTTON_SIZE
    ),
  },
  moneyButton: {
    // Même bouton rond que la course directe, juste au-dessus.
    width: DIRECT_RIDE_BUTTON_SIZE,
    height: DIRECT_RIDE_BUTTON_SIZE,
    borderRadius: DIRECT_RIDE_BUTTON_SIZE / 2,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  directRideBlocked: {
    backgroundColor: c.surfaceMuted,
  },
  directRideIconBlocked: {
    tintColor: c.subtle,
  },
  moneyIcon: {
    width: 30,
    height: 30,
    tintColor: c.brand,
  },
  moneyBlocked: {
    tintColor: c.danger,
  },
  // Le dessin est large : à 32 px, ses coins restent à ~8 px du bord du cercle.
  directRideIcon: {
    width: 32,
    height: 32,
    tintColor: c.brand,
  },
  todayAmount: {
    color: c.ink,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
}));

const dotStyles = StyleSheet.create({
  dot: { width: 8, height: 8, borderRadius: 4 },
});
