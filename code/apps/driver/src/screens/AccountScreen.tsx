import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AccountMenu, Avatar, formatRatingSummary } from '@babana/ui';
import type { http } from '@babana/contracts';
import { apiClient, authClient } from '../auth';
import { APP_NAME } from '../brand';
import { formatDay } from '../format';
import { signOutDriver } from '../signOut';
import { makeStyles } from '../theme';
import { Card, Chip, IconTile, SectionLabel, type Tone } from '../components/kit';
import { DOCUMENT_LABELS, DOCUMENT_STATUS_LABELS, documentSlots, type DocumentSlot } from './onboarding/state';
import { defaultImageSource } from './onboarding/imageSource';
import { documentUploader } from '../onboarding';
import { ONBOARDING_MAX_DOCUMENT_BYTES } from '../../config';
import type { DriverParamList } from '../navigation/types';

/**
 * Profil du chauffeur (2 novembre), ouvert par l'avatar en haut à droite de la carte : photo, nom,
 * sa note reçue des clients, puis « Ma priorité » (19 novembre), « Ma caisse », « Mes courses » (où il corrige les notes données
 * à ses clients) et « Mes documents » -- chaque pièce avec son état et, pour le permis, sa date
 * d'expiration, telle qu'Odoo la connaît (`GET /driver/documents`). Le ⋮ de la barre porte la
 * déconnexion, qui passe d'abord hors ligne (`signOut.ts`).
 *
 * Seul un chauffeur `approved` atteint cet écran (`DriverAppSwitch`) : les autres sont dans le
 * parcours de dossier, qui a son propre écran des pièces.
 */
type Props = NativeStackScreenProps<DriverParamList, 'Account'>;

type DocumentsState = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; slots: DocumentSlot[] };

async function signOutFromMenu(): Promise<string | null> {
  const outcome = await signOutDriver();
  return outcome.signedOut ? null : outcome.message;
}

/** Le ⋮ de la barre (`headerRight`) -- hors du composant, pour ne pas recréer le menu à chaque rendu. */
const renderAccountMenu = () => <AccountMenu appName={APP_NAME} onSignOut={signOutFromMenu} />;

export function AccountScreen({ navigation }: Props) {
  const styles = useStyles();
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

  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: renderAccountMenu });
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
        setPhotoError('La photo est trop lourde. Reprenez-la.');
        return;
      }
      await documentUploader.upload({
        documentType: 'profile_photo',
        file: { uri: picked.uri, name: picked.name, mimeType: picked.mimeType },
      });
      await loadDocuments();
    } catch {
      setPhotoError("La photo n'a pas pu être envoyée. Réessayez.");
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
      <Card tone="brand" style={styles.identity} testID="account-identity">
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
          {photoBusy ? <ActivityIndicator /> : <Text style={styles.photoButtonLabel}>{hasPhoto ? 'Changer ma photo' : 'Ajouter ma photo'}</Text>}
        </Pressable>
        {photoError ? (
          <Text testID="account-profile-photo-error" style={styles.rejected}>
            {photoError}
          </Text>
        ) : null}
        {photoSlot?.status === 'pending' ? (
          <Text testID="account-profile-photo-pending" style={styles.photoNote}>
            {"Nouvelle photo envoyée : vos clients la verront quand l'agence l'aura validée."}
          </Text>
        ) : null}
        <Text style={styles.name}>{user?.displayName ?? ''}</Text>
        {user ? (
          <Text testID="account-rating" style={styles.rating}>
            {formatRatingSummary(user.rating)}
          </Text>
        ) : null}
        <Chip label="✓ Compte chauffeur validé" tone="brand" style={styles.centered} />
      </Card>

      <Card style={styles.menu}>
        {user?.driverPriority ? (
          <MenuRow
            testID="account-row-priority"
            glyph="▲"
            label="Priorité"
            value={`${user.driverPriority.total}/${user.driverPriority.max}`}
            valueTestID="account-priority-value"
            onPress={() => navigation.navigate('Priority')}
          />
        ) : null}
        <MenuRow testID="account-row-cash" glyph="▤" label="Ma caisse" onPress={() => navigation.navigate('Cash')} />
        <MenuRow testID="account-row-referral" glyph="★" label="Parrainer un client" onPress={() => navigation.navigate('Referral')} />
        <MenuRow testID="account-row-history" glyph="↺" label="Mes courses" onPress={() => navigation.navigate('RideHistory')} last />
      </Card>

      <SectionLabel>Mes documents</SectionLabel>
      {documents.status === 'loading' ? <ActivityIndicator style={styles.loading} /> : null}
      {documents.status === 'error' ? (
        <Pressable testID="account-documents-error" accessibilityRole="button" onPress={loadDocuments}>
          <Card>
            <Text style={styles.muted}>Documents indisponibles pour le moment. Toucher pour réessayer.</Text>
          </Card>
        </Pressable>
      ) : null}
      {documents.status === 'loaded'
        ? documents.slots.map((slot) => (
            <Card key={slot.type} testID={`account-document-${slot.type}`} style={styles.documentRow}>
              <View style={styles.documentHead}>
                <IconTile glyph={DOCUMENT_GLYPHS[slot.status]} tone={DOCUMENT_TONES[slot.status]} size={36} />
                <Text style={styles.rowLabel}>{DOCUMENT_LABELS[slot.type]}</Text>
              </View>
              <Text style={[styles.documentStatus, slot.status === 'rejected' ? styles.rejected : null]}>
                {slot.expiresOn && slot.status !== 'missing'
                  ? `${DOCUMENT_STATUS_LABELS[slot.status]} · expire le ${formatDay(slot.expiresOn)}`
                  : DOCUMENT_STATUS_LABELS[slot.status]}
              </Text>
              {slot.rejectionReason ? <Text style={styles.rejected}>{slot.rejectionReason}</Text> : null}
            </Card>
          ))
        : null}

      {/* Paramètres (20 décembre) : l'apparence y est passée, avec la sonnerie, les revenus masqués,
          la bulle, le cache de la carte et les pages légales. */}
      <Card style={styles.menu}>
        <MenuRow testID="account-row-settings" glyph="⚙" label="Paramètres" onPress={() => navigation.navigate('Settings')} last />
      </Card>
    </ScrollView>
  );
}

const DOCUMENT_GLYPHS: Record<DocumentSlot['status'], string> = { missing: '+', pending: '…', verified: '✓', rejected: '!' };
const DOCUMENT_TONES: Record<DocumentSlot['status'], Tone> = {
  missing: 'neutral',
  pending: 'warning',
  verified: 'brand',
  rejected: 'danger',
};

function MenuRow({
  testID,
  glyph,
  label,
  value,
  valueTestID,
  onPress,
  last,
}: {
  testID: string;
  glyph: string;
  label: string;
  value?: string;
  valueTestID?: string;
  onPress: () => void;
  last?: boolean;
}) {
  const styles = useStyles();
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
  rowLabel: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  chevron: { color: c.subtle, fontSize: 22 },
  rowValue: { color: c.ink, fontSize: 16, fontWeight: '800' },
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
  documentRow: { gap: 6 },
  documentHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  documentStatus: { color: c.inkSoft, fontSize: 15 },
  rejected: { color: c.dangerText },
  muted: { color: c.muted, flexShrink: 1 },
  loading: { paddingVertical: 18 },
}));
