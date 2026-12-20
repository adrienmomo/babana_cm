import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { asRideId } from '@babana/navigation';
import { MAP_MARKER_COLORS, MapView, searchPlace, type LatLng, type MapMarker } from '@babana/maps';
import { PlaceSearchField, TextField } from '@babana/ui';
import { ApiError, translateApiError } from '@babana/api-client';
import { http } from '@babana/contracts';
import { createDirectRide, fetchDirectQuote } from '../api/direct';
import { applyAvailability } from '../availability';
import { SwipeButton } from '../components/SwipeButton';
import { getCurrentPosition, locationTracker } from '../location';
import { labelFor } from '../placeLabel';
import { formatDistance, formatMoney } from '../format';
import { buttonLabelsOf, buttonsOf, cardsOf, makeStyles, radius, useColors } from '../theme';
import { Chip, IconTile } from '../components/kit';
import type { DriverParamList } from '../navigation/types';
import { plural, t, useLocale } from '@babana/i18n';

/**
 * Course directe (27 novembre, amoa/questions/COURSE-DIRECTE-2026-11-27.md) : un client arrête le
 * chauffeur dans la rue, sans l'application. Le chauffeur désigne la destination (et des arrêts) en
 * glissant la carte sous le réticule ou par recherche, voit le prix que le serveur calcule depuis sa
 * position -- sans prise en charge, il est déjà là --, saisit le nom du client et glisse pour
 * confirmer. La course s'ouvre alors sur la carte, « Sur place », et suit le déroulé ordinaire.
 *
 * Aucune règle ici (invariant 3) : ni prix, ni éligibilité -- le serveur tranche et cet écran dit
 * ses refus tels quels. En ligne uniquement : le prix montré au client doit être celui du serveur.
 */
type Props = NativeStackScreenProps<DriverParamList, 'DirectRide'>;

type Point = { position: LatLng; label: string };

// Le client est debout à côté de la moto : la carte démarre sur le chauffeur, jamais sur un point
// inventé ; Douala seulement tant qu'aucune position n'est connue.
const DOUALA_DEFAULT_CENTER: LatLng = { latitude: 4.0511, longitude: 9.7679 };

/** Deux refus dont le libellé générique parle d'autre chose (la mise hors ligne, le choix d'un
 * chauffeur par un client) : dits ici dans les mots de ce parcours. */
function directErrorMessage(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.code === 'DRIVER_HAS_ACTIVE_RIDE' || cause.code === 'DRIVER_ALREADY_TAKEN') {
      return t('Une course ou une proposition est déjà en cours.');
    }
    return translateApiError(cause);
  }
  return t('Pas de réseau. La course directe a besoin d’une connexion pour obtenir le prix.');
}

export function DirectRideScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const colors = useColors();
  const [me, setMe] = useState<LatLng | null>(null);
  const [center, setCenter] = useState<LatLng>(DOUALA_DEFAULT_CENTER);
  const [destination, setDestination] = useState<Point | null>(null);
  const [stops, setStops] = useState<Point[]>([]);
  const [labelling, setLabelling] = useState(false);
  const [quote, setQuote] = useState<http.DirectQuoteResponse | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [clientName, setClientName] = useState('');
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // La dernière estimation demandée : une réponse en retard (réseau lent) ne remplace jamais celle
  // d'un itinéraire modifié depuis.
  const quoteRequest = useRef(0);
  // Dernière position connue, repli si la lecture GPS échoue au moment de l'estimation -- une ref :
  // sa mise à jour (chaque relevé) ne doit pas redemander le prix.
  const lastFix = useRef<LatLng | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCurrentPosition().then((fix) => {
      if (cancelled || !fix) return;
      lastFix.current = fix;
      setMe(fix);
      setCenter(fix);
    });
    const unsubscribe = locationTracker.subscribeFix((fix) => {
      if (cancelled) return;
      lastFix.current = { latitude: fix.latitude, longitude: fix.longitude };
      setMe(lastFix.current);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Le prix suit l'itinéraire : redemandé à chaque destination ou arrêt modifié, jamais calculé ici.
  useEffect(() => {
    setQuote(null);
    if (!destination) return;
    const thisRequest = ++quoteRequest.current;
    setQuoting(true);
    setError(null);
    (async () => {
      try {
        const origin = (await getCurrentPosition()) ?? lastFix.current;
        if (!origin) throw new Error('NO_POSITION');
        const response = await fetchDirectQuote({
          origin,
          destination: destination.position,
          ...(stops.length > 0 ? { stops: stops.map((stop) => stop.position) } : {}),
        });
        if (quoteRequest.current === thisRequest) setQuote(response);
      } catch (cause) {
        if (quoteRequest.current !== thisRequest) return;
        setError(
          cause instanceof Error && cause.message === 'NO_POSITION'
            ? t('Position introuvable : vérifiez que le GPS est activé.')
            : directErrorMessage(cause)
        );
      } finally {
        if (quoteRequest.current === thisRequest) setQuoting(false);
      }
    })();
  }, [destination, stops]);

  async function pointUnderReticle(): Promise<Point> {
    setLabelling(true);
    try {
      return { position: center, label: await labelFor(center) };
    } finally {
      setLabelling(false);
    }
  }

  async function setDestinationHere() {
    setDestination(await pointUnderReticle());
  }

  async function addStopHere() {
    const stop = await pointUnderReticle();
    setStops((current) => [...current, stop]);
  }

  function pickSearched(point: Point) {
    setCenter(point.position);
    setDestination(point);
  }

  async function handleConfirm() {
    if (!quote || booking || !clientName.trim()) return;
    setBooking(true);
    setError(null);
    try {
      const ride = await createDirectRide({
        quoteId: quote.quoteId,
        clientName: clientName.trim().slice(0, http.DIRECT_CLIENT_NAME_MAX_LENGTH),
        ...(destination ? { dropoffLabel: destination.label.slice(0, http.PLACE_LABEL_MAX_LENGTH) } : {}),
        ...(stops.length > 0 ? { stopLabels: stops.map((stop) => stop.label.slice(0, http.PLACE_LABEL_MAX_LENGTH)) } : {}),
      });
      // Le serveur a mis le chauffeur en ligne s'il ne l'était pas : l'app suit (vivier, GPS).
      applyAvailability(true);
      navigation.navigate('Home', {
        directRide: {
          ride: {
            rideId: asRideId(ride.id),
            origin: ride.origin,
            destination: ride.destination,
            amount: ride.amount,
            distanceMeters: ride.distanceMeters,
            clientPhoneNumber: null,
            pickupNote: null,
            directClientName: ride.clientName,
          },
          noShowGraceSeconds: ride.noShowGraceSeconds,
        },
      });
    } catch (cause) {
      if (cause instanceof ApiError && (cause.code === 'QUOTE_EXPIRED' || cause.code === 'QUOTE_NOT_FOUND')) {
        // Le prix vu n'est plus valable : on en redemande un, que le client doit revoir.
        setStops((current) => [...current]);
        setError(t('Le prix a été recalculé : montrez-le au client avant de confirmer.'));
      } else {
        setError(directErrorMessage(cause));
      }
    } finally {
      setBooking(false);
    }
  }

  const markers: MapMarker[] = [];
  if (me) markers.push({ id: 'me', kind: 'driver', position: me });
  stops.forEach((stop, index) => markers.push({ id: `stop-${index}`, kind: 'stop', position: stop.position, label: stop.label }));
  if (destination) markers.push({ id: 'dropoff', kind: 'dropoff', position: destination.position });

  const canConfirm = quote !== null && clientName.trim().length > 0 && !booking && !quoting;

  return (
    <View style={styles.container} testID="direct-ride-screen">
      <View style={styles.search}>
        <PlaceSearchField placeholder={t('Où va le client ?')} search={searchPlace} onSelect={pickSearched} />
      </View>

      <View style={styles.mapWrap}>
        <MapView appearance={colors.scheme} center={center} markers={markers} onRegionChange={setCenter} style={styles.map} />
        <View style={styles.reticle} pointerEvents="none">
          <View style={[styles.reticlePin, { backgroundColor: MAP_MARKER_COLORS.dropoff }]}>
            <View style={styles.reticlePinDot} />
          </View>
        </View>
        {labelling ? <ActivityIndicator style={styles.labelling} size="small" /> : null}
      </View>

      <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
        {/* Maquette Stitch (29 novembre) : poignée, titre, la destination en carte, le prix en carte. */}
        <View style={styles.handle} />
        <Text style={styles.sheetTitle} accessibilityRole="header">
          {t('Où va le client ?')}
        </Text>
        <View style={styles.actions}>
          <Pressable
            testID="direct-ride-set-destination"
            accessibilityRole="button"
            disabled={labelling || booking}
            onPress={setDestinationHere}
            style={({ pressed }) => [styles.action, styles.actionPrimary, pressed ? styles.pressed : null]}
          >
            <Text style={styles.actionPrimaryLabel}>{destination ? t('Changer la destination') : t('Destination ici')}</Text>
          </Pressable>
          <Pressable
            testID="direct-ride-add-stop"
            accessibilityRole="button"
            disabled={labelling || booking}
            onPress={addStopHere}
            style={({ pressed }) => [styles.action, styles.actionSecondary, pressed ? styles.pressed : null]}
          >
            <Text style={styles.actionSecondaryLabel}>{t('+ Arrêt ici')}</Text>
          </Pressable>
        </View>

        <View style={styles.points} testID="direct-ride-points">
          <IconTile glyph="⌖" tone={destination ? 'brand' : 'neutral'} />
          <View style={styles.pointsBody}>
            <Text style={styles.pointsLabel}>{t('DESTINATION')}</Text>
            {stops.map((stop, index) => (
              <View key={`${stop.label}-${index}`} style={styles.pointRow}>
                <Text style={styles.pointText} numberOfLines={1}>{t('Arrêt {number} · {label}', { number: index + 1, label: stop.label })}</Text>
                <Pressable
                  testID={`direct-ride-remove-stop-${index}`}
                  accessibilityRole="button"
                  accessibilityLabel={t('Retirer l’arrêt {number}', { number: index + 1 })}
                  hitSlop={12}
                  onPress={() => setStops((current) => current.filter((_, i) => i !== index))}
                >
                  <Text style={styles.remove}>✕</Text>
                </Pressable>
              </View>
            ))}
            <Text
              style={[styles.pointText, destination ? styles.destination : styles.hint]}
              numberOfLines={1}
              testID="direct-ride-destination"
            >
              {destination ? t('Destination · {place}', { place: destination.label }) : t('Glissez la carte jusqu’à la destination du client')}
            </Text>
          </View>
        </View>

        <View style={[styles.price, quote || quoting ? null : styles.priceEmpty]} testID="direct-ride-price">
          {quoting ? <ActivityIndicator size="small" /> : null}
          {quote && !quoting ? (
            <>
              <View style={styles.priceHead}>
                <Text style={styles.amount} testID="direct-ride-amount">
                  {formatMoney(quote.amount)}
                </Text>
                <Chip label={t('Prix fixe')} tone="brand" />
              </View>
              <Text style={styles.priceHint}>
                {[
                  formatDistance(quote.distanceMeters),
                  ...(quote.stopCount > 0 ? [plural(quote.stopCount, '{count} arrêt', '{count} arrêts')] : []),
                  t('à montrer au client'),
                ].join(' · ')}
              </Text>
            </>
          ) : null}
        </View>

        <Text style={styles.fieldLabel}>{t('NOM DU CLIENT')}</Text>
        <TextField
          testID="direct-ride-client-name"
          style={styles.input}
          placeholder={t('Nom du client')}
          accessibilityLabel={t('Nom du client')}
          value={clientName}
          onChangeText={setClientName}
          maxLength={http.DIRECT_CLIENT_NAME_MAX_LENGTH}
          autoCapitalize="words"
          editable={!booking}
        />

        {error ? (
          <Text style={styles.error} testID="direct-ride-error">
            {error}
          </Text>
        ) : null}

        <SwipeButton
          testID="direct-ride-confirm"
          label={booking ? t('Création…') : t('Glisser pour prendre le client')}
          accessibilityLabel={t('Confirmer la course directe')}
          disabled={!canConfirm}
          onConfirm={handleConfirm}
        />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  search: { paddingHorizontal: 12, paddingTop: 8, zIndex: 2 },
  mapWrap: { flex: 1, minHeight: 200, marginTop: 8 },
  map: { flex: 1 },
  reticle: { position: 'absolute', top: '50%', left: '50%', marginTop: -34, marginLeft: -14 },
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
  },
  reticlePinDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.surface },
  labelling: { position: 'absolute', top: 12, right: 12 },
  sheet: {
    ...cardsOf(c).floating,
    flexGrow: 0,
    maxHeight: '58%',
    borderRadius: 0,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  sheetContent: { padding: 16, paddingTop: 8, gap: 12 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: c.borderStrong },
  sheetTitle: { color: c.ink, fontSize: 20, fontWeight: '800' },
  fieldLabel: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.1, marginBottom: -6 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { ...buttonsOf(c).base, ...buttonsOf(c).md, flex: 1 },
  actionPrimary: buttonsOf(c).primary,
  actionSecondary: buttonsOf(c).secondary,
  actionPrimaryLabel: { ...buttonLabelsOf(c).base, ...buttonLabelsOf(c).primary },
  actionSecondaryLabel: { ...buttonLabelsOf(c).base, ...buttonLabelsOf(c).secondary },
  pressed: { opacity: 0.85 },
  points: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceMuted,
  },
  pointsBody: { flex: 1, gap: 4 },
  pointsLabel: { color: c.muted, fontSize: 11, fontWeight: '700', letterSpacing: 1.1 },
  pointRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pointText: { color: c.inkSoft, flexShrink: 1 },
  destination: { color: c.ink, fontWeight: '700' },
  hint: { color: c.muted },
  remove: { color: c.dangerText, fontSize: 16, paddingHorizontal: 4 },
  price: {
    minHeight: 48,
    justifyContent: 'center',
    gap: 2,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.brandBorder,
    backgroundColor: c.brandSoft,
  },
  // Avant le premier devis : rien à montrer, la carte ne prend pas de place.
  priceEmpty: { display: 'none' },
  priceHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  amount: { color: c.ink, fontSize: 30, fontWeight: '800', letterSpacing: -0.5 },
  priceHint: { color: c.muted, fontSize: 13 },
  input: {
    color: c.ink,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.field,
    minHeight: 52,
    paddingHorizontal: 16,
    fontSize: 18,
  },
  error: { color: c.dangerText },
}));
