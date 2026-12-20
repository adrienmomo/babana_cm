import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MAP_MARKER_COLORS, MapView, type LatLng } from '@babana/maps';
import { Button, TextField, makeStyles, useTheme } from '@babana/ui';
import { ApiError, translateApiError } from '@babana/api-client';
import { PlacePicker } from '../components/PlacePicker';
import { labelFor } from '../placeLabel';
import { savePlace } from '../places';
import type { ClientParamList, RidePoint } from '../navigation/types';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * Enregistrer ou modifier une adresse (FAVORITE-PLACES, 20 décembre) : désigner le point comme pour
 * un arrêt (glisser la carte sous le réticule, ou rechercher), le nommer s'il n'est ni Maison ni
 * Travail, et ajouter un repère -- à Douala, « portail bleu après la boulangerie » guide mieux le
 * chauffeur qu'une adresse. Le serveur décide du remplacement et du plafond.
 */
type Props = NativeStackScreenProps<ClientParamList, 'EditPlace'>;

const NAME_MAX = 40;
const LANDMARK_MAX = 200;
const KIND_TITLES = { home: tl('Maison'), work: tl('Travail'), other: tl('Autre adresse') } as const;

export function EditPlaceScreen({ navigation, route }: Props) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  const { kind, place } = route.params;
  const initial = place ? { latitude: place.latitude, longitude: place.longitude } : route.params.center;
  const [center, setCenter] = useState<LatLng>(initial);
  const [point, setPoint] = useState<RidePoint | null>(place ? { position: initial, label: place.label } : null);
  const [geocoding, setGeocoding] = useState(false);
  const [name, setName] = useState(place && kind === 'other' ? place.name : '');
  const [landmark, setLandmark] = useState(place?.landmark ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function designate(position: LatLng, label?: string) {
    setCenter(position);
    setError(null);
    if (label) {
      setPoint({ position, label });
      return;
    }
    setGeocoding(true);
    const found = await labelFor(position);
    setGeocoding(false);
    // « vers » marque un point approximatif d'une course ; une adresse enregistrée est le lieu choisi.
    setPoint({ position, label: found.replace(/^vers\s+/i, '') });
  }

  // Une nouvelle adresse s'ouvre sur la position du client (vu sur émulateur, 20 décembre) : on
  // l'enregistre souvent depuis chez soi, ce point est déjà désigné -- glisser la carte le change.
  useEffect(() => {
    if (!place) designate(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = point !== null && (kind !== 'other' || name.trim().length > 0);

  async function save() {
    if (!point || !ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await savePlace({
        ...(place ? { id: place.id } : {}),
        kind,
        ...(kind === 'other' ? { name: name.trim() } : {}),
        label: point.label.slice(0, 200),
        latitude: point.position.latitude,
        longitude: point.position.longitude,
        ...(landmark.trim() ? { landmark: landmark.trim() } : {}),
      });
      navigation.goBack();
    } catch (cause) {
      setError(cause instanceof ApiError ? translateApiError(cause) : t('L’adresse n’a pas pu être enregistrée. Vérifiez votre connexion et réessayez.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.container} testID="edit-place-screen">
      <Text style={styles.title}>{t(KIND_TITLES[kind])}</Text>
      <PlacePicker placeholder={t('Rechercher le lieu')} onSelect={(selected) => designate(selected.position, selected.label)} />
      <View style={styles.mapWrap}>
        <MapView appearance={colors.scheme} center={center} markers={[]} onRegionChange={(c) => designate(c)} style={styles.map} />
        <View style={styles.reticle} pointerEvents="none">
          <View style={[styles.reticlePin, { backgroundColor: MAP_MARKER_COLORS.dropoff }]}>
            <View style={styles.reticlePinDot} />
          </View>
        </View>
        {geocoding ? <ActivityIndicator style={styles.geocoding} size="small" /> : null}
      </View>

      <Text style={styles.pointLabel} testID="edit-place-label" numberOfLines={1}>
        {point ? point.label : t('Glissez la carte jusqu’au lieu')}
      </Text>

      {kind === 'other' ? (
        <TextField
          testID="edit-place-name"
          placeholder={t('Nom (ex. : Chez maman, Marché)')}
          value={name}
          onChangeText={(text) => setName(text.slice(0, NAME_MAX))}
        />
      ) : null}
      <TextField
        testID="edit-place-landmark"
        placeholder={t('Repère (facultatif) : portail bleu, après la pharmacie…')}
        value={landmark}
        onChangeText={(text) => setLandmark(text.slice(0, LANDMARK_MAX))}
      />

      {error ? (
        <Text style={styles.error} testID="edit-place-error">
          {error}
        </Text>
      ) : null}

      <Button testID="edit-place-save" label={busy ? 'Enregistrement…' : t('Enregistrer')} onPress={save} disabled={!ready || busy} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, gap: 10, padding: 12, backgroundColor: c.canvas },
  title: { color: c.ink, fontSize: 18, fontWeight: '800', paddingHorizontal: 4 },
  mapWrap: { flex: 1, minHeight: 200, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: c.border },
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
    elevation: 3,
  },
  reticlePinDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.surface },
  geocoding: { position: 'absolute', top: 8, right: 8 },
  pointLabel: { color: c.ink, fontSize: 16, fontWeight: '700', paddingHorizontal: 4 },
  error: { color: c.dangerText },
}));
