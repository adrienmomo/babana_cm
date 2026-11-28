import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { asRideId } from '@babana/navigation';
import { Avatar } from '@babana/ui';
import { MapView, type LatLng, type MapMarker } from '@babana/maps';
import type { ConnectionState } from '@babana/api-client';
import type { realtime } from '@babana/contracts';
import { AvailabilityToggle } from '../components/AvailabilityToggle';
import { RECENTER_BUTTON_SIZE, RecenterButton } from '../components/RecenterButton';
import { SECURITY_BUTTON_SIZE, SecurityCenter } from '../components/SecurityCenter';
import { getCurrentPosition, locationTracker } from '../location';
import { ARRIVAL_RADIUS_METERS, ROUTE_DEVIATION_METERS, ROUTE_REFRESH_MS, ROUTE_RETRY_COOLDOWN_MS } from '../../config';
import { ProposalPanel } from '../rideFlow/ProposalPanel';
import { ActiveRidePanel, type ActiveRideResume, type RideFlowSettings, type RideMapState } from '../rideFlow/ActiveRidePanel';
import { replaceWithSettlement } from '../navigation/transitions';
import { cardsOf, makeStyles, radius, shadow, useColors } from '../theme';
import { fetchActivity, fetchCashSummary, fetchWallet } from '../api/cash';
import { formatMoney, ridesLabel } from '../format';
import { apiClient, authClient } from '../auth';
import { ensureRealtimeConnected, onRealtimeConnectionStateChange, onRealtimeMessage, realtimeClient } from '../realtime';
import { isProposalHandled, markProposalHandled } from '../proposalDedup';
import { consumePendingProposalNavigation } from '../push/handlers';
import { attachProposalHost } from '../proposalWatch';
import type { ActiveRideParams, DriverParamList, ProposalParams } from '../navigation/types';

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
const MONEY_BUTTON_HEIGHT = 44;

/** La course que `session.synced` demande de rouvrir, ou `null`. L'attente « Sur place » est
 * mesurée entre deux heures du serveur, puis reportée sur l'horloge de ce téléphone -- même règle
 * que `driver.arrived` dans le panneau. */
function resumedRideFrom(
  payload: realtime.SessionSyncedMessage['payload']
): { ride: ActiveRideParams; resume?: ActiveRideResume } | null {
  const { activeRide, activeRideId, activeRideState } = payload;
  if (!payload.rideStateKnown || !activeRide || !activeRideId) return null;
  if (activeRideState !== 'assigned' && activeRideState !== 'in_progress') return null;
  const ride: ActiveRideParams = {
    rideId: asRideId(activeRideId),
    origin: activeRide.origin,
    destination: activeRide.destination,
    amount: activeRide.amount,
    distanceMeters: activeRide.distanceMeters,
    clientPhoneNumber: activeRide.clientPhoneNumber,
    pickupNote: activeRide.pickupNote,
    directClientName: activeRide.directClientName,
  };
  if (activeRideState === 'in_progress') return { ride, resume: { stage: 'transit' } };
  if (activeRide.arrivedAt) {
    const ageMs = Math.max(0, Date.parse(payload.serverTime) - Date.parse(activeRide.arrivedAt));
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
const ACTIVE_RIDE_STATES: ReadonlySet<realtime.SessionSyncedMessage['payload']['activeRideState']> = new Set(['assigned', 'in_progress']);

function isSessionSyncedMessage(message: realtime.ServerToClientMessage): message is realtime.SessionSyncedMessage {
  return message.type === 'session.synced';
}

function isProposalNewMessage(message: realtime.ServerToClientMessage): message is realtime.ProposalNewMessage {
  return message.type === 'proposal.new';
}

const RIDE_SETTINGS: RideFlowSettings = {
  arrivalRadiusMeters: ARRIVAL_RADIUS_METERS,
  routeRetryCooldownMs: ROUTE_RETRY_COOLDOWN_MS,
  routeDeviationMeters: ROUTE_DEVIATION_METERS,
  routeRefreshMs: ROUTE_REFRESH_MS,
};

export function HomeScreen({ navigation, route }: Props) {
  const styles = useStyles();
  const colors = useColors();
  const user = authClient.getUser();
  const [connectionState, setConnectionState] = useState<ConnectionState>(() => realtimeClient.getState());
  // Lu depuis session.synced (activeRideState), jamais deviné (invariant 3) -- session.resync est
  // déjà envoyé automatiquement à chaque connexion établie, initiale ou après coupure
  // (@babana/api-client/realtime/connection.ts), donc une réponse arrive sans action de cet écran.
  const [inCourse, setInCourse] = useState(false);
  // Dernière position connue : une lecture ponctuelle à l'ouverture, puis les relevés de la capture
  // continue (`tracker.ts`, qui tourne déjà pour le service temps réel -- aucun second GPS). `null` :
  // refusée ou indisponible, la carte reste sur le centre par défaut.
  const [position, setPosition] = useState<LatLng | null>(null);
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
  // Dessous, en gras : l'encaissé du jour, le chiffre d'Odoo (`collectedToday`), jamais recalculé.
  const [collectedToday, setCollectedToday] = useState<number | null>(null);
  // Bouton « Solde » (28 novembre) : le solde tel qu'Odoo le tient, en rouge quand le passage en
  // ligne est bloqué (`blocked`, décidé par le serveur). `null` tant qu'il n'est pas connu.
  const [wallet, setWallet] = useState<{ balance: number; blocked: boolean } | null>(null);
  // Bouton « recentrer » : chaque appui ramène la carte sur le chauffeur (`recenterSignal`).
  const [recenterSignal, setRecenterSignal] = useState(0);
  // 19 novembre : la priorité du chauffeur, telle que le serveur l'envoie (`GET /me`), relue avec
  // la recette -- une course terminée ou une proposition expirée la fait bouger.
  const [priority, setPriority] = useState(() => user?.driverPriority);

  const changeFlow = useCallback((next: Flow) => {
    flowRef.current = next;
    setFlow(next);
    if (next.kind !== 'ride') setRideMap(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getCurrentPosition().then((fix) => {
      if (!cancelled && fix) setPosition(fix);
    });
    const unsubscribeFix = locationTracker.subscribeFix((fix) => {
      if (!cancelled) setPosition({ latitude: fix.latitude, longitude: fix.longitude });
    });
    return () => {
      cancelled = true;
      unsubscribeFix();
    };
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

    function openProposalFromRealtime(params: Extract<ProposalParams, { source?: 'realtime' }>): void {
      if (isProposalHandled(params.rideId) || flowRef.current.kind !== 'idle') return;
      markProposalHandled(params.rideId);
      openProposal(params);
    }

    // Démarrage à froid depuis un appui sur la notification, avant que la navigation ne soit
    // prête (`push/handlers.ts`) : la proposition en attente est ouverte ici, une fois montés.
    const pending = consumePendingProposalNavigation();
    if (pending) {
      openProposal({ source: 'notification', rideId: asRideId(pending.rideId), expiresAt: pending.expiresAt });
    }

    const unsubscribeConnectionState = onRealtimeConnectionStateChange(setConnectionState);

    const unsubscribeMessages = onRealtimeMessage((message) => {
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
          if (current.kind !== 'ride' || current.ride.rideId !== resumed.ride.rideId) {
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
  // donc remonte cet écran) ou une remise déclarée depuis « Ma caisse ».
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchCashSummary().then(
        (cash) => {
          if (!cancelled) setCollectedToday(cash.collectedToday);
        },
        () => undefined
      );
      fetchWallet().then(
        (next) => {
          if (!cancelled) setWallet({ balance: next.balance, blocked: next.blocked });
        },
        () => undefined
      );
      fetchActivity().then(
        (activity) => {
          const today = activity.day[activity.day.length - 1];
          if (!cancelled && today) setRidesToday(today.rides);
        },
        () => undefined // hors connexion : on garde le dernier chiffre connu
      );
      authClient.refreshUser(apiClient).then(
        (state) => {
          if (!cancelled && state.user?.driverPriority) setPriority(state.user.driverPriority);
        },
        () => undefined
      );
    };
    load();
    const unsubscribeFocus = navigation.addListener('focus', load);
    return () => {
      cancelled = true;
      unsubscribeFocus();
    };
  }, [navigation]);

  // Course directe (27 novembre) : créée par `DirectRideScreen`, elle s'ouvre ici « Sur place » --
  // le chauffeur est déjà avec son client, il n'a plus qu'à glisser « Commencer ».
  const directRide = route.params?.directRide;
  useEffect(() => {
    if (!directRide || flowRef.current.kind !== 'idle') return;
    setInCourse(true);
    changeFlow({
      kind: 'ride',
      ride: directRide.ride,
      resume: { stage: 'arrived', arrivedAtLocalMs: Date.now(), noShowGraceSeconds: directRide.noShowGraceSeconds },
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
    [changeFlow]
  );
  const handleDismissed = useCallback(() => changeFlow(IDLE), [changeFlow]);
  // Course terminée autrement que par « Terminer » (annulée) : le chauffeur est libre -- sans cela
  // `inCourse`, posé à l'acceptation, resterait vrai et la bascule hors ligne bloquée.
  const handleRideEnded = useCallback(() => {
    setInCourse(false);
    changeFlow(IDLE);
  }, [changeFlow]);
  const handleSettle = useCallback(
    (params: DriverParamList['Settlement']) => replaceWithSettlement(navigation, params),
    [navigation]
  );
  const handleMapState = useCallback((state: RideMapState) => setRideMap(state), []);
  const handleRecenter = useCallback(() => setRecenterSignal((n) => n + 1), []);
  const getSecurityPosition = useCallback(() => getCurrentPosition(), []);

  function goToRemittance() {
    navigation.navigate('Remittance');
  }

  const ride = flow.kind === 'ride' ? flow.ride : null;
  const markers: MapMarker[] = [];
  if (position) markers.push({ id: 'me', kind: 'driver', position });
  if (ride && rideMap) {
    markers.push(
      rideMap.stage === 'transit'
        ? { id: 'dropoff', kind: 'dropoff', position: ride.destination }
        : { id: 'pickup', kind: 'pickup', position: ride.origin }
    );
    // L6-21 : les arrêts prévus restants, une épingle chacun, dès qu'ils sont connus.
    for (const stop of rideMap.stops) {
      markers.push({ id: `stop-${stop.id}`, kind: 'stop', position: stop.position, label: stop.label ?? undefined });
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
        markers={markers}
        recenterSignal={recenterSignal}
        route={ride && rideMap?.route ? rideMap.route : undefined}
        style={styles.map}
      />

      {flow.kind === 'idle' ? (
        <>
          {/* Avatar en haut à droite : le profil (« Ma caisse », documents, déconnexion). Seulement au
              repos -- pendant une proposition ou une course, rien ne doit détourner du déroulé. */}
          <Pressable
            testID="home-open-profile"
            accessibilityRole="button"
            accessibilityLabel="Mon profil"
            onPress={() => navigation.navigate('Account')}
            style={({ pressed }) => [styles.profileButton, pressed ? styles.profileButtonPressed : null]}
          >
            <Avatar name={user?.displayName ?? ''} photoUrl={user?.photoUrl ?? null} size={44} testID="home-profile-avatar" />
          </Pressable>

          <View style={styles.statusChip} pointerEvents="none">
            <Text style={styles.connectionState} testID="connection-state">
              {connectionState === 'connected'
                ? 'Connexion au service établie'
                : connectionState === 'connecting'
                  ? 'Connexion en cours…'
                  : 'Hors connexion'}
            </Text>
          </View>

          {/* Panneau du bas, collé au bord de l'écran : la priorité (vers « Ma priorité ») et l'encaissé
              du jour (vers « Ma caisse ») sur une ligne, la bascule à glisser dessous -- au pouce, sur une moto, sans quitter la carte
              des yeux (D20). Pendant une proposition ou une course, le panneau du déroulé prend sa place. */}
          <View style={styles.bottomPanel} testID="home-bottom-panel">
            {/* Course directe (27 novembre) : un client arrête le chauffeur dans la rue, sans
                l'application. Bouton rond flottant sur la carte, en bas à gauche, ancré au-dessus
                du panneau -- il suit sa hauteur, quelle qu'elle soit. */}
            {/* Sécurité (28 novembre), en bas à droite, et « recentrer » juste au-dessus -- même
                ancrage que la course directe, en face. */}
            <View style={styles.rightFloat} testID="home-map-controls">
              <RecenterButton onPress={handleRecenter} />
              <SecurityCenter rideId={null} getPosition={getSecurityPosition} />
            </View>
            {/* « Solde » (28 novembre), au-dessus de la course directe : ouvre « Argent ». */}
            <Pressable
              testID="home-open-money"
              accessibilityRole="button"
              accessibilityLabel={wallet ? `Solde : ${formatMoney(wallet.balance)}` : 'Solde'}
              onPress={() => navigation.navigate('Money')}
              hitSlop={6}
              style={({ pressed }) => [styles.moneyButton, pressed ? styles.directRidePressed : null]}
            >
              <Image source={WALLET_ICON} style={styles.moneyIcon} testID="home-wallet-icon" accessibilityIgnoresInvertColors />
              <Text style={styles.moneyLabel}>Solde</Text>
              <Text style={[styles.moneyAmount, wallet?.blocked ? styles.moneyBlocked : null]} testID="home-wallet-balance">
                {wallet ? formatMoney(wallet.balance) : '—'}
              </Text>
            </Pressable>
            <Pressable
              testID="home-direct-ride"
              accessibilityRole="button"
              accessibilityLabel="Course directe : prendre un client sans l'application"
              onPress={() => navigation.navigate('DirectRide')}
              hitSlop={8}
              style={({ pressed }) => [styles.directRide, pressed ? styles.directRidePressed : null]}
            >
              <Image source={DIRECT_RIDE_ICON} style={styles.directRideIcon} accessibilityIgnoresInvertColors />
            </Pressable>
            <View style={styles.panelRow} testID="home-panel-row">
              <Pressable
                testID="home-go-to-priority"
                accessibilityRole="button"
                accessibilityLabel={priority ? `Priorité : ${priority.total} sur ${priority.max} points` : 'Priorité'}
                onPress={() => navigation.navigate('Priority')}
                android_ripple={{ color: colors.border }}
                style={styles.panelTile}
              >
                <View style={styles.tileLine}>
                  <Text style={styles.todayLabel}>Priorité</Text>
                  <Text style={styles.chevron}>›</Text>
                </View>
                <View style={styles.tileLine} testID="home-priority-value">
                  <Text style={styles.todayAmount}>{priority ? String(priority.total) : '—'}</Text>
                  {priority ? <Text style={styles.priorityMax}>{`/ ${priority.max}`}</Text> : null}
                </View>
              </Pressable>
              <Pressable
                testID="home-go-to-cash"
                accessibilityRole="button"
                onPress={() => navigation.navigate('Cash')}
                android_ripple={{ color: colors.border }}
                style={[styles.panelTile, styles.todayTotal]}
              >
                <View testID="home-today-total" style={styles.todayTotal}>
                  <View style={styles.tileLine}>
                    <Text style={styles.todayLabel} testID="home-today-rides">
                      {ridesToday === null ? '—' : ridesLabel(ridesToday)}
                    </Text>
                    <Text style={styles.chevron}>›</Text>
                  </View>
                  <Text style={styles.todayAmount} testID="home-today-amount">
                    {collectedToday === null ? '—' : formatMoney(collectedToday)}
                  </Text>
                </View>
              </Pressable>
            </View>
            <AvailabilityToggle inCourse={inCourse} onNavigateToRemittance={goToRemittance} />
          </View>
        </>
      ) : null}

      {flow.kind === 'proposal' ? (
        <ProposalPanel
          // Une autre proposition (autre course) repart d'un panneau neuf.
          key={flow.params.rideId}
          params={flow.params}
          onDismiss={handleDismissed}
          onAccepted={handleAccepted}
        />
      ) : null}

      {flow.kind === 'ride' ? (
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
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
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
  profileButtonPressed: {
    opacity: 0.85,
  },
  statusChip: {
    ...cardsOf(c).floating,
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    paddingVertical: 6,
    paddingHorizontal: 14,
  },
  connectionState: {
    color: c.inkSoft,
    fontWeight: '600',
  },
  // Feuille du bas : pleine largeur, coins du haut arrondis seulement -- elle sort du bord de
  // l'écran, comme dans les grandes apps de VTC.
  bottomPanel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: c.surface,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
    gap: 14,
    ...shadow,
    shadowOffset: { width: 0, height: -3 },
  },
  panelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  panelTile: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: radius.card,
    paddingHorizontal: 10,
    paddingVertical: 6,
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
  rightFloat: {
    position: 'absolute',
    right: 16,
    // Même ancrage que la course directe : 16 dp au-dessus du bord du panneau.
    top: -(RECENTER_BUTTON_SIZE + MAP_CONTROLS_GAP + SECURITY_BUTTON_SIZE + 16),
    gap: MAP_CONTROLS_GAP,
    alignItems: 'center',
  },
  directRide: {
    position: 'absolute',
    left: 16,
    top: -(DIRECT_RIDE_BUTTON_SIZE + 16),
    width: DIRECT_RIDE_BUTTON_SIZE,
    height: DIRECT_RIDE_BUTTON_SIZE,
    borderRadius: DIRECT_RIDE_BUTTON_SIZE / 2,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: c.brandBorder,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  moneyButton: {
    position: 'absolute',
    left: 16,
    top: -(DIRECT_RIDE_BUTTON_SIZE + 16 + MAP_CONTROLS_GAP + MONEY_BUTTON_HEIGHT),
    height: MONEY_BUTTON_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: MONEY_BUTTON_HEIGHT / 2,
    backgroundColor: c.surface,
    ...shadow,
  },
  moneyIcon: {
    width: 22,
    height: 22,
    tintColor: c.brand,
  },
  moneyLabel: {
    color: c.muted,
    fontSize: 14,
    fontWeight: '600',
  },
  moneyAmount: {
    color: c.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  moneyBlocked: {
    color: c.dangerText,
  },
  directRidePressed: {
    backgroundColor: c.brandSoft,
  },
  // Le dessin est large : à 32 px, ses coins restent à ~8 px du bord du cercle.
  directRideIcon: {
    width: 32,
    height: 32,
    tintColor: c.brand,
  },
  todayAmount: {
    color: c.ink,
    fontSize: 20,
    fontWeight: '700',
  },
}));
