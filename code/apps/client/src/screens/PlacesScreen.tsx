import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { ApiError, translateApiError } from '@babana/api-client';
import { Button, ConfirmDialog, makeStyles } from '@babana/ui';
import { loadLastPosition } from '../lastPosition';
import { DOUALA_DEFAULT_CENTER, PLACE_GLYPHS, deletePlace, fetchPlaces, placeName } from '../places';
import type { ClientParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Mes adresses » (FAVORITE-PLACES, 20 décembre), depuis le profil : Maison, Travail, puis les lieux
 * nommés, chacun avec son repère. Toucher une adresse la modifie ; « Supprimer » demande
 * confirmation. Relue à chaque retour sur l'écran (après un ajout ou une modification).
 */
type Props = NativeStackScreenProps<ClientParamList, 'Places'>;

type State = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; places: http.ClientPlace[] };

export function PlacesScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [deleting, setDeleting] = useState<http.ClientPlace | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState({ status: 'loaded', places: await fetchPlaces() });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
    return navigation.addListener('focus', load);
  }, [navigation, load]);

  async function edit(kind: http.ClientPlaceKind, place?: http.ClientPlace) {
    const center = place ? { latitude: place.latitude, longitude: place.longitude } : ((await loadLastPosition()) ?? DOUALA_DEFAULT_CENTER);
    navigation.navigate('EditPlace', { kind, center, ...(place ? { place } : {}) });
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const places = await deletePlace(deleting.id);
      setState({ status: 'loaded', places });
      setDeleting(null);
    } catch (cause) {
      setDeleteError(cause instanceof ApiError ? translateApiError(cause) : t('L’adresse n’a pas pu être supprimée. Vérifiez votre connexion.'));
    } finally {
      setDeleteBusy(false);
    }
  }

  if (state.status === 'loading') return <ActivityIndicator style={styles.loading} testID="places-loading" />;
  if (state.status === 'error') {
    return (
      <Pressable testID="places-error" accessibilityRole="button" onPress={load} style={styles.container}>
        <Text style={styles.error}>{t('Vos adresses n’ont pas pu être chargées. Toucher pour réessayer.')}</Text>
      </Pressable>
    );
  }

  const { places } = state;
  const others = places.filter((place) => place.kind === 'other');

  function row(place: http.ClientPlace) {
    return (
      <View key={place.id} style={styles.row} testID={`place-${place.id}`}>
        <Pressable testID={`place-${place.id}-edit`} accessibilityRole="button" onPress={() => edit(place.kind, place)} style={styles.rowMain}>
          <Text style={styles.glyph}>{PLACE_GLYPHS[place.kind]}</Text>
          <View style={styles.rowText}>
            <Text style={styles.name}>{placeName(place)}</Text>
            <Text style={styles.label} numberOfLines={1}>
              {place.label}
            </Text>
            {place.landmark ? (
              <Text style={styles.landmark} numberOfLines={2}>
                {place.landmark}
              </Text>
            ) : null}
          </View>
        </Pressable>
        <Pressable
          testID={`place-${place.id}-delete`}
          accessibilityRole="button"
          accessibilityLabel={t('Supprimer {name}', { name: placeName(place) })}
          onPress={() => {
            setDeleteError(null);
            setDeleting(place);
          }}
          style={styles.delete}
        >
          <Text style={styles.deleteLabel}>{t('Supprimer')}</Text>
        </Pressable>
      </View>
    );
  }

  function missing(kind: 'home' | 'work') {
    return (
      <Pressable key={kind} testID={`place-add-${kind}`} accessibilityRole="button" onPress={() => edit(kind)} style={[styles.row, styles.rowMain]}>
        <Text style={styles.glyph}>{PLACE_GLYPHS[kind]}</Text>
        <View style={styles.rowText}>
          <Text style={styles.name}>{placeName({ kind, name: '' })}</Text>
          <Text style={styles.add}>{t('Ajouter')}</Text>
        </View>
      </Pressable>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="places-screen">
      <View style={styles.card}>
        {(['home', 'work'] as const).map((kind) => {
          const place = places.find((candidate) => candidate.kind === kind);
          return place ? row(place) : missing(kind);
        })}
      </View>
      {others.length > 0 ? <View style={styles.card}>{others.map(row)}</View> : null}
      <Button testID="places-add" label={t('Ajouter une adresse')} variant="secondary" onPress={() => edit('other')} />
      <Text style={styles.hint}>{t('Un repère aide le chauffeur à vous trouver : un portail, une boutique, un carrefour.')}</Text>
      <ConfirmDialog
        visible={deleting !== null}
        title={t('Supprimer « {name} » ?', { name: deleting ? placeName(deleting) : '' })}
        confirmLabel={t('Supprimer')}
        busy={deleteBusy}
        error={deleteError}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
        testID="place-delete-dialog"
      />
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  loading: { flex: 1 },
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  error: { color: c.dangerText, textAlign: 'center', padding: 24 },
  card: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: c.border },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 64 },
  glyph: { fontSize: 20, width: 28, textAlign: 'center' },
  rowText: { flex: 1, gap: 2 },
  name: { color: c.ink, fontSize: 16, fontWeight: '700' },
  label: { color: c.inkSoft, fontSize: 14 },
  landmark: { color: c.muted, fontSize: 13, fontStyle: 'italic' },
  add: { color: c.brandText, fontSize: 14, fontWeight: '600' },
  delete: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14 },
  deleteLabel: { color: c.dangerText, fontSize: 14, fontWeight: '600' },
  hint: { color: c.muted, fontSize: 13, textAlign: 'center' },
}));
