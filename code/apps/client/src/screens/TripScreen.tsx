import React, { useEffect, useRef, useState } from 'react';
import { PassengerPicker } from '../components/PassengerPicker';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, Text, View, type TextInput } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MAP_MARKER_COLORS, MapView, searchPlace, type LatLng, type MapMarker } from '@babana/maps';
import { Button, PLACE_SEARCH_MIN_QUERY_LENGTH, TextField, makeStyles, usePlaceSearch, useTheme } from '@babana/ui';
import { PlaceRow, PlaceRowSkeleton } from '../components/PlaceRow';
import { RecentDestinations } from '../components/RecentDestinations';
import { crowFliesMeters, formatApproxDistance } from '../format';
import { getCurrentPosition, type LocationFailureReason } from '../location';
import { LOCATION_ERROR_MESSAGES } from '../locationMessages';
import { labelFor } from '../placeLabel';
import type { ClientParamList, RidePoint, TripField, TripRequest } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Votre trajet » (10 décembre, sur le modèle de Yango) : le départ et l'arrivée l'un sous
 * l'autre, chacun un champ. Le champ ouvert propose, avant toute saisie, « Votre position » (pour
 * le départ), « Choisir sur la carte » et les destinations récentes ; dès la saisie, les lieux
 * trouvés. Choisir un lieu suffit -- aucun bouton « Suivant » : quand le départ et l'arrivée sont
 * connus, l'estimation s'ouvre (ou se met à jour, si on vient d'elle).
 *
 * La carte sous réticule (l'ancien accueil) est derrière le bouton « Carte » du champ ouvert : elle
 * reste le chemin des quartiers sans nom, mais n'est plus le premier geste (décision du 10
 * décembre, retours des testeurs).
 */

type Props = NativeStackScreenProps<ClientParamList, 'Trip'>;

// Ouverture de la carte quand aucun point n'est connu -- le même point que l'accueil.
const DOUALA_DEFAULT_CENTER: LatLng = { latitude: 4.0511, longitude: 9.7679 };

interface TripPoints {
  departure: RidePoint | null;
  /** `null` : l'arrêt qu'on est en train d'ajouter, pas encore désigné. */
  stops: (RidePoint | null)[];
  arrival: RidePoint | null;
}

function stopIndexOf(field: TripField): number | null {
  return field.startsWith('stop-') ? Number(field.slice(5)) : null;
}

function initialPoints(params: TripRequest): TripPoints {
  const stops: (RidePoint | null)[] = [...(params.stops ?? [])];
  const stopIndex = stopIndexOf(params.focus);
  if (stopIndex !== null && stopIndex >= stops.length) stops.push(null);
  return { departure: params.origin ?? null, stops, arrival: params.destination ?? null };
}

function pointAt(points: TripPoints, field: TripField): RidePoint | null {
  const stopIndex = stopIndexOf(field);
  if (stopIndex !== null) return points.stops[stopIndex] ?? null;
  return field === 'departure' ? points.departure : points.arrival;
}

function withPoint(points: TripPoints, field: TripField, point: RidePoint): TripPoints {
  const stopIndex = stopIndexOf(field);
  if (stopIndex !== null) {
    return { ...points, stops: points.stops.map((stop, index) => (index === stopIndex ? point : stop)) };
  }
  return field === 'departure' ? { ...points, departure: point } : { ...points, arrival: point };
}

function fieldsOf(points: TripPoints): TripField[] {
  return ['departure', ...points.stops.map((_stop, index): TripField => `stop-${index}`), 'arrival'];
}

function colorOf(field: TripField): string {
  if (stopIndexOf(field) !== null) return MAP_MARKER_COLORS.stop;
  return field === 'departure' ? MAP_MARKER_COLORS.pickup : MAP_MARKER_COLORS.dropoff;
}

function placeholderOf(field: TripField): string {
  const stopIndex = stopIndexOf(field);
  if (stopIndex !== null) return t('Arrêt {number}', { number: stopIndex + 1 });
  return field === 'departure' ? t('D’où partez-vous ?') : t('Où allez-vous ?');
}

function titleOf(field: TripField): string {
  const stopIndex = stopIndexOf(field);
  if (stopIndex !== null) return t('Arrêt {number}', { number: stopIndex + 1 });
  return field === 'departure' ? t('Départ') : t('Arrivée');
}

export function TripScreen({ navigation, route }: Props) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  const [passenger, setPassenger] = useState(route.params.passenger);
  const [points, setPoints] = useState<TripPoints>(() => initialPoints(route.params));
  const [focus, setFocus] = useState<TripField>(route.params.focus);
  // Ce que le client a tapé dans le champ ouvert. Tant qu'il n'a rien tapé (`typed` faux), le champ
  // montre le lieu déjà choisi, sélectionné : la première lettre le remplace.
  const [query, setQuery] = useState('');
  const [typed, setTyped] = useState(false);
  const search = usePlaceSearch(typed ? query : '', searchPlace);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<LocationFailureReason | null>(null);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  const [mapCenter, setMapCenter] = useState<LatLng>(DOUALA_DEFAULT_CENTER);
  const [mapLabel, setMapLabel] = useState<string | null>(null);
  const [mapGeocoding, setMapGeocoding] = useState(false);
  const mapRequest = useRef(0);
  const inputs = useRef<Partial<Record<TripField, TextInput | null>>>({});
  const pointsNow = useRef(points);
  pointsNow.current = points;
  const modeNow = useRef(mode);
  modeNow.current = mode;

  // La distance de chaque lieu proposé se compte depuis le départ connu à l'ouverture -- en général
  // la position du téléphone.
  const reference = route.params.origin?.position ?? null;

  // Retour (barre ou bouton Android) pendant le choix sur la carte : revenir à la liste, pas
  // quitter l'écran avec les points déjà choisis.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (modeNow.current !== 'map') return;
        event.preventDefault();
        setMode('list');
      }),
    [navigation]
  );

  // Le champ ouvert a le clavier -- à l'arrivée sur l'écran, et quand l'écran passe au point manquant.
  useEffect(() => {
    if (mode !== 'list') return;
    const input = inputs.current[focus];
    input?.focus?.();
  }, [focus, mode]);

  function openField(field: TripField) {
    if (field === focus) return;
    setFocus(field);
    setQuery('');
    setTyped(false);
    setLocateError(null);
  }

  function finish(departure: RidePoint, arrival: RidePoint, stops: RidePoint[]) {
    Keyboard.dismiss();
    // Retour à l'estimation si on vient d'elle, sinon elle remplace cet écran : « retour » depuis
    // l'estimation ramène à l'accueil, comme chez Yango.
    navigation.popTo('Quote', { ...(passenger ? { passenger } : {}), origin: departure, destination: arrival, ...(stops.length ? { stops } : {}) });
  }

  function choose(field: TripField, point: RidePoint) {
    const next = withPoint(pointsNow.current, field, point);
    setPoints(next);
    setQuery('');
    setTyped(false);
    if (next.departure && next.arrival) {
      finish(
        next.departure,
        next.arrival,
        next.stops.filter((stop): stop is RidePoint => stop !== null)
      );
      return;
    }
    setFocus(next.departure ? 'arrival' : 'departure');
  }

  // « Votre position » : la localisation allumée d'un geste si besoin, puis on attend le relevé
  // -- l'état « Localisation… » reste visible jusque-là (chez Yango, la position fraîchement
  // allumée était ignorée en silence).
  async function takeMyPosition() {
    if (locating) return;
    setLocating(true);
    setLocateError(null);
    const result = await getCurrentPosition({ userInitiated: true });
    if (result.status === 'error') {
      setLocating(false);
      setLocateError(result.reason);
      return;
    }
    const label = await labelFor(result.position);
    setLocating(false);
    choose('departure', { position: result.position, label });
  }

  async function designateOnMap(center: LatLng) {
    const thisRequest = ++mapRequest.current;
    setMapCenter(center);
    setMapGeocoding(true);
    const label = await labelFor(center);
    if (mapRequest.current !== thisRequest) return;
    setMapGeocoding(false);
    setMapLabel(label);
  }

  function openMap() {
    Keyboard.dismiss();
    const current = pointAt(points, focus);
    const center = current?.position ?? points.departure?.position ?? points.arrival?.position ?? DOUALA_DEFAULT_CENTER;
    setMode('map');
    if (current) {
      ++mapRequest.current;
      setMapCenter(center);
      setMapLabel(current.label);
      setMapGeocoding(false);
    } else {
      setMapLabel(null);
      designateOnMap(center);
    }
  }

  function confirmMap() {
    if (mapGeocoding || !mapLabel) return;
    // Le ref d'abord : `choose` peut quitter l'écran dans ce même geste, et le garde du retour
    // (`beforeRemove`) le lit tout de suite -- avant le rendu qui mettrait `modeNow` à jour. Sans
    // cela, le point validé sur la carte ramenait à la liste au lieu d'ouvrir l'estimation.
    modeNow.current = 'list';
    setMode('list');
    choose(focus, { position: mapCenter, label: mapLabel });
  }

  if (mode === 'map') {
    // Les autres points gardent leur épingle ; celui qu'on désigne est le réticule.
    const others: MapMarker[] = fieldsOf(points)
      .filter((field) => field !== focus)
      .flatMap((field) => {
        const point = pointAt(points, field);
        if (!point) return [];
        const kind: MapMarker['kind'] = stopIndexOf(field) !== null ? 'stop' : field === 'departure' ? 'pickup' : 'dropoff';
        return [{ id: field, kind, position: point.position, label: titleOf(field) }];
      });
    return (
      <View style={styles.container}>
        <View style={styles.mapWrap}>
          <MapView appearance={colors.scheme} center={mapCenter} markers={others} onRegionChange={designateOnMap} style={styles.map} />
          {/* Réticule = l'épingle du point en cours de désignation, à la couleur de son rôle ; sa
              pointe marque le centre exact de la carte. */}
          <View style={styles.reticle} pointerEvents="none" testID="reticle">
            <View style={[styles.reticlePin, { backgroundColor: colorOf(focus) }]}>
              <View style={styles.reticlePinDot} />
            </View>
          </View>
          <View style={styles.mapCard}>
            <Text style={styles.mapCardTitle}>{t('{title} · déplacez la carte sous l’épingle', { title: titleOf(focus) })}</Text>
            <View style={styles.mapCardRow}>
              {mapGeocoding ? <ActivityIndicator size="small" /> : null}
              <Text style={styles.mapCardLabel} numberOfLines={2} testID="map-pick-label">
                {mapGeocoding ? t('Recherche du lieu…') : (mapLabel ?? '')}
              </Text>
            </View>
          </View>
        </View>
        <View style={styles.mapActions}>
          <Button testID="map-pick-confirm" label={t('Valider ce point')} onPress={confirmMap} disabled={mapGeocoding || !mapLabel} />
          <Button testID="map-pick-cancel" label={t('Revenir à la liste')} variant="secondary" onPress={() => setMode('list')} />
        </View>
      </View>
    );
  }

  const searchActive = typed && query.trim().length >= PLACE_SEARCH_MIN_QUERY_LENGTH;

  return (
    <View style={styles.container}>
      <View style={styles.fieldsCard}>
        <PassengerPicker
          value={passenger}
          disabled={locating}
          onChange={(next) => {
            setPassenger(next);
            setPoints((current) => ({ ...current, departure: null }));
            setFocus('departure');
            setQuery('');
            setTyped(false);
            setLocateError(null);
          }}
        />
        {fieldsOf(points).map((field) => {
          const point = pointAt(points, field);
          const open = field === focus;
          const value = open ? (typed ? query : (point?.label ?? '')) : (point?.label ?? '');
          return (
            <View key={field} style={[styles.fieldRow, open ? styles.fieldRowOpen : null]}>
              <View style={[styles.fieldDot, { backgroundColor: colorOf(field) }]} />
              <TextField
                ref={(input: TextInput | null) => {
                  inputs.current[field] = input;
                }}
                testID={`trip-field-${field}`}
                accessibilityLabel={titleOf(field)}
                style={styles.fieldInput}
                value={value}
                placeholder={placeholderOf(field)}
                onFocus={() => openField(field)}
                onChangeText={(text: string) => {
                  setQuery(text);
                  setTyped(true);
                }}
                selectTextOnFocus
                autoCorrect={false}
                returnKeyType="search"
              />
              {open && value.length > 0 ? (
                <Pressable
                  testID="trip-clear"
                  accessibilityRole="button"
                  accessibilityLabel={t('Effacer')}
                  onPress={() => {
                    setQuery('');
                    setTyped(true);
                  }}
                  hitSlop={8}
                  style={styles.clear}
                >
                  <Text style={styles.clearText}>✕</Text>
                </Pressable>
              ) : null}
              {open ? (
                <Pressable testID="trip-map" accessibilityRole="button" onPress={openMap} style={styles.mapButton}>
                  <Text style={styles.mapButtonText}>{t('Carte')}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
        {searchActive ? (
          <>
            {search.searching ? (
              <View testID="trip-searching">
                <PlaceRowSkeleton />
                <PlaceRowSkeleton />
                <PlaceRowSkeleton />
              </View>
            ) : (
              search.results.map((result, index) => (
                <PlaceRow
                  key={`${result.label}-${index}`}
                  testID={`trip-result-${index}`}
                  glyph="📍"
                  title={result.label}
                  subtitle={result.address ?? null}
                  trailing={reference ? formatApproxDistance(crowFliesMeters(reference, result.position)) : null}
                  onPress={() => choose(focus, { position: result.position, label: result.label })}
                />
              ))
            )}
            {!search.searching && search.outcome === 'empty' ? (
              <Text style={styles.notice} testID="trip-search-empty">
                {t('Aucun lieu trouvé. Essayez un repère proche, ou choisissez sur la carte.')}
              </Text>
            ) : null}
            {!search.searching && search.outcome === 'failed' ? (
              <Text style={styles.notice} testID="trip-search-failed">
                {t('Recherche indisponible pour l’instant. Choisissez le point sur la carte.')}
              </Text>
            ) : null}
          </>
        ) : (
          <>
            {focus === 'departure' ? (
              <PlaceRow
                testID="use-my-position"
                glyph="➤"
                title={t('Votre position')}
                subtitle={
                  locating
                    ? t('Localisation…')
                    : locateError
                      ? t(LOCATION_ERROR_MESSAGES[locateError])
                      : t('Prise en charge à l’endroit indiqué par le GPS')
                }
                tone={locateError && !locating ? 'warning' : 'neutral'}
                onPress={takeMyPosition}
                disabled={locating}
              />
            ) : null}
            <PlaceRow
              testID="pick-on-map"
              glyph="🗺"
              title={t('Choisir sur la carte')}
              subtitle={t('Pour un endroit sans nom : placez l’épingle')}
              onPress={openMap}
            />
            <RecentDestinations onSelect={(point) => choose(focus, point)} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    flex: 1,
    backgroundColor: c.surface,
  },
  fieldsCard: {
    margin: 12,
    marginBottom: 4,
    padding: 6,
    gap: 4,
    borderRadius: 18,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    shadowColor: c.shadow,
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  fieldRowOpen: {
    borderColor: c.brandBorder,
    backgroundColor: c.surfaceMuted,
  },
  fieldDot: { width: 12, height: 12, borderRadius: 6 },
  fieldInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 8,
    color: c.ink,
  },
  clear: { paddingHorizontal: 6, paddingVertical: 4 },
  clearText: { color: c.muted, fontSize: 16 },
  mapButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  mapButtonText: { color: c.ink, fontWeight: '600' },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 16, paddingBottom: 24 },
  notice: { color: c.muted, paddingVertical: 14 },
  mapWrap: { flex: 1 },
  map: { flex: 1 },
  // Épingle en goutte : un carré aux coins arrondis sauf un, tourné de 45° -- le coin pointu, en
  // bas, tombe exactement sur le centre de la carte (même dessin que l'ancien accueil).
  reticle: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -34,
    marginLeft: -14,
  },
  reticlePin: {
    width: 28,
    height: 28,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 0,
    borderWidth: 2,
    borderColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '45deg' }],
    shadowColor: c.shadow,
    shadowOpacity: 0.3,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  reticlePinDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.surface },
  mapCard: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    gap: 4,
    padding: 14,
    borderRadius: 16,
    backgroundColor: c.surface,
    shadowColor: c.shadow,
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  mapCardTitle: { color: c.muted, fontSize: 12, fontWeight: '700' },
  mapCardRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mapCardLabel: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  mapActions: { gap: 8, padding: 16, backgroundColor: c.surface },
}));
