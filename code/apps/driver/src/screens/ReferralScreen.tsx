import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Share, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { enterUp } from '../motion';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button } from '@babana/ui';
import type { http } from '@babana/contracts';
import { fetchDriverReferral } from '../api/referral';
import { formatLocalDay, formatMoney } from '../format';
import { makeStyles } from '../theme';
import type { DriverParamList } from '../navigation/types';

/**
 * « Parrainer un client » (28 novembre) : le chauffeur fait scanner son QR code ou donne son code à
 * un client qu'il fait inscrire ; il reçoit une prime sur son solde quand ce client règle sa
 * première course avec un autre chauffeur. Puis ses filleuls, et ce qu'ils lui ont rapporté.
 * Tout vient du serveur (invariant 3), le QR code compris : l'app n'embarque aucun générateur.
 */
type Props = NativeStackScreenProps<DriverParamList, 'Referral'>;

type State = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; referral: http.DriverReferralResponse };

const STATE_LABELS: Record<http.ReferralState, string> = {
  pending: 'En attente de sa première course',
  rewarded: 'Prime reçue',
  cancelled: 'Annulé',
};

export function shareMessage(referral: Pick<http.DriverReferralResponse, 'code' | 'link'>): string {
  return `Inscrivez-vous sur Babana avec mon code de parrainage ${referral.code} : ${referral.link}`;
}

export function ReferralScreen(_props: Props) {
  const styles = useStyles();
  const [state, setState] = useState<State>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'loaded', referral: await fetchDriverReferral() });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.status === 'loading') {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text style={styles.muted}>Parrainage indisponible pour le moment.</Text>
        <Button label="Réessayer" onPress={load} testID="referral-retry" />
      </View>
    );
  }

  const { referral } = state;
  const { summary } = referral;
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text testID="referral-offer" style={styles.offer}>
        {referral.rewardAmount > 0
          ? `${formatMoney(referral.rewardAmount)} sur votre solde pour chaque client parrainé`
          : 'Le parrainage est en pause : aucune prime pour le moment.'}
      </Text>
      <Text style={styles.body}>
        La prime est versée quand le client règle sa première course avec un autre chauffeur que vous.
      </Text>

      <View style={styles.qrCard}>
        <Image
          testID="referral-qr"
          accessibilityLabel={`QR code du code de parrainage ${referral.code}`}
          source={{ uri: `data:image/png;base64,${referral.qrCodePng}` }}
          style={styles.qr}
          resizeMode="contain"
        />
        <Text style={styles.qrCaption}>Mon code</Text>
        <Text testID="referral-code" selectable style={styles.code}>
          {referral.code}
        </Text>
      </View>

      <Text style={styles.body}>
        Le client scanne le QR code avec l'appareil photo de son téléphone, ou saisit le code dans Babana
        (Profil › Code de parrainage) dans les {referral.linkWindowDays} jours qui suivent son inscription.
      </Text>

      <Button
        testID="referral-share"
        label="Partager mon lien"
        onPress={() => {
          Share.share({ message: shareMessage(referral) }).catch(() => undefined);
        }}
      />

      <View style={styles.tiles}>
        <Tile label="Clients parrainés" value={String(summary.referredCount)} testID="referral-count" />
        <Tile label="En attente" value={String(summary.pendingCount)} testID="referral-pending" />
        <Tile label="Primes reçues" value={String(summary.rewardedCount)} testID="referral-rewarded" />
        <Tile label="Gagné" value={formatMoney(summary.earnedTotal)} testID="referral-earned" />
      </View>

      <Text style={styles.sectionTitle}>Mes filleuls</Text>
      {referral.referrals.length === 0 ? (
        <Text testID="referral-empty" style={styles.muted}>
          Aucun client parrainé pour l'instant.
        </Text>
      ) : (
        <View style={styles.list}>
          {referral.referrals.map((entry, rowIndex) => (
            <Animated.View entering={enterUp(rowIndex)} key={entry.id} testID={`referral-entry-${entry.id}`} style={styles.row}>
              <View style={styles.rowMain}>
                <Text style={styles.rowLabel}>{entry.clientLabel}</Text>
                <Text style={[styles.rowState, entry.state === 'rewarded' ? styles.rewarded : null]}>
                  {entry.state === 'rewarded' && entry.rewardedAt
                    ? `${STATE_LABELS.rewarded} le ${formatLocalDay(entry.rewardedAt)}`
                    : STATE_LABELS[entry.state]}
                </Text>
                <Text style={styles.rowDate}>Inscrit le {formatLocalDay(entry.linkedAt)}</Text>
              </View>
              {entry.rewardAmount !== null ? <Text style={styles.amount}>+{formatMoney(entry.rewardAmount)}</Text> : null}
            </Animated.View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function Tile({ label, value, testID }: { label: string; value: string; testID: string }) {
  const styles = useStyles();
  return (
    <View style={styles.tile}>
      <Text testID={testID} style={styles.tileValue}>
        {value}
      </Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.surface },
  centered: { alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  content: { padding: 20, paddingBottom: 40, gap: 16 },
  offer: { color: c.ink, fontSize: 20, fontWeight: '700' },
  body: { color: c.inkSoft, fontSize: 15, lineHeight: 21 },
  muted: { color: c.muted, fontSize: 15, textAlign: 'center' },
  // Le QR code reste noir sur blanc quel que soit le thème : c'est ce qu'un appareil photo lit.
  qrCard: {
    alignSelf: 'center',
    alignItems: 'center',
    padding: 20,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: c.border,
  },
  qr: { width: 220, height: 220 },
  qrCaption: { marginTop: 12, color: '#5B6470', fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  code: { color: '#0F1720', fontSize: 32, fontWeight: '800', letterSpacing: 6 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', padding: 14, borderRadius: 14, backgroundColor: c.surfaceMuted, gap: 2 },
  tileValue: { color: c.ink, fontSize: 20, fontWeight: '700' },
  tileLabel: { color: c.muted, fontSize: 13 },
  sectionTitle: { color: c.ink, fontSize: 17, fontWeight: '700', marginTop: 8 },
  list: { borderTopWidth: 1, borderColor: c.border },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderColor: c.border, gap: 12 },
  rowMain: { flex: 1, gap: 2 },
  rowLabel: { color: c.ink, fontSize: 16, fontWeight: '600' },
  rowState: { color: c.muted, fontSize: 14 },
  rewarded: { color: c.brandText },
  rowDate: { color: c.subtle, fontSize: 13 },
  amount: { color: c.brandText, fontSize: 16, fontWeight: '700' },
}));
