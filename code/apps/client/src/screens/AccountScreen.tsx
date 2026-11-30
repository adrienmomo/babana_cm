import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AccountMenu, Avatar, Chip, IconTile, ThemePicker, formatRatingSummary, makeStyles } from '@babana/ui';
import { Card } from '../components/kit';
import { apiClient, authClient, signOut } from '../auth';
import { APP_NAME } from '../brand';
import type { ClientParamList } from '../navigation/types';
import { pushRegistrar } from '../push';

/**
 * Profil du client (2 novembre), ouvert par l'avatar en haut à droite de l'accueil : photo, nom,
 * la note reçue de ses chauffeurs, puis la liste de ce qui le concerne -- « Mes courses » (L6-10) y a pris place, et le moyen de
 * paiement est dit. Le ⋮ de la barre porte la déconnexion.
 *
 * Rien n'y est calculé (invariant 3) : le profil, note comprise, est celui de `GET /me` (D35).
 */
type Props = NativeStackScreenProps<ClientParamList, 'Account'>;

async function signOutClient(): Promise<null> {
  // 15 novembre : ce téléphone ne reçoit plus les notifications de ce compte.
  await pushRegistrar.unregister();
  await signOut();
  return null;
}

/** Le ⋮ de la barre (`headerRight`) -- hors du composant, pour ne pas recréer le menu à chaque rendu. */
const renderAccountMenu = () => <AccountMenu appName={APP_NAME} onSignOut={signOutClient} />;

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

  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: renderAccountMenu });
  }, [navigation]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Maquette Stitch (29 novembre) : l'identité en carte vedette, le menu en lignes à tuiles,
          l'apparence en dernier -- même langage que le profil de l'app Chauffeur. */}
      <Card tone="brand" index={0} style={styles.identity}>
        <View style={styles.avatarRing}>
          <Avatar name={user?.displayName ?? ''} photoUrl={user?.photoUrl ?? null} size={88} testID="account-avatar" />
        </View>
        <Text style={styles.name}>{user?.displayName ?? ''}</Text>
        {user ? (
          <Text testID="account-rating" style={styles.rating}>
            {formatRatingSummary(user.rating)}
          </Text>
        ) : null}
        {user?.phoneVerified ? <Chip label="✓ Numéro de téléphone vérifié" tone="brand" style={styles.centered} /> : null}
      </Card>

      <Card index={1} style={styles.menu}>
        <MenuRow testID="account-row-history" glyph="↺" label="Mes courses" onPress={() => navigation.navigate('History')} />
        <MenuRow testID="account-row-referral" glyph="★" label="Code de parrainage" onPress={() => navigation.navigate('Referral')} />
        <View style={styles.row} testID="account-row-payment">
          <IconTile glyph="₣" tone="neutral" size={36} />
          <Text style={styles.rowLabel}>Paiement</Text>
          <Text style={styles.rowValue}>Espèces</Text>
        </View>
      </Card>

      {/* 15 novembre : clair, sombre, noir ou celui du téléphone -- gardé sur ce téléphone. */}
      <Card index={2}>
        <ThemePicker />
      </Card>
    </ScrollView>
  );
}

function MenuRow({ testID, glyph, label, onPress }: { testID: string; glyph: string; label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, styles.rowDivider, pressed ? styles.pressed : null]}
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
}));
