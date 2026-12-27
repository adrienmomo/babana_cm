import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Appear, Button, makeStyles, useTheme } from '@babana/ui';
import { MAP_MARKER_COLORS, MapView, fetchRoute, type MapMarker, type MapRoute } from '@babana/maps';
import { asRideId } from '@babana/navigation';
import { ApiError, translateApiError, userMessage, type ConnectionState } from '@babana/api-client';
import { http } from '@babana/contracts';
import { PassengerSheet } from '../components/PassengerSheet';
import { apiClient } from '../auth';
import { FARE_LINES } from '../components/fareBreakdown';
import { formatDistance, formatEta, formatMoney } from '../format';
import { useKeepScreenAwake } from '../keepAwake';
import { onRealtimeConnectionStateChange, realtimeClient } from '../realtime';
import { replaceWithRideFlow } from '../navigation/transitions';
import type { ClientParamList, Passenger, RidePoint, TripField } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';
import { SPRING } from '../motion';
import { sheetDragIntent } from '../sheetDrag';

/**
 * Écran d'estimation et de commande (L6-07). Montant, « Commander » -- un seul geste --, puis le
 * détail décomposé, la distance et la durée corrigée.
 *
 * Depuis le 10 décembre, c'est aussi l'écran du trajet : la carte en haut,
 * avec l'itinéraire, et les points touchables pour les changer sur place (« Votre trajet » rend la
 * main ici avec les nouveaux points, l'estimation se refait). Les arrêts (L6-21) s'ajoutent,
 * se réordonnent et se retirent ici. Le client ne choisit pas son
 * chauffeur : la course part au plus proche disponible, choisi par le serveur (D10 retiré). La
 * recherche elle-même démarre sur l'écran d'attente, qui sait aussi la relancer (« Réessayer »).
 *
 * **Aucun calcul de tarif ici** (critère 5) : `quote` est affiché tel que reçu, jamais recomposé.
 *
 * Depuis le 27 décembre (THIRD-PARTY) : « Commander » vit dans une barre fixe en bas,
 * hors de la zone qui défile -- il ne bouge plus quand l'estimation arrive, qu'un arrêt s'ajoute ou
 * qu'un passager est choisi. Le passager se choisit dans un panneau qui monte sur cet écran, sans
 * le quitter ni redemander le départ.
 */

type Props = NativeStackScreenProps<ClientParamList, 'Quote'>;

/**
 * Une seule gamme pour l'instant (10 décembre, maître d'ouvrage) : le choix Standard / Confort est
 * retiré de l'écran. Le serveur cote toujours par gamme ; le sélecteur revient en redonnant ici la
 * liste des gammes (version du 10 décembre au matin, commit 4c902de).
 */
const VEHICLE_CLASS: http.VehicleClass = 'standard';

/**
 * Validité restante, comptée depuis la RÉCEPTION de l'estimation avec la durée envoyée par le
 * serveur (`validForSeconds`) -- jamais `expiresAt` comparé à l'horloge du téléphone, souvent
 * fausse sur un terminal d'entrée de gamme (« Valable 1476 min », constaté le 26 octobre). Seul
 * l'écart entre deux lectures de l'horloge compte ici, pas sa valeur absolue.
 */
/** Part de la hauteur de la fenêtre que prend la carte, feuille baissée. Calculée sur la fenêtre,
 * jamais mesurée après coup : redimensionnée, la carte web (Leaflet) ne redessinait plus ses tuiles. */
const MAP_SHARE = 0.32;
const MAP_MIN_HEIGHT = 180;
/** Bande de carte laissée visible quand la feuille est montée : on sait qu'elle est dessous. */
const MAP_STRIP_HEIGHT = 72;
/** La feuille chevauche la carte de ses coins arrondis. */
const SHEET_OVERLAP = 20;

function remainingSeconds(quote: http.QuoteResponse, receivedAt: number): number {
  return Math.max(0, Math.round(quote.validForSeconds - (Date.now() - receivedAt) / 1000));
}

export function QuoteScreen({ route, navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  // Décision du 14 novembre : l'écran ne s'éteint pas tant qu'une carte est ouverte.
  useKeepScreenAwake(navigation);
  const { origin, destination, passenger } = route.params;
  const routeStops = route.params.stops;
  const stops = routeStops ?? [];
  const [quote, setQuote] = useState<http.QuoteResponse | null>(null);
  const receivedAt = useRef(0);
  const [loading, setLoading] = useState(true);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [passengerOpen, setPassengerOpen] = useState(false);

  // La feuille glisse sur la carte (27 décembre) : montée, elle couvre la carte sauf une bande ;
  // baissée, la carte prend le haut de l'écran. Le doigt la suit sur la poignée ; un appui sur la
  // poignée bascule aussi (lecteur d'écran compris). Seule la translation bouge pendant le geste --
  // la carte, elle, ne change jamais de taille.
  const window = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const mapHeight = Math.max(MAP_MIN_HEIGHT, Math.round(window.height * MAP_SHARE));
  const travel = Math.max(0, mapHeight - SHEET_OVERLAP - MAP_STRIP_HEIGHT);
  const sheetOffset = useSharedValue(travel);
  const dragStart = useRef(0);
  const sheetNow = useRef({ expanded, travel });
  sheetNow.current = { expanded, travel };
  useEffect(() => {
    sheetOffset.value = withSpring(expanded ? 0 : travel, SPRING);
  }, [expanded, travel, sheetOffset]);
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: sheetOffset.value }] }));
  const sheetDrag = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 4,
        onPanResponderGrant: () => {
          cancelAnimation(sheetOffset);
          dragStart.current = sheetOffset.value;
        },
        onPanResponderMove: (_e, g) => {
          sheetOffset.value = Math.min(Math.max(0, dragStart.current + g.dy), sheetNow.current.travel);
        },
        onPanResponderRelease: (_e, g) => {
          const intent = sheetDragIntent(g.dx, g.dy, g.vy);
          const { expanded: open, travel: max } = sheetNow.current;
          const next = intent === 'tap' ? !open : intent === 'up' ? true : intent === 'down' ? false : open;
          if (next === open) sheetOffset.value = withSpring(open ? 0 : max, SPRING);
          else setExpanded(next);
        },
        onPanResponderTerminate: () => {
          const { expanded: open, travel: max } = sheetNow.current;
          sheetOffset.value = withSpring(open ? 0 : max, SPRING);
        },
      }),
    [sheetOffset]
  );
  // Suivi uniquement pour affiner le message d'échec de la commande (L6-16, "actions interdites
  // hors connexion" : une commande n'est jamais mise en file, elle échoue vite -- mais un client
  // hors connexion mérite de le savoir plutôt qu'un « réessayez » générique).
  const [connectionState, setConnectionState] = useState<ConnectionState>(() => realtimeClient.getState());
  // Écarte la réponse d'une requête d'estimation déjà remplacée (nouveaux points, ou
  // réactualisation après expiration) -- même principe que HomeScreen pour nearby.subscribe.
  const requestId = useRef(0);

  const fetchQuote = useCallback(
    async () => {
      const thisRequest = ++requestId.current;
      setLoading(true);
      setQuoteError(null);
      setExpired(false);
      try {
        const response = (await apiClient.request('quote', {
          body: {
            origin: origin.position,
            destination: destination.position,
            vehicleClass: VEHICLE_CLASS,
            // L6-21 : l'itinéraire coté passe par les arrêts, dans l'ordre choisi à l'accueil.
            ...(routeStops?.length ? { stops: routeStops.map((stop) => stop.position) } : {}),
          },
        })) as http.QuoteResponse;
        if (requestId.current !== thisRequest) return;
        receivedAt.current = Date.now();
        setQuote(response);
      } catch (cause) {
        if (requestId.current !== thisRequest) return;
        setQuote(null);
        setQuoteError(cause instanceof ApiError ? translateApiError(cause) : t("L'estimation a échoué. Réessayez."));
      } finally {
        if (requestId.current === thisRequest) setLoading(false);
      }
    },
    [origin.position, destination.position, routeStops]
  );

  // Relancée quand « Votre trajet » rend la main avec d'autres points.
  useEffect(() => {
    fetchQuote();
  }, [fetchQuote]);

  // L'itinéraire dessiné sur la carte (É8 : modèle voiture, le tracé est juste, la durée
  // indicative -- la durée affichée reste celle de l'estimation). Sans service de routage ou sans
  // chemin, la carte montre les points sans tracé, jamais un tracé inventé.
  const allPoints = [origin, ...stops, destination];
  const pointsKey = allPoints.map((point) => `${point.position.latitude},${point.position.longitude}`).join(';');
  const [mapRoute, setMapRoute] = useState<MapRoute | null>(null);
  useEffect(() => {
    let cancelled = false;
    setMapRoute(null);
    fetchRoute(
      origin.position,
      destination.position,
      stops.map((stop) => stop.position)
    ).then((result) => {
      if (!cancelled && result) setMapRoute({ points: result.points, key: pointsKey });
    });
    return () => {
      cancelled = true;
    };
    // Indexé sur les coordonnées (`pointsKey`), pas sur l'identité des objets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey]);

  // Toucher un point le rouvre sur « Votre trajet », avec les autres points déjà connus.
  function editPoint(focus: TripField) {
    navigation.navigate('Trip', { ...(passenger ? { passenger } : {}), origin, destination, ...(stops.length ? { stops } : {}), focus });
  }

  function updateStops(next: RidePoint[]) {
    navigation.setParams({ stops: next });
  }

  function moveStop(index: number, delta: -1 | 1) {
    const target = index + delta;
    const moved = stops[index];
    const other = stops[target];
    if (!moved || !other) return;
    const next = [...stops];
    next[index] = other;
    next[target] = moved;
    updateStops(next);
  }

  const markers: MapMarker[] = [
    { id: 'pickup', kind: 'pickup', position: origin.position, label: t('Départ') },
    ...stops.map((stop, index): MapMarker => ({ id: `stop-${index}`, kind: 'stop', position: stop.position, label: t('Arrêt {number}', { number: index + 1 }) })),
    { id: 'dropoff', kind: 'dropoff', position: destination.position, label: t('Arrivée') },
  ];

  useEffect(() => onRealtimeConnectionStateChange(setConnectionState), []);

  // Compte à rebours de validité (spécification) -- un tick par seconde suffit pour une fenêtre
  // de l'ordre de quelques minutes.
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (!quote) return;
    if (remainingSeconds(quote, receivedAt.current) <= 0) {
      setExpired(true);
      return;
    }
    const timer = setInterval(() => {
      if (remainingSeconds(quote, receivedAt.current) <= 0) {
        setExpired(true);
      } else {
        forceTick((n) => n + 1);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [quote]);

  async function handleOrder() {
    if (!quote || loading || expired || ordering) return;
    setOrdering(true);
    setOrderError(null);
    try {
      // Les libellés affichés ici (« vers Carrefour Tiff ») suivent la course : l'historique et la
      // facture les reprennent (L6-10).
      const body: http.CreateRideRequest = {
        quoteId: quote.quoteId,
        ...(passenger ? { passenger } : {}),
        pickupLabel: origin.label.slice(0, http.PLACE_LABEL_MAX_LENGTH),
        dropoffLabel: destination.label.slice(0, http.PLACE_LABEL_MAX_LENGTH),
        // Plus de repère saisi ici (10 décembre) : la discussion et l'appel avec le chauffeur, à
        // venir, porteront ces précisions. Le contrat garde `pickupNote`, facultatif.
        ...(stops.length ? { stopLabels: stops.map((stop) => stop.label.slice(0, http.PLACE_LABEL_MAX_LENGTH) || null) } : {}),
      };
      const ride = (await apiClient.request('createRide', { body })) as http.CreateRideResponse;
      // Le piège du bouton retour Android (L6-00, `navigation/transitions.ts`) : la pile
      // Home/Quote est remplacée, pas empilée sous Waiting -- un retour depuis l'attente ne doit
      // jamais ramener à l'estimation d'une course qui existe désormais côté serveur. La recherche
      // du chauffeur démarre là-bas : c'est aussi là qu'elle se relance après « aucun chauffeur ».
      replaceWithRideFlow(navigation, {
        rideId: asRideId(ride.id),
        amount: ride.amount,
        origin,
        destination,
        requestedAt: Date.now(),
      });
    } catch (cause) {
      if (cause instanceof ApiError) {
        setOrderError(translateApiError(cause));
      } else if (connectionState !== 'connected') {
        // Commander est interdit hors connexion (L6-16, spécification) : jamais mis en file,
        // jamais rejoué seul -- la course partirait à un chauffeur au moment où le client ne
        // l'attend plus.
        setOrderError(t('Hors connexion : la commande nécessite une connexion. Réessayez une fois reconnecté.'));
      } else {
        setOrderError(t('La commande a échoué. Réessayez.'));
      }
      setOrdering(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.body}>
      <View style={[styles.mapWrap, { height: mapHeight }]}>
        {/* Tout le trajet dans le cadre : l'itinéraire quand il arrive, les points en attendant. */}
        <MapView
          appearance={colors.scheme}
          center={origin.position}
          markers={markers}
          route={mapRoute ?? undefined}
          reveal={{ key: pointsKey, points: allPoints.map((point) => point.position) }}
          style={styles.map}
        />
      </View>
      <Animated.View
        testID="quote-sheet"
        style={[styles.sheet, { top: MAP_STRIP_HEIGHT }, sheetStyle]}
      >
        <View
          {...sheetDrag.panHandlers}
          testID="quote-sheet-handle"
          accessible
          accessibilityRole="button"
          accessibilityLabel={expanded ? t('Réduire le panneau') : t('Agrandir le panneau')}
          accessibilityState={{ expanded }}
          accessibilityActions={[{ name: 'activate' }]}
          onAccessibilityAction={() => setExpanded((open) => !open)}
          style={styles.handleZone}
        >
          <View style={styles.handle} />
        </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: 24 + (expanded ? 0 : travel) }]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Le trajet en étapes, chacune touchable pour la changer (10 décembre). */}
        <Appear index={0} style={styles.pointsSummary}>
          <PointRow
            testID="quote-departure"
            color={MAP_MARKER_COLORS.pickup}
            title={t('Départ')}
            label={origin.label}
            onPress={() => editPoint('departure')}
          />
          {stops.map((stop, index) => (
            <View key={`stop-${index}`} style={styles.stopRow} testID={`stop-row-${index}`}>
              <PointRow
                testID={`quote-stop-${index}`}
                color={MAP_MARKER_COLORS.stop}
                title={t('Arrêt {number}', { number: index + 1 })}
                label={stop.label}
                onPress={() => editPoint(`stop-${index}`)}
              />
              <Pressable testID={`stop-up-${index}`} accessibilityLabel={t('Monter l’arrêt')} onPress={() => moveStop(index, -1)} style={styles.stopAction} disabled={index === 0}>
                <Text style={[styles.stopActionText, index === 0 ? styles.stopActionDisabled : null]}>↑</Text>
              </Pressable>
              <Pressable testID={`stop-down-${index}`} accessibilityLabel={t('Descendre l’arrêt')} onPress={() => moveStop(index, 1)} style={styles.stopAction} disabled={index === stops.length - 1}>
                <Text style={[styles.stopActionText, index === stops.length - 1 ? styles.stopActionDisabled : null]}>↓</Text>
              </Pressable>
              <Pressable testID={`stop-remove-${index}`} accessibilityLabel={t('Retirer l’arrêt')} onPress={() => updateStops(stops.filter((_stop, i) => i !== index))} style={styles.stopAction}>
                <Text style={styles.stopActionText}>✕</Text>
              </Pressable>
            </View>
          ))}
          <View style={styles.stopRow}>
            <PointRow
              testID="quote-arrival"
              color={MAP_MARKER_COLORS.dropoff}
              title={t('Arrivée')}
              label={destination.label}
              onPress={() => editPoint('arrival')}
            />
            <Pressable testID="add-stop" accessibilityRole="button" onPress={() => editPoint(`stop-${stops.length}`)} style={styles.addStop}>
              <Text style={styles.addStopText}>{t('+ Arrêt')}</Text>
            </Pressable>
          </View>
        </Appear>

        {loading ? <ActivityIndicator testID="quote-loading" size="large" /> : null}

        {quoteError && !loading ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{quoteError}</Text>
            <Button testID="retry-quote" label={t('Réessayer')} variant="secondary" onPress={() => fetchQuote()} />
          </View>
        ) : null}

        {quote && !loading ? (
          <Appear index={1} style={styles.quoteBox} testID="quote-box">
            {/* D20 : le montant domine l'écran. Son détail est juste sous « Commander » (10 décembre),
                toujours affiché, sans rien à déplier (L6-07, critère 1). */}
            <Text style={styles.amount} testID="quote-amount">
              {formatMoney(quote.amount)}
            </Text>
            <View style={styles.paymentRow}>
              <Text style={styles.paymentTitle}>{t('Mode de paiement')}</Text>
              <View style={styles.cashChip}>
                <View style={styles.banknote} accessible={false}>
                  <View style={styles.noteCenter} />
                </View>
                <Text style={styles.cashText}>{t('Espèces')}</Text>
              </View>
            </View>
            <Text style={styles.payment} testID="quote-payment">
              {passenger ? t('Le passager paie le chauffeur en espèces') : t('Paiement en espèces au chauffeur')}
            </Text>
            <Text
              style={[styles.pickupEta, quote.pickupEtaSeconds === null && styles.pickupEtaNone]}
              testID="quote-pickup-eta"
            >
              {quote.pickupEtaSeconds === null
                ? t('Aucune moto à proximité pour le moment')
                : t('Moto à {eta}', { eta: formatEta(quote.pickupEtaSeconds) })}
            </Text>

            {expired ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{userMessage('QUOTE_EXPIRED')}</Text>
                <Button testID="refresh-quote" label={t('Réactualiser')} variant="secondary" onPress={() => fetchQuote()} />
              </View>
            ) : (
              <Text style={styles.validity} testID="quote-validity">
                {t('Valable {minutes} min', { minutes: Math.max(1, Math.ceil(remainingSeconds(quote, receivedAt.current) / 60)) })}
              </Text>
            )}
          </Appear>
        ) : null}

        <Text style={styles.dispatchHint}>{t('La course part au chauffeur disponible le plus proche.')}</Text>

        {/* Le détail décomposé, sous le montant (10 décembre), toujours affiché, sans rien à déplier. */}
        {quote && !loading ? (
          <View style={styles.breakdownBox} testID="fare-breakdown">
            <Text style={styles.breakdownTitle}>{t('Détail du prix')}</Text>
            {FARE_LINES.filter((line) => line.alwaysShown || quote.breakdown[line.key] !== 0).map((line) => (
              <View style={styles.breakdownRow} key={line.key}>
                <Text style={styles.breakdownLabel}>{t(line.label)}</Text>
                <Text style={styles.breakdownValue}>
                  {`${line.subtract ? '-' : ''}${formatMoney(Math.abs(Number(quote.breakdown[line.key])))}`}
                </Text>
              </View>
            ))}
            <View style={[styles.breakdownRow, styles.breakdownTotal]}>
              <Text style={styles.breakdownTotalLabel}>{t('Total')}</Text>
              <Text style={styles.breakdownTotalValue}>{formatMoney(quote.amount)}</Text>
            </View>
            <Text style={styles.tripMeta}>
              {formatDistance(quote.distanceMeters)} · {formatEta(quote.etaSeconds)}
            </Text>
          </View>
        ) : null}
      </ScrollView>
      </Animated.View>
      </View>

      {/* La barre du bas (27 décembre) : hors de la zone qui défile, Commander garde sa place quoi
          qu'il arrive au-dessus. La pastille et l'erreur s'ajoutent au-dessus de la rangée. */}
      <SafeAreaView edges={['bottom']} style={styles.footer} testID="order-bar">
        {passenger ? (
          <Appear kind="up" style={styles.passengerChip} testID="passenger-chip">
            <Text style={styles.passengerChipText} numberOfLines={1}>{t('Course pour {name}', { name: passenger.name })}</Text>
            <Pressable
              testID="passenger-clear"
              accessibilityRole="button"
              accessibilityLabel={t('Retirer le passager')}
              disabled={ordering}
              hitSlop={10}
              onPress={() => navigation.setParams({ passenger: undefined })}
            >
              <Text style={styles.passengerChipClear}>✕</Text>
            </Pressable>
          </Appear>
        ) : null}
        {orderError ? <Text style={styles.errorText}>{orderError}</Text> : null}
        <View style={styles.footerRow}>
          <View style={styles.footerCash} accessible accessibilityLabel={t('Espèces')}>
            <View style={styles.banknote}>
              <View style={styles.noteCenter} />
            </View>
          </View>
          <View style={styles.footerOrder}>
            <Button
              testID="order-button"
              label={ordering ? t('Commande…') : t('Commander')}
              onPress={handleOrder}
              disabled={!quote || loading || expired || ordering}
            />
          </View>
          <Pressable
            testID="passenger-other"
            accessibilityRole="button"
            accessibilityLabel={t('Pour quelqu’un d’autre')}
            accessibilityState={{ selected: !!passenger }}
            disabled={ordering}
            onPress={() => setPassengerOpen(true)}
            style={({ pressed }) => [styles.footerPassenger, passenger ? styles.footerPassengerOn : null, pressed ? styles.pressed : null]}
          >
            <PersonPlusGlyph color={passenger ? colors.onBrand : colors.ink} />
          </Pressable>
        </View>
      </SafeAreaView>

      <PassengerSheet
        visible={passengerOpen}
        value={passenger}
        onClose={() => setPassengerOpen(false)}
        onChange={(next: Passenger) => {
          setPassengerOpen(false);
          // Le passager ne fait pas partie de l'estimation : ni nouveau départ, ni nouveau devis.
          navigation.setParams({ passenger: next });
        }}
      />
    </View>
  );
}

/** Une silhouette et un « + » : commander pour quelqu'un d'autre. */
function PersonPlusGlyph({ color }: { color: string }) {
  const styles = useStyles();
  return (
    <View style={styles.glyph} accessible={false}>
      <View style={[styles.glyphHead, { borderColor: color }]} />
      <View style={[styles.glyphShoulders, { borderColor: color }]} />
      <Text allowFontScaling={false} style={[styles.glyphPlus, { color }]}>+</Text>
    </View>
  );
}

function PointRow({
  testID,
  color,
  title,
  label,
  onPress,
}: {
  testID: string;
  /** Couleur du rôle du point, la même que son épingle sur la carte. */
  color: string;
  title: string;
  label: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  useLocale();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${title} : ${label}`} onPress={onPress} style={styles.pointRow}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <View style={styles.pointTextBox}>
        <Text style={styles.pointTitle}>{title}</Text>
        <Text style={styles.pointText} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Text style={styles.pointChevron}>›</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    flex: 1,
    backgroundColor: c.canvas,
  },
  // La carte prend le haut de l'écran ; la feuille, posée dessus, glisse et défile seule.
  body: { flex: 1 },
  mapWrap: {},
  map: {
    flex: 1,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: c.canvas,
  },
  scroll: { flex: 1 },
  handleZone: { alignItems: 'center', paddingTop: 10, paddingBottom: 12 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 0,
    paddingBottom: 24,
    gap: 14,
  },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: c.borderStrong },
  pointsSummary: {
    gap: 2,
    padding: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  pointRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  pointTextBox: { flex: 1 },
  pointTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, color: c.muted },
  pointText: {
    color: c.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  pointChevron: { color: c.muted, fontSize: 20 },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  stopAction: { paddingHorizontal: 8, paddingVertical: 8 },
  stopActionText: { color: c.ink, fontSize: 18 },
  stopActionDisabled: { color: c.subtle },
  addStop: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.brandBorder,
    backgroundColor: c.brandSoft,
  },
  addStopText: { color: c.brandText, fontWeight: '700' },
  quoteBox: {
    gap: 8,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.brandBorder,
    backgroundColor: c.surface,
  },
  amount: {
    color: c.ink,
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  breakdownBox: {
    gap: 4,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  breakdownTitle: { color: c.ink, fontSize: 15, fontWeight: '700', marginBottom: 4 },
  breakdownTotal: { marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.border },
  breakdownTotalLabel: { color: c.ink, fontWeight: '700' },
  breakdownTotalValue: { color: c.ink, fontWeight: '700', fontVariant: ['tabular-nums'] },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  breakdownLabel: {
    color: c.inkSoft,
  },
  breakdownValue: {
    color: c.inkSoft,
    fontVariant: ['tabular-nums'],
  },
  paymentRow: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
    gap: 8, marginTop: 6, alignSelf: 'stretch',
  },
  paymentTitle: { color: c.ink, fontWeight: '600', fontSize: 15 },
  cashChip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8,
    backgroundColor: c.brandSoft, borderColor: c.brandBorder, borderWidth: 1, borderRadius: 12,
  },
  cashText: { color: c.brandText, fontWeight: '700' },
  banknote: {
    width: 23, height: 15, borderWidth: 1.8, borderRadius: 3, borderColor: c.brandText,
    alignItems: 'center', justifyContent: 'center',
  },
  noteCenter: { width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: c.brandText },
  payment: {
    color: c.inkSoft,
    fontWeight: '600',
  },
  pickupEta: {
    color: c.brandText,
    fontWeight: '700',
  },
  pickupEtaNone: {
    color: c.warningText,
  },
  tripMeta: {
    color: c.muted,
  },
  validity: {
    fontSize: 12,
    color: c.muted,
  },
  errorBox: {
    gap: 8,
    alignItems: 'flex-start',
  },
  errorText: {
    color: c.dangerText,
  },
  footer: {
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: c.border,
    backgroundColor: c.canvas,
  },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  footerCash: {
    width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.brandSoft, borderWidth: 1, borderColor: c.brandBorder,
  },
  footerOrder: { flex: 1 },
  footerPassenger: {
    width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface,
  },
  footerPassengerOn: { backgroundColor: c.brand, borderColor: c.brand },
  pressed: { opacity: 0.8 },
  glyph: { width: 22, height: 20, justifyContent: 'center' },
  glyphHead: { width: 9, height: 9, borderRadius: 5, borderWidth: 2, marginLeft: 3 },
  glyphShoulders: { width: 15, height: 8, marginTop: 2, borderWidth: 2, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomWidth: 0 },
  glyphPlus: { position: 'absolute', right: 0, top: -2, fontSize: 15, lineHeight: 16, fontWeight: '800' },
  passengerChip: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 10, maxWidth: '100%',
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
    backgroundColor: c.brandSoft, borderWidth: 1, borderColor: c.brandBorder,
  },
  passengerChipText: { flexShrink: 1, color: c.brandText, fontWeight: '700' },
  passengerChipClear: { color: c.brandText, fontSize: 16, fontWeight: '700' },
  dispatchHint: {
    fontSize: 12,
    color: c.muted,
    textAlign: 'center',
  },
}));
