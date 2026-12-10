import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button, TextField, makeStyles, useTheme } from '@babana/ui';
import { MAP_MARKER_COLORS, MapView, fetchRoute, type MapMarker, type MapRoute } from '@babana/maps';
import Animated from 'react-native-reanimated';
import { PressableScale } from '../components/PressableScale';
import { asRideId } from '@babana/navigation';
import { ApiError, USER_MESSAGES, translateApiError, type ConnectionState } from '@babana/api-client';
import { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { FARE_LINES } from '../components/fareBreakdown';
import { formatDistance, formatEta, formatMoney } from '../format';
import { useKeepScreenAwake } from '../keepAwake';
import { onRealtimeConnectionStateChange, realtimeClient } from '../realtime';
import { replaceWithRideFlow } from '../navigation/transitions';
import type { ClientParamList, RidePoint, TripField } from '../navigation/types';

/**
 * Écran d'estimation et de commande (L6-07). Montant, détail décomposé, distance et durée
 * corrigée, un repère facultatif, puis « Commander » -- un seul geste.
 *
 * Depuis le 10 décembre (sur le modèle de Yango), c'est aussi l'écran du trajet : la carte en haut,
 * avec l'itinéraire, et les points touchables pour les changer sur place (« Votre trajet » rend la
 * main ici avec les nouveaux points, l'estimation se refait). Les arrêts (L6-21) s'ajoutent,
 * se réordonnent et se retirent ici. Le client ne choisit pas son
 * chauffeur : la course part au plus proche disponible, choisi par le serveur (D10 retiré). La
 * recherche elle-même démarre sur l'écran d'attente, qui sait aussi la relancer (« Réessayer »).
 *
 * **Aucun calcul de tarif ici** (critère 5) : `quote` est affiché tel que reçu, jamais recomposé.
 */

type Props = NativeStackScreenProps<ClientParamList, 'Quote'>;

const VEHICLE_CLASSES: readonly http.VehicleClass[] = ['standard', 'premium'];
const VEHICLE_CLASS_LABELS: Record<http.VehicleClass, string> = {
  standard: 'Standard',
  premium: 'Confort',
};

/**
 * Validité restante, comptée depuis la RÉCEPTION de l'estimation avec la durée envoyée par le
 * serveur (`validForSeconds`) -- jamais `expiresAt` comparé à l'horloge du téléphone, souvent
 * fausse sur un terminal d'entrée de gamme (« Valable 1476 min », constaté le 26 octobre). Seul
 * l'écart entre deux lectures de l'horloge compte ici, pas sa valeur absolue.
 */
function remainingSeconds(quote: http.QuoteResponse, receivedAt: number): number {
  return Math.max(0, Math.round(quote.validForSeconds - (Date.now() - receivedAt) / 1000));
}

export function QuoteScreen({ route, navigation }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  // Décision du 14 novembre : l'écran ne s'éteint pas tant qu'une carte est ouverte.
  useKeepScreenAwake(navigation);
  const { origin, destination } = route.params;
  const routeStops = route.params.stops;
  const stops = routeStops ?? [];
  const [vehicleClass, setVehicleClass] = useState<http.VehicleClass>('standard');
  const [quote, setQuote] = useState<http.QuoteResponse | null>(null);
  const receivedAt = useRef(0);
  const [loading, setLoading] = useState(true);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  // Repère libre pour le chauffeur (« devant la pharmacie ») : l'adresse formelle n'existe presque
  // pas à Douala. Facultatif, envoyé avec la commande seulement s'il n'est pas vide.
  const [pickupNote, setPickupNote] = useState('');
  const [ordering, setOrdering] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  // Suivi uniquement pour affiner le message d'échec de la commande (L6-16, "actions interdites
  // hors connexion" : une commande n'est jamais mise en file, elle échoue vite -- mais un client
  // hors connexion mérite de le savoir plutôt qu'un « réessayez » générique).
  const [connectionState, setConnectionState] = useState<ConnectionState>(() => realtimeClient.getState());
  // Écarte la réponse d'une requête d'estimation déjà remplacée (changement de gamme, ou
  // réactualisation après expiration) -- même principe que HomeScreen pour nearby.subscribe.
  const requestId = useRef(0);

  const fetchQuote = useCallback(
    async (targetClass: http.VehicleClass) => {
      const thisRequest = ++requestId.current;
      setLoading(true);
      setQuoteError(null);
      setExpired(false);
      try {
        const response = (await apiClient.request('quote', {
          body: {
            origin: origin.position,
            destination: destination.position,
            vehicleClass: targetClass,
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
        setQuoteError(cause instanceof ApiError ? translateApiError(cause) : "L'estimation a échoué. Réessayez.");
      } finally {
        if (requestId.current === thisRequest) setLoading(false);
      }
    },
    [origin.position, destination.position, routeStops]
  );

  // Relancée au changement de gamme, et quand « Votre trajet » rend la main avec d'autres points.
  useEffect(() => {
    fetchQuote(vehicleClass);
  }, [fetchQuote, vehicleClass]);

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
    navigation.navigate('Trip', { origin, destination, ...(stops.length ? { stops } : {}), focus });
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
    { id: 'pickup', kind: 'pickup', position: origin.position, label: 'Départ' },
    ...stops.map((stop, index): MapMarker => ({ id: `stop-${index}`, kind: 'stop', position: stop.position, label: `Arrêt ${index + 1}` })),
    { id: 'dropoff', kind: 'dropoff', position: destination.position, label: 'Arrivée' },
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
    if (!quote || expired || ordering) return;
    setOrdering(true);
    setOrderError(null);
    try {
      const note = pickupNote.trim();
      // Les libellés affichés ici (« vers Carrefour Tiff ») suivent la course : l'historique et la
      // facture les reprennent (L6-10).
      const body: http.CreateRideRequest = {
        quoteId: quote.quoteId,
        pickupLabel: origin.label.slice(0, http.PLACE_LABEL_MAX_LENGTH),
        dropoffLabel: destination.label.slice(0, http.PLACE_LABEL_MAX_LENGTH),
        ...(note ? { pickupNote: note } : {}),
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
        setOrderError('Hors connexion : la commande nécessite une connexion. Réessayez une fois reconnecté.');
      } else {
        setOrderError('La commande a échoué. Réessayez.');
      }
      setOrdering(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.mapWrap}>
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
      <ScrollView style={styles.sheet} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.handle} />
        {/* Le trajet en étapes, chacune touchable pour la changer (10 décembre). */}
        <Animated.View style={styles.pointsSummary}>
          <PointRow
            testID="quote-departure"
            color={MAP_MARKER_COLORS.pickup}
            title="Départ"
            label={origin.label}
            onPress={() => editPoint('departure')}
          />
          {stops.map((stop, index) => (
            <View key={`stop-${index}`} style={styles.stopRow} testID={`stop-row-${index}`}>
              <PointRow
                testID={`quote-stop-${index}`}
                color={MAP_MARKER_COLORS.stop}
                title={`Arrêt ${index + 1}`}
                label={stop.label}
                onPress={() => editPoint(`stop-${index}`)}
              />
              <Pressable testID={`stop-up-${index}`} accessibilityLabel="Monter l’arrêt" onPress={() => moveStop(index, -1)} style={styles.stopAction} disabled={index === 0}>
                <Text style={[styles.stopActionText, index === 0 ? styles.stopActionDisabled : null]}>↑</Text>
              </Pressable>
              <Pressable testID={`stop-down-${index}`} accessibilityLabel="Descendre l’arrêt" onPress={() => moveStop(index, 1)} style={styles.stopAction} disabled={index === stops.length - 1}>
                <Text style={[styles.stopActionText, index === stops.length - 1 ? styles.stopActionDisabled : null]}>↓</Text>
              </Pressable>
              <Pressable testID={`stop-remove-${index}`} accessibilityLabel="Retirer l’arrêt" onPress={() => updateStops(stops.filter((_stop, i) => i !== index))} style={styles.stopAction}>
                <Text style={styles.stopActionText}>✕</Text>
              </Pressable>
            </View>
          ))}
          <View style={styles.stopRow}>
            <PointRow
              testID="quote-arrival"
              color={MAP_MARKER_COLORS.dropoff}
              title="Arrivée"
              label={destination.label}
              onPress={() => editPoint('arrival')}
            />
            <Pressable testID="add-stop" accessibilityRole="button" onPress={() => editPoint(`stop-${stops.length}`)} style={styles.addStop}>
              <Text style={styles.addStopText}>+ Arrêt</Text>
            </Pressable>
          </View>
        </Animated.View>

        <Animated.View style={styles.classRow}>
          {VEHICLE_CLASSES.map((candidate) => {
            const selected = candidate === vehicleClass;
            return (
              <PressableScale
                key={candidate}
                testID={`vehicle-class-${candidate}`}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => setVehicleClass(candidate)}
                style={[styles.classCard, selected ? styles.classCardSelected : null]}
              >
                <Text style={styles.classGlyph}>{candidate === 'premium' ? '★' : '◆'}</Text>
                <Text style={[styles.classLabel, selected ? styles.classLabelSelected : null]}>{VEHICLE_CLASS_LABELS[candidate]}</Text>
                {selected ? <Text style={styles.classCheck}>✓</Text> : null}
              </PressableScale>
            );
          })}
        </Animated.View>

        {loading ? <ActivityIndicator testID="quote-loading" size="large" /> : null}

        {quoteError && !loading ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{quoteError}</Text>
            <Button testID="retry-quote" label="Réessayer" variant="secondary" onPress={() => fetchQuote(vehicleClass)} />
          </View>
        ) : null}

        {quote && !loading ? (
          <Animated.View style={styles.quoteBox} testID="quote-box">
            {/* D20 : le montant et le détail dominent l'écran -- pas une exigence esthétique. */}
            <Text style={styles.amount}>{formatMoney(quote.amount)}</Text>
            <Text style={styles.payment} testID="quote-payment">
              Paiement en espèces au chauffeur
            </Text>
            <Text
              style={[styles.pickupEta, quote.pickupEtaSeconds === null && styles.pickupEtaNone]}
              testID="quote-pickup-eta"
            >
              {quote.pickupEtaSeconds === null
                ? 'Aucune moto à proximité pour le moment'
                : `Moto à ${formatEta(quote.pickupEtaSeconds)}`}
            </Text>
            <View style={styles.breakdown} testID="fare-breakdown">
              {FARE_LINES.filter((line) => line.alwaysShown || quote.breakdown[line.key] !== 0).map((line) => (
                <View style={styles.breakdownRow} key={line.key}>
                  <Text style={styles.breakdownLabel}>{line.label}</Text>
                  <Text style={styles.breakdownValue}>
                    {`${line.subtract ? '-' : ''}${formatMoney(Math.abs(Number(quote.breakdown[line.key])))}`}
                  </Text>
                </View>
              ))}
            </View>
            <Text style={styles.tripMeta}>
              {formatDistance(quote.distanceMeters)} · {formatEta(quote.etaSeconds)}
            </Text>

            {expired ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{USER_MESSAGES.QUOTE_EXPIRED}</Text>
                <Button testID="refresh-quote" label="Réactualiser" variant="secondary" onPress={() => fetchQuote(vehicleClass)} />
              </View>
            ) : (
              <Text style={styles.validity} testID="quote-validity">
                Valable {Math.max(1, Math.ceil(remainingSeconds(quote, receivedAt.current) / 60))} min
              </Text>
            )}
          </Animated.View>
        ) : null}

        {quote && !loading && !expired ? (
          <View style={styles.noteBox}>
            <Text style={styles.noteLabel}>Un repère pour le chauffeur (facultatif)</Text>
            <TextField
              testID="pickup-note-input"
              value={pickupNote}
              onChangeText={setPickupNote}
              placeholder="Ex. : devant la pharmacie du rond-point"
              maxLength={http.PICKUP_NOTE_MAX_LENGTH}
              style={styles.noteInput}
              returnKeyType="done"
            />
          </View>
        ) : null}

        {orderError ? <Text style={styles.errorText}>{orderError}</Text> : null}

        <Button
          testID="order-button"
          label={ordering ? 'Commande…' : 'Commander'}
          onPress={handleOrder}
          disabled={!quote || loading || expired || ordering}
        />
        <Text style={styles.dispatchHint}>La course part au chauffeur disponible le plus proche.</Text>
      </ScrollView>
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
  // La carte prend le haut de l'écran ; la feuille, qui la chevauche, défile seule.
  mapWrap: {
    height: '36%',
    minHeight: 180,
  },
  map: {
    flex: 1,
  },
  sheet: {
    flex: 1,
    marginTop: -20,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: c.canvas,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 10,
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
  classRow: {
    flexDirection: 'row',
    gap: 10,
  },
  classCard: {
    flex: 1,
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  classCardSelected: { borderColor: c.brand, borderWidth: 2, backgroundColor: c.brandSoft },
  classGlyph: { color: c.brandText, fontSize: 18, fontWeight: '800' },
  classLabel: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  classLabelSelected: { color: c.brandText },
  classCheck: { color: c.brandText, fontSize: 18, fontWeight: '800' },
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
  breakdown: {
    gap: 2,
  },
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
  noteBox: {
    gap: 6,
  },
  noteLabel: {
    color: c.inkSoft,
    fontWeight: '600',
  },
  noteInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 16,
    color: c.ink,
    backgroundColor: c.surface,
  },
  errorBox: {
    gap: 8,
    alignItems: 'flex-start',
  },
  errorText: {
    color: c.dangerText,
  },
  dispatchHint: {
    fontSize: 12,
    color: c.muted,
    textAlign: 'center',
  },
}));
