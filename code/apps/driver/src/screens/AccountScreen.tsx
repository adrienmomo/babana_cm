import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Avatar, SignOutRow, formatRatingSummary } from '@babana/ui';
import type { http } from '@babana/contracts';
import { apiClient, authClient } from '../auth';
import { APP_NAME } from '../brand';
import { signOutDriver } from '../signOut';
import { makeStyles } from '../theme';
import { Card, Chip, IconTile } from '../components/kit';
import { documentSlots, type DocumentSlot } from './onboarding/state';
import { documentsSummary } from './MyDocumentsScreen';
import { trainingSummary } from './TrainingScreen';
import { useOnlineReadiness } from '../useOnlineReadiness';
import { defaultImageSource } from './onboarding/imageSource';
import { documentUploader } from '../onboarding';
import { ONBOARDING_MAX_DOCUMENT_BYTES } from '../../config';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * Profil du chauffeur (2 novembre), ouvert par l'avatar en haut à droite de la carte : photo, nom,
 * sa note reçue des clients. Réordonné le 20 décembre (PROFILE-DRIVER) : « Ma moto » (MY-BIKE, sa
 * plaque), « Résolution de problèmes » avec le nombre de ce qui bloque le passage en ligne ; puis « Priorité »,
 * « Ma caisse », « Mes courses » (où il corrige les notes données à ses clients), « Mes documents »
 * (écran à part, l'état résumé ici), « Parrainer un client » ; « Se former » (TRAINING, 21 décembre, avec le nombre de fiches à lire),
 * « Aide », « Paramètres » ; et « Se
 * déconnecter » en dernière ligne, visible -- jusque-là caché derrière un ⋮. La déconnexion passe
 * d'abord hors ligne (`signOut.ts`).
 *
 * Seul un chauffeur `approved` atteint cet écran (`DriverAppSwitch`) : les autres sont dans le
 * parcours de dossier, qui a son propre écran des pièces.
 */
type Props = NativeStackScreenProps<DriverParamList, 'Account'>;

type DocumentsState = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; slots: DocumentSlot[] };

async function signOutFromProfile(): Promise<string | null> {
  const outcome = await signOutDriver();
  return outcome.signedOut ? null : outcome.message;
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
  const [documents, setDocuments] = useState<DocumentsState>({ status: 'loading' });
  const { blockers } = useOnlineReadiness(navigation);

  // « Ma moto » (20 décembre) : la plaque sur la ligne, comme le véhicule chez Yango.
  const [plate, setPlate] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    (apiClient.request('myMotorcycle') as Promise<http.MyMotorcycleResponse>).then(
      (response) => {
        if (!cancelled) setPlate(response.motorcycle?.licensePlate ?? null);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // « Se former » (21 décembre) : le nombre de fiches à lire sur la ligne, relu à chaque retour
  // sur le profil (une fiche vient d'être lue, l'agence en a ajouté une).
  const [training, setTraining] = useState<http.TrainingCard[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const loadTraining = () =>
      (apiClient.request('training') as Promise<http.TrainingResponse>).then(
        (response) => {
          if (!cancelled) setTraining(response.cards);
        },
        () => undefined
      );
    loadTraining();
    const unsubscribe = navigation.addListener('focus', loadTraining);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [navigation]);

  const loadDocuments = useCallback(async () => {
    setDocuments({ status: 'loading' });
    try {
      const response = (await apiClient.request('listDriverDocuments')) as http.ListDriverDocumentsResponse;
      setDocuments({ status: 'loaded', slots: documentSlots(response.documents) });
    } catch {
      setDocuments({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  // 15 novembre : un chauffeur approuvé avant que la photo de profil ne soit requise la dépose
  // ici ; tout chauffeur la change ici. Appareil photo avant ; la nouvelle photo attend sa
  // validation au back-office, l'ancienne reste celle que voient les clients jusque-là. Depuis le
  // 13 décembre, sans photo validée, pas de course (`PROFILE_PHOTO_REQUIRED`) : le bouton est sous
  // l'avatar, qui montre la photo validée.
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const takeProfilePhoto = useCallback(async () => {
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const picked = await defaultImageSource.pick({ source: 'camera', cameraFacing: 'front', maxBytes: ONBOARDING_MAX_DOCUMENT_BYTES });
      if (!picked) return;
      if (picked.sizeBytes > ONBOARDING_MAX_DOCUMENT_BYTES) {
        setPhotoError(t('La photo est trop lourde. Reprenez-la.'));
        return;
      }
      await documentUploader.upload({
        documentType: 'profile_photo',
        file: { uri: picked.uri, name: picked.name, mimeType: picked.mimeType },
      });
      await loadDocuments();
    } catch {
      setPhotoError(t("La photo n'a pas pu être envoyée. Réessayez."));
    } finally {
      setPhotoBusy(false);
    }
  }, [loadDocuments]);

  const photoSlot = documents.status === 'loaded' ? documents.slots.find((slot) => slot.type === 'profile_photo') : undefined;
  const hasPhoto = Boolean(user?.photoUrl) || (photoSlot !== undefined && photoSlot.status !== 'missing');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Maquette Stitch (29 novembre) : l'identité en carte vedette, le menu en lignes à tuiles,
          les pièces en cartes avec leur pastille d'état, l'apparence en dernier. */}
      <Card tone="brand" index={0} style={styles.identity} testID="account-identity">
        <View style={styles.avatarRing}>
          <Avatar name={user?.displayName ?? ''} photoUrl={user?.photoUrl ?? null} size={88} testID="account-avatar" />
        </View>
        <Pressable
          testID="account-profile-photo"
          accessibilityRole="button"
          disabled={photoBusy}
          onPress={takeProfilePhoto}
          style={styles.photoButton}
        >
          {photoBusy ? <ActivityIndicator /> : <Text style={styles.photoButtonLabel}>{hasPhoto ? t('Changer ma photo') : t('Ajouter ma photo')}</Text>}
        </Pressable>
        {photoError ? (
          <Text testID="account-profile-photo-error" style={styles.rejected}>
            {photoError}
          </Text>
        ) : null}
        {photoSlot?.status === 'pending' ? (
          <Text testID="account-profile-photo-pending" style={styles.photoNote}>
            {t("Nouvelle photo envoyée : vos clients la verront quand l'agence l'aura validée.")}
          </Text>
        ) : null}
        <Text style={styles.name}>{user?.displayName ?? ''}</Text>
        {user ? (
          <Text testID="account-rating" style={styles.rating}>
            {formatRatingSummary(user.rating)}
          </Text>
        ) : null}
        <Chip label={t('✓ Compte chauffeur validé')} tone="brand" style={styles.centered} />
      </Card>

      <Card index={1} style={styles.menu}>
        <MenuRow
          testID="account-row-bike"
          glyph="◎"
          label={t('Ma moto')}
          value={plate === undefined ? undefined : plate ?? t('Aucune')}
          valueTestID="account-bike-plate"
          onPress={() => navigation.navigate('MyBike')}
          last
        />
      </Card>

      <Card index={2} style={styles.menu}>
        {/* « Résolution de problèmes » (20 décembre) : ce qui bloque le passage en ligne, compté ici ;
            ouvre la liste où chaque ligne mène à ce qui la règle. */}
        <MenuRow
          testID="account-row-troubleshooting"
          glyph="!"
          label={t('Résolution de problèmes')}
          badge={blockers.length > 0 ? String(blockers.length) : undefined}
          value={blockers.length === 0 ? t('Tout est en ordre') : undefined}
          onPress={() => navigation.navigate('OnlineChecklist')}
          last
        />
      </Card>

      <Card index={3} style={styles.menu}>
        {user?.driverPriority ? (
          <MenuRow
            testID="account-row-priority"
            glyph="▲"
            label={t('Priorité')}
            value={`${user.driverPriority.total}/${user.driverPriority.max}`}
            valueTestID="account-priority-value"
            onPress={() => navigation.navigate('Priority')}
          />
        ) : null}
        <MenuRow testID="account-row-cash" glyph="▤" label={t('Ma caisse')} onPress={() => navigation.navigate('Cash')} />
        <MenuRow testID="account-row-history" glyph="↺" label={t('Mes courses')} onPress={() => navigation.navigate('RideHistory')} />
        <MenuRow
          testID="account-row-documents"
          glyph="▣"
          label={t('Mes documents')}
          value={documents.status === 'loaded' ? documentsSummary(documents.slots) ?? undefined : undefined}
          valueTestID="account-documents-summary"
          onPress={() => navigation.navigate('MyDocuments')}
        />
        <MenuRow testID="account-row-referral" glyph="★" label={t('Parrainer un client')} onPress={() => navigation.navigate('Referral')} last />
      </Card>

      {/* Paramètres (20 décembre) : apparence, sonnerie, revenus masqués, bulle, cache de la carte,
          pages légales, version. */}
      <Card index={4} style={styles.menu}>
        <MenuRow
          testID="account-row-training"
          glyph="✎"
          label={t('Se former')}
          value={training ? trainingSummary(training) : undefined}
          valueTestID="account-training-summary"
          onPress={() => navigation.navigate('Training')}
        />
        <MenuRow testID="account-row-help" glyph="?" label={t('Aide')} onPress={() => navigation.navigate('Help')} />
        <MenuRow testID="account-row-settings" glyph="⚙" label={t('Paramètres')} onPress={() => navigation.navigate('Settings')} last />
      </Card>

      <SignOutRow appName={APP_NAME} onSignOut={signOutFromProfile} />
    </ScrollView>
  );
}

function MenuRow({
  testID,
  glyph,
  label,
  value,
  valueTestID,
  badge,
  onPress,
  last,
}: {
  testID: string;
  glyph: string;
  label: string;
  value?: string;
  valueTestID?: string;
  /** Pastille rouge (nombre de problèmes). */
  badge?: string;
  onPress: () => void;
  last?: boolean;
}) {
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
      {value ? (
        <Text testID={valueTestID} style={styles.rowValue}>
          {value}
        </Text>
      ) : null}
      {badge ? (
        <View style={styles.badge} testID={`${testID}-badge`}>
          <Text style={styles.badgeLabel}>{badge}</Text>
        </View>
      ) : null}
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  identity: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  centered: { alignSelf: 'center' },
  avatarRing: { padding: 4, borderRadius: 999, borderWidth: 2, borderColor: c.brand },
  name: { color: c.ink, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  rating: { color: c.ink, fontSize: 15, fontWeight: '600' },
  menu: { paddingVertical: 4, gap: 0 },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowDivider: { borderBottomWidth: 1, borderColor: c.border },
  pressed: { opacity: 0.7 },
  // I18N-EN : le libellé garde sa largeur, la valeur à droite se replie -- en anglais, un seul mot
  // long (« Troubleshooting ») se coupait au milieu, serré par « Everything is in order ».
  rowLabel: { flexGrow: 1, flexShrink: 0, color: c.ink, fontSize: 16, fontWeight: '700' },
  chevron: { color: c.subtle, fontSize: 22 },
  rowValue: { flexShrink: 1, textAlign: 'right', color: c.inkSoft, fontSize: 15, fontWeight: '700' },
  badge: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center' },
  badgeLabel: { color: c.onBrand, fontSize: 13, fontWeight: '800' },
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
  photoButtonLabel: {
    color: c.brandText,
    fontWeight: '600',
  },
  photoNote: { color: c.inkSoft, fontSize: 14, textAlign: 'center' },
  rejected: { color: c.dangerText },
}));
