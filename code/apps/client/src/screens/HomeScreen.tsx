import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MapView, MAP_MARKER_COLORS, type LatLng, type MapMarker, type MapReveal } from '@babana/maps';
import { labelFor } from '../placeLabel';
import { makeStyles, useTheme, SlidingSheet } from '@babana/ui';
import type { http, realtime } from '@babana/contracts';
import { StreamLivenessWatchdog } from '@babana/api-client';
import { RecentDestinations } from '../components/RecentDestinations';
import { FavoritePlaces } from '../components/FavoritePlaces';
import { DOUALA_DEFAULT_CENTER, fetchPlaces, placeToPoint } from '../places';
import { ReferralPrompt } from '../components/ReferralPrompt';
import { getCurrentPosition, onLocationEnabled, type LocationFailureReason } from '../location';
import { loadLastPosition, rememberPosition } from '../lastPosition';
import { LOCATION_ERROR_MESSAGES } from '../locationMessages';
import { ensureRealtimeConnected, onRealtimeConnectionStateChange, onRealtimeMessage, realtimeClient } from '../realtime';
import { PassengerSelector } from '../components/PassengerSheet';
import type { ClientParamList, Passenger, RidePoint, TripRequest } from '../navigation/types';
import { useKeepScreenAwake } from '../keepAwake';
import { plural, t, useLocale } from '@babana/i18n';

/**
 * Écran d'accueil (L6-06, refait le 10 décembre) : la carte, les motos
 * proches, et une seule question -- « Où allez-vous ? ». Le départ est la position du téléphone ;
 * il ne se désigne plus ici mais sur « Votre trajet » (TripScreen), avec l'arrivée.
 *
 * Décision du 10 décembre (maître d'ouvrage, retours des testeurs) : la priorité de la carte sous
 * réticule (spécification L6-06, « le premier moyen est prioritaire ») est levée. La désignation
 * sur la carte reste possible, derrière le bouton « Carte » de chaque champ.
 *
 * Les chauffeurs sont des points anonymes sur la carte, avec leur nombre : le client ne choisit
 * pas son chauffeur -- la course part au plus proche disponible, choisi par le serveur (D10 retiré).
 */

type Props = NativeStackScreenProps<ClientParamList, 'Home'>;

function isNearbyDriversMessage(message: realtime.ServerToClientMessage): message is realtime.NearbyDriversMessage {
  return message.type === 'nearby.drivers';
}

function isNearbySubscribeAckMessage(
  message: realtime.ServerToClientMessage
): message is realtime.NearbySubscribeAckMessage {
  return message.type === 'nearby.subscribe.ack';
}

export function HomeScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  // Décision du 14 novembre : l'écran ne s'éteint pas tant qu'une carte est ouverte.
  useKeepScreenAwake(navigation);
  const [region, setRegion] = useState<LatLng>(DOUALA_DEFAULT_CENTER);
  // Le départ : la position du téléphone, avec son libellé. Absent tant qu'elle n'est pas connue.
  const [personalDeparture, setDeparture] = useState<RidePoint | null>(null);
  const [passenger, setPassenger] = useState<Passenger>();
  const [pickup, setPickup] = useState<RidePoint>();
  const departure = passenger ? pickup ?? null : personalDeparture;
  // La dernière position gardée sur le téléphone (11 décembre) : la carte rouvre dessus, épingle
  // grise, tant que le GPS n'a rien rendu de frais. Jamais un départ, jamais envoyée.
  const [lastKnown, setLastKnown] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(true);
  const [locationError, setLocationError] = useState<LocationFailureReason | null>(null);
  // Chaque nouvelle valeur ramène la carte sur `region` (bouton « ma position »).
  const [recenterSignal, setRecenterSignal] = useState<number | undefined>(undefined);
  // Chaque retour sur l'accueil relit les adresses enregistrées (une adresse ajoutée depuis le profil).
  const [focusCount, setFocusCount] = useState(0);
  useEffect(() => navigation.addListener('focus', () => setFocusCount((count) => count + 1)), [navigation]);
  // La hauteur de carte couverte par la feuille (27 décembre) : la carte garde le départ au-dessus.
  const [sheetCover, setSheetCover] = useState(0);
  const [nearbyDrivers, setNearbyDrivers] = useState<readonly http.NearbyDriver[]>([]);
  // Accusé de réception d'un abonnement refusé pour limitation de débit (doute L6-06 §3) --
  // distinct de "aucun chauffeur à proximité" (nearbyDrivers vide), qui reste un état légitime.
  const [subscribeRefusal, setSubscribeRefusal] = useState<{ retryAfterMs: number } | null>(null);
  // Un abonnement en vol par point de départ (critère 3, mis à jour en direct) -- un identifiant
  // croissant écarte la réponse d'un abonnement déjà remplacé.
  const subscriptionRequest = useRef(0);
  // Motos proches révélées (7 décembre) : la carte ouvre au zoom 17 (~±250 m) alors que le serveur
  // cherche les motos bien plus loin. Une fois par départ, la première liste non vide fait élargir
  // la carte juste assez pour les montrer, sans déplacer le départ (`reveal`, @babana/maps) -- et
  // seulement si la carte est encore sur lui.
  const [reveal, setReveal] = useState<MapReveal | undefined>(undefined);
  const regionNow = useRef(region);
  regionNow.current = region;
  const departureNow = useRef(departure);
  departureNow.current = departure;
  // Une recherche de position en cours : la localisation allumée n'en lance pas une seconde.
  const locateInFlight = useRef(false);
  // Le GPS a rendu une position fraîche (posée avant même son repère) : la position gardée, lue
  // plus tard, ne la remplace jamais.
  const hasFreshFix = useRef(false);

  // --- Position du client : à l'ouverture, puis sur « Activer » et « ma position ». La fenêtre des
  // services Google allume la localisation en un geste (10 décembre, `location.ts`) ; un échec ne
  // bloque rien -- la carte reste sur Douala, le départ se saisit sur « Votre trajet ».
  async function locate(userInitiated: boolean, isCancelled: () => boolean = () => false, justEnabled = false) {
    locateInFlight.current = true;
    try {
      await locateOnce(userInitiated, isCancelled, justEnabled);
    } finally {
      locateInFlight.current = false;
    }
  }

  async function locateOnce(userInitiated: boolean, isCancelled: () => boolean, justEnabled: boolean) {
    setLocating(true);
    const result = await getCurrentPosition(justEnabled ? { userInitiated, justEnabled } : { userInitiated });
    if (isCancelled()) return;
    setLocating(false);
    if (result.status === 'error') {
      setLocationError(result.reason);
      await fallBackToHome(isCancelled);
      return;
    }
    setLocationError(null);
    hasFreshFix.current = true;
    setRegion(result.position);
    setRecenterSignal(Date.now());
    rememberPosition(result.position);
    const label = await labelFor(result.position);
    if (isCancelled()) return;
    setDeparture({ position: result.position, label });
  }

  // GPS indisponible (THIRD-PARTY, 27 décembre) : le départ par défaut est l'adresse Maison, si elle
  // existe -- jamais à la place d'un départ déjà connu, et une position fraîche arrivée plus tard la
  // remplace (`locateOnce`). La carte d'erreur reste : Maison est un départ, pas une position.
  async function fallBackToHome(isCancelled: () => boolean) {
    if (departureNow.current) return;
    let home;
    try {
      home = (await fetchPlaces()).find((place) => place.kind === 'home');
    } catch {
      return;
    }
    if (!home || isCancelled() || hasFreshFix.current || departureNow.current) return;
    const point = placeToPoint(home);
    setDeparture(point);
    setRegion(point.position);
    setRecenterSignal(Date.now());
  }

  useEffect(() => {
    let cancelled = false;
    // Avant la position fraîche : la carte sur la dernière connue. Le centre des motos proches,
    // lui, a déjà été envoyé à l'ouverture (défaut de Douala) et n'est jamais refait sur elle.
    loadLastPosition().then((saved) => {
      if (cancelled || !saved || hasFreshFix.current) return;
      setLastKnown(saved);
      setRegion(saved);
      setRecenterSignal(Date.now());
    });
    locate(false, () => cancelled);
    // La localisation allumée hors de l'app (réglages rapides, 11 décembre) : la position est
    // cherchée aussitôt, si elle manque encore -- sans geste du client, donc jamais les réglages.
    const offLocationEnabled = onLocationEnabled(() => {
      if (departureNow.current || locateInFlight.current) return;
      locate(false, () => cancelled, true);
    });
    return () => {
      cancelled = true;
      offLocationEnabled();
    };
    // Une fois, à l'ouverture : `locate` lit l'état courant par les refs (`departureNow`,
    // `locateInFlight`), jamais une valeur capturée au montage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Chauffeurs proches, mis à jour en direct (critère 3) -- recentré sur le départ dès qu'il
  // change (position GPS, à l'ouverture ou sur « ma position »). Délibérément indexé sur la
  // position du départ seule (voir le tableau de dépendances plus bas) : `region` peut changer sans
  // que le départ change, ce qui ne doit jamais redéclencher un abonnement.
  useEffect(() => {
    const center = departure?.position ?? region;
    ensureRealtimeConnected();
    const thisRequest = ++subscriptionRequest.current;
    // `excludeDriverIds` toujours vide ici (L3-08, 24 août) : cet écran ne porte aucune course,
    // donc aucun refusant -- une liste vide est aussi le signal qui garde cette découverte libre
    // strictement bornée par NEARBY_MAX_RADIUS_METERS côté service, jamais élargie (C2b).
    const subscribe = () =>
      realtimeClient.send('nearby.subscribe', { position: center, excludeDriverIds: [] });
    subscribe();

    // Surveillance de silence (L3-20) : par abonnement, pas par connexion (D47) -- un battement
    // de cœur sur la connexion arriverait normalement pendant qu'un flux applicatif est mort,
    // exactement la cause racine du 30 août. La cadence attendue n'est plus une copie locale
    // (D50) : le watchdog n'est créé qu'à la réception de `nearby.subscribe.ack`, qui porte
    // `broadcastIntervalMs` -- l'app apprend du serveur à quel rythme les messages arrivent.
    // Silencieuse depuis le 24 octobre (demande produit) : plus de bandeau « liste non mise à
    // jour », seulement le réabonnement, et la dernière liste connue reste affichée.
    let watchdog: StreamLivenessWatchdog | null = null;
    const stopWatchdog = () => {
      watchdog?.stop();
      watchdog = null;
    };
    // Un abonnement refusé (limitation de débit) est réessayé seul, au délai annoncé par le
    // serveur : il n'y a plus de bouton « Réessayer » pour le faire.
    let refusalRetry: ReturnType<typeof setTimeout> | null = null;
    const cancelRefusalRetry = () => {
      if (refusalRetry) clearTimeout(refusalRetry);
      refusalRetry = null;
    };

    let revealed = false;
    const unsubscribeMessages = onRealtimeMessage((message) => {
      if (subscriptionRequest.current !== thisRequest) return;
      if (isNearbyDriversMessage(message)) {
        watchdog?.recordActivity();
        setNearbyDrivers(message.payload.drivers);
        setSubscribeRefusal(null);
        if (!revealed && message.payload.drivers.length > 0) {
          revealed = true;
          const start = departureNow.current?.position;
          const onStart =
            start !== undefined && start.latitude === regionNow.current.latitude && start.longitude === regionNow.current.longitude;
          if (onStart) setReveal({ key: `depart-${thisRequest}`, points: message.payload.drivers.map((driver) => driver.position) });
        }
      } else if (isNearbySubscribeAckMessage(message)) {
        if (!message.payload.accepted) {
          setSubscribeRefusal({ retryAfterMs: message.payload.retryAfterMs });
          cancelRefusalRetry();
          refusalRetry = setTimeout(subscribe, message.payload.retryAfterMs);
          return;
        }
        setSubscribeRefusal(null);
        // (Re)démarre la surveillance à la cadence que le serveur vient d'annoncer -- un
        // réabonnement (reconnexion, silence, refus) produit un nouvel accusé, donc une
        // cadence à jour, jamais une valeur supposée figée.
        stopWatchdog();
        watchdog = new StreamLivenessWatchdog({
          expectedIntervalMs: message.payload.broadcastIntervalMs,
          onStale: () => {},
          onRecovered: () => {},
          // Réabonne sur la connexion existante -- la cause racine du 30 août était un abonnement
          // mort sur une connexion par ailleurs vivante, pas une connexion tombée.
          resubscribe: subscribe,
        });
        watchdog.start();
      }
    });
    // Une reconnexion (coupure réseau, le cas courant) rouvre le socket sans mémoire de cet
    // abonnement -- le réémettre à chaque connexion établie, pas seulement à la première, sans
    // quoi la liste des chauffeurs proches se fige silencieusement après la moindre coupure.
    const unsubscribeConnectionState = onRealtimeConnectionStateChange((state) => {
      if (state === 'connected') subscribe();
    });

    return () => {
      stopWatchdog();
      cancelRefusalRetry();
      unsubscribeMessages();
      unsubscribeConnectionState();
      realtimeClient.send('nearby.unsubscribe', {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [departure?.position.latitude, departure?.position.longitude]);

  function openTrip(request: TripRequest) {
    navigation.navigate('Trip', passenger ? { ...request, passenger } : request);
  }

  // « Où allez-vous ? » : l'arrivée s'ouvre, le départ (la position) déjà rempli s'il est connu.
  function openWhereTo() {
    openTrip({ ...(departure ? { origin: departure } : {}), focus: departure ? 'arrival' : 'departure' });
  }

  // Une destination récente : directement l'estimation quand le départ est connu -- un seul geste
  // pour refaire un trajet habituel ; sinon « Votre trajet », sur le départ qui manque.
  function pickRecent(point: RidePoint) {
    if (departure) {
      navigation.navigate('Quote', { origin: departure, destination: point, ...(passenger ? { passenger } : {}) });
    } else {
      openTrip({ destination: point, focus: 'departure' });
    }
  }

  // Le départ a son épingle ; les motos proches sont anonymes -- un point par chauffeur disponible.
  const markers: MapMarker[] = [
    ...(departure
      ? [{ id: 'pickup', kind: 'pickup' as const, position: departure.position, label: t('Départ') }]
      : lastKnown
        ? [{ id: 'pickup', kind: 'pickup' as const, position: lastKnown, label: t('Dernière position connue'), inactive: true }]
        : []),
    ...nearbyDrivers.map((driver, index) => ({
      id: `nearby-${index}`,
      kind: 'driver' as const,
      position: driver.position,
    })),
  ];

  return (
    <View style={styles.container}>
      <View style={styles.mapWrap}>
        <MapView
          appearance={colors.scheme}
          center={region}
          markers={markers}
          reveal={reveal}
          bottomInset={sheetCover}
          recenterSignal={recenterSignal}
          style={styles.map}
        />

        {/* Position inconnue (10 décembre) : rien n'est bloqué, deux
            issues -- saisir son adresse, ou allumer la localisation d'un geste. */}
        {locationError && !locating ? (
          <View style={styles.locationCard} testID="location-error">
            <Text style={styles.locationTitle}>{t('Nous ne savons pas où vous êtes')}</Text>
            <Text style={styles.locationText}>{t(LOCATION_ERROR_MESSAGES[locationError])}</Text>
            <View style={styles.locationActions}>
              <Pressable
                testID="type-address"
                accessibilityRole="button"
                onPress={() => openTrip({ focus: 'departure' })}
                style={[styles.locationButton, styles.locationButtonSecondary]}
              >
                <Text style={styles.locationButtonSecondaryText}>{t('Saisir une adresse')}</Text>
              </Pressable>
              <Pressable
                testID="enable-location"
                accessibilityRole="button"
                onPress={() => locate(true)}
                style={[styles.locationButton, styles.locationButtonPrimary]}
              >
                <Text style={styles.locationButtonPrimaryText}>{t('Activer')}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <Pressable
          testID="locate-me"
          accessibilityRole="button"
          accessibilityLabel={t('Ma position')}
          onPress={() => locate(true)}
          style={[styles.locateButton, { bottom: sheetCover + 16 }]}
        >
          {locating ? <ActivityIndicator size="small" /> : <Text style={styles.locateGlyph}>⌖</Text>}
        </Pressable>
      </View>

      {/* La feuille se baisse pour agrandir la carte (27 décembre) : « Où allez-vous ? » reste. */}
      <SlidingSheet
        testID="home-sheet"
        style={styles.sheet}
        onCover={setSheetCover}
        peek={
          <>
            {/* Parrainage (28 novembre) : tant qu'un nouveau client peut indiquer son chauffeur. */}
            <ReferralPrompt onOpen={() => navigation.navigate('Referral')} />

            <View style={styles.bookingRow}>
              <Pressable testID="where-to" accessibilityRole="button" onPress={openWhereTo} style={styles.whereTo}>
                <View style={[styles.whereToDot, { backgroundColor: MAP_MARKER_COLORS.dropoff }]} />
                <Text style={styles.whereToText}>{t('Où allez-vous ?')}</Text>
                <Text style={styles.whereToChevron}>›</Text>
              </Pressable>
              <PassengerSelector value={passenger} origin={pickup} onChange={(person, point) => {
                setPassenger(person);
                setPickup(person ? point ?? pickup : undefined);
                if (point) {
                  setRegion(point.position);
                  setRecenterSignal(Date.now());
                }
              }} />
            </View>
          </>
        }
      >

        {/* Le départ, rappelé : c'est là que la moto viendra. Se touche pour le changer. */}
        <Pressable
          testID="departure-summary"
          accessibilityRole="button"
          onPress={() => openTrip({ ...(departure ? { origin: departure } : {}), focus: 'departure' })}
          style={styles.departureRow}
        >
          <View style={[styles.departureDot, { backgroundColor: MAP_MARKER_COLORS.pickup }]} />
          <Text style={styles.departureText} numberOfLines={1}>
            {locating && !departure ? t('Localisation…') : departure ? t('Départ : {place}', { place: departure.label }) : t('Départ à préciser')}
          </Text>
        </Pressable>

        {/* Adresses enregistrées (20 décembre) puis trajets habituels : un geste au lieu d'une recherche. */}
        <FavoritePlaces
          reloadSignal={focusCount}
          onSelect={pickRecent}
          onAdd={(kind) => navigation.navigate('EditPlace', { kind, center: departure?.position ?? region })}
        />
        <RecentDestinations onSelect={pickRecent} />

        <View style={styles.driversSection}>
          {/* 24 octobre : aucun message quand personne n'est à proximité, aucun bouton
              « Réessayer » -- les points sur la carte suffisent, et le réabonnement est automatique. */}
          {subscribeRefusal ? (
            <Text style={styles.noDriversText} testID="subscribe-refused">
              {t('Votre demande n’a pas été prise en compte, nouvelle tentative dans {seconds} s.', { seconds: Math.ceil(subscribeRefusal.retryAfterMs / 1000) })}
            </Text>
          ) : nearbyDrivers.length === 0 ? null : (
            // Maquette produit (25 octobre) : le libellé à gauche, la pastille « N en ligne » à droite.
            <View style={styles.driversRow} testID="nearby-count">
              <Text style={styles.driversLabel}>{plural(nearbyDrivers.length, 'Moto disponible', 'Motos disponibles')}</Text>
              <View style={styles.onlineBadge}>
                <View style={styles.onlineDot} testID="nearby-online-dot" />
                <Text style={styles.onlineText}>{t('{count} en ligne', { count: nearbyDrivers.length })}</Text>
              </View>
            </View>
          )}
        </View>
      </SlidingSheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    flex: 1,
    backgroundColor: c.canvas,
  },
  mapWrap: {
    flex: 1,
    minHeight: 220,
  },
  map: {
    flex: 1,
  },
  locationCard: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    gap: 6,
    padding: 14,
    borderRadius: 16,
    backgroundColor: c.surface,
    shadowColor: c.shadow,
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  locationTitle: { color: c.ink, fontSize: 16, fontWeight: '700' },
  locationText: { color: c.inkSoft, fontSize: 13 },
  locationActions: { flexDirection: 'row', gap: 8, marginTop: 6 },
  locationButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  locationButtonSecondary: { backgroundColor: c.surfaceMuted, borderWidth: 1, borderColor: c.border },
  locationButtonSecondaryText: { color: c.ink, fontWeight: '600' },
  locationButtonPrimary: { backgroundColor: c.brand },
  locationButtonPrimaryText: { color: '#FFFFFF', fontWeight: '700' },
  locateButton: {
    position: 'absolute',
    right: 12,
    bottom: 32,
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.surface,
    shadowColor: c.shadow,
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  locateGlyph: { fontSize: 24, color: c.brandText },
  // Feuille du bas, qui chevauche légèrement la carte : coins du haut arrondis, une ombre.
  sheet: {
    marginTop: -20,
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 16,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: c.surface,
    shadowColor: c.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -3 },
    elevation: 8,
  },
  bookingRow: { flexDirection: 'row', gap: 8 },
  whereTo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 56,
    paddingHorizontal: 9,
    borderRadius: 16,
    backgroundColor: c.surfaceMuted,
    borderWidth: 1,
    borderColor: c.border,
  },
  whereToDot: { width: 12, height: 12, borderRadius: 6 },
  whereToText: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  whereToChevron: { color: c.muted, fontSize: 24 },
  departureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 4,
  },
  departureDot: { width: 10, height: 10, borderRadius: 5 },
  departureText: { flex: 1, color: c.inkSoft, fontSize: 14 },
  driversSection: {
    justifyContent: 'center',
  },
  driversRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: c.brandSoft,
  },
  driversLabel: {
    fontSize: 17,
    fontWeight: '700',
    color: c.ink,
  },
  onlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  // Même vert que les repères chauffeur de la carte (MAP_MARKER_COLORS.driver).
  onlineDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: MAP_MARKER_COLORS.driver,
  },
  onlineText: {
    fontSize: 17,
    fontWeight: '700',
    color: MAP_MARKER_COLORS.driver,
  },
  noDriversText: {
    textAlign: 'center',
    color: c.inkSoft,
  },
}));
