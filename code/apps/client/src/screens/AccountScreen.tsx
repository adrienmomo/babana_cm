import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ApiError } from '@babana/api-client';
import { Avatar, Chip, IconTile, SignOutRow, formatRatingSummary, makeStyles } from '@babana/ui';
import { PROFILE_PHOTO_MAX_BYTES } from '../../config';
import { Card } from '../components/kit';
import { apiClient, authClient, signOut } from '../auth';
import { APP_NAME } from '../brand';
import { photoPicker, type PhotoSource } from '../photoPicker';
import { profilePhotoUploader } from '../profilePhoto';
import type { ClientParamList } from '../navigation/types';
import { pushRegistrar } from '../push';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * Profil du client (2 novembre), ouvert par l'avatar en haut à droite de l'accueil : photo, nom,
 * la note reçue de ses chauffeurs, puis la liste de ce qui le concerne -- « Mes courses » (L6-10) y a pris place, et le moyen de
 * paiement est dit. « Se déconnecter » est la dernière ligne (20 décembre ; avant, un ⋮ de la barre).
 *
 * Rien n'y est calculé (invariant 3) : le profil, note comprise, est celui de `GET /me` (D35).
 *
 * La photo se change sous l'avatar (13 décembre) : appareil photo ou galerie, et elle vaut tout de
 * suite -- seuls le client et le chauffeur de sa course la voient (`POST /me/photo`).
 */
type Props = NativeStackScreenProps<ClientParamList, 'Account'>;

async function signOutClient(): Promise<null> {
  // 15 novembre : ce téléphone ne reçoit plus les notifications de ce compte.
  await pushRegistrar.unregister();
  await signOut();
  return null;
}


export function AccountScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const [user, setUser] = useState(() => authClient.getUser());

  // La session date du démarrage de l'app ; la note, elle, bouge après chaque course. Relue à
  // l'ouverture du profil -- hors connexion, celle de la session reste affichée.
  useEffect(() => {
    let cancelled = false;
    authClient.refreshUser(apiClient).then(
      (state) => {
        if (!cancelled) setUser(state.user);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, []);


  const [choosingSource, setChoosingSource] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const changePhoto = useCallback(async (source: PhotoSource) => {
    setChoosingSource(false);
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const picked = await photoPicker.pick({ source, maxBytes: PROFILE_PHOTO_MAX_BYTES });
      if (!picked) return;
      if (picked.sizeBytes > PROFILE_PHOTO_MAX_BYTES) {
        setPhotoError(t(TOO_HEAVY_MESSAGE));
        return;
      }
      setUser(await profilePhotoUploader.upload(picked));
      // La session aussi, que relit l'avatar de l'accueil.
      authClient.refreshUser(apiClient).then(
        (state) => setUser(state.user),
        () => undefined
      );
    } catch (error) {
      setPhotoError(error instanceof ApiError && REFUSED_CODES.has(error.code) ? t(REFUSED_MESSAGE) : t(FAILED_MESSAGE));
    } finally {
      setPhotoBusy(false);
    }
  }, []);
  const onPhotoPress = () => {
    const [only, ...others] = photoPicker.sources;
    if (only && others.length === 0) changePhoto(only);
    else setChoosingSource((open) => !open);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Maquette Stitch (29 novembre) : l'identité en carte vedette, le menu en lignes à tuiles,
          l'apparence en dernier -- même langage que le profil de l'app Chauffeur. */}
      <Card tone="brand" index={0} style={styles.identity}>
        <View style={styles.avatarRing}>
          <Avatar name={user?.displayName ?? ''} photoUrl={user?.photoUrl ?? null} size={88} testID="account-avatar" />
        </View>
        <Pressable testID="account-photo" accessibilityRole="button" disabled={photoBusy} onPress={onPhotoPress} style={styles.photoButton}>
          {photoBusy ? (
            <ActivityIndicator />
          ) : (
            <Text style={styles.photoButtonLabel}>{user?.photoUrl ? t('Changer ma photo') : t('Ajouter une photo')}</Text>
          )}
        </Pressable>
        {choosingSource ? (
          <View style={styles.sources}>
            {photoPicker.sources.map((source) => (
              <Pressable
                key={source}
                testID={`account-photo-${source}`}
                accessibilityRole="button"
                onPress={() => changePhoto(source)}
                style={({ pressed }) => [styles.source, pressed ? styles.pressed : null]}
              >
                <Text style={styles.sourceLabel}>{t(SOURCE_LABELS[source])}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {photoError ? (
          <Text testID="account-photo-error" style={styles.photoError}>
            {photoError}
          </Text>
        ) : null}
        <Text style={styles.name}>{user?.displayName ?? ''}</Text>
        {user ? (
          <Text testID="account-rating" style={styles.rating}>
            {formatRatingSummary(user.rating)}
          </Text>
        ) : null}
        {user?.phoneVerified ? <Chip label={t('✓ Numéro de téléphone vérifié')} tone="brand" style={styles.centered} /> : null}
      </Card>

      <Card index={1} style={styles.menu}>
        <MenuRow testID="account-row-history" glyph="↺" label={t('Mes courses')} onPress={() => navigation.navigate('History')} />
        <MenuRow testID="account-row-places" glyph="⌂" label={t('Mes adresses')} onPress={() => navigation.navigate('Places')} />
        <MenuRow testID="account-row-trusted" glyph={"\u2665\uFE0E"} label={t('Contacts de confiance')} onPress={() => navigation.navigate('TrustedContacts')} />
        <MenuRow testID="account-row-referral" glyph="★" label={t('Code de parrainage')} onPress={() => navigation.navigate('Referral')} />
        <View style={styles.row} testID="account-row-payment">
          <IconTile glyph="₣" tone="neutral" size={36} />
          <Text style={styles.rowLabel}>{t('Paiement')}</Text>
          <Text style={styles.rowValue}>{t('Espèces')}</Text>
        </View>
      </Card>

      {/* Paramètres (20 décembre) : l'apparence y est passée, avec le cache de la carte et les pages
          légales. */}
      <Card index={2} style={styles.menu}>
        <MenuRow testID="account-row-help" glyph="?" label={t('Aide')} onPress={() => navigation.navigate('Help')} />
        <MenuRow testID="account-row-settings" glyph="⚙" label={t('Paramètres')} onPress={() => navigation.navigate('Settings')} last />
      </Card>

      {/* 20 décembre : la déconnexion, dernière ligne visible -- jusque-là seule entrée d'un ⋮. */}
      <SignOutRow appName={APP_NAME} onSignOut={signOutClient} />
    </ScrollView>
  );
}

const SOURCE_LABELS: Record<PhotoSource, string> = { camera: tl('Prendre une photo'), gallery: tl('Choisir dans la galerie') };
const FAILED_MESSAGE = tl("La photo n'a pas pu être envoyée. Réessayez.");
const TOO_HEAVY_MESSAGE = tl('La photo est trop lourde. Choisissez-en une autre.');
const REFUSED_MESSAGE = tl('Cette image ne peut pas servir de photo : choisissez une photo JPEG ou PNG.');
// Le fichier lui-même est refusé : le renvoyer ne changera rien.
const REFUSED_CODES = new Set(['DOCUMENT_TYPE_MISMATCH', 'VALIDATION_ERROR']);

function MenuRow({ testID, glyph, label, onPress, last }: { testID: string; glyph: string; label: string; onPress: () => void; last?: boolean }) {
  const styles = useStyles();
  useLocale();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, last ? null : styles.rowDivider, pressed ? styles.pressed : null]}
    >
      <IconTile glyph={glyph} tone="neutral" size={36} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  identity: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  avatarRing: { padding: 4, borderRadius: 999, borderWidth: 2, borderColor: c.brand },
  centered: { alignSelf: 'center' },
  name: { color: c.ink, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  rating: { color: c.ink, fontSize: 15, fontWeight: '600' },
  menu: { paddingVertical: 4, gap: 0 },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowDivider: { borderBottomWidth: 1, borderColor: c.border },
  pressed: { opacity: 0.7 },
  rowLabel: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  rowValue: { color: c.muted, fontSize: 15, fontWeight: '600' },
  chevron: { color: c.subtle, fontSize: 22 },
  photoButton: {
    alignSelf: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.brandBorder,
    backgroundColor: c.brandSoft,
    justifyContent: 'center',
  },
  photoButtonLabel: { color: c.brandText, fontWeight: '600' },
  sources: { alignSelf: 'stretch', gap: 8 },
  source: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceLabel: { color: c.ink, fontSize: 16, fontWeight: '700' },
  photoError: { color: c.dangerText, textAlign: 'center' },
}));
