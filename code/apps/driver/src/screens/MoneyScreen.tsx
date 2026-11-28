import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { fetchActivity, fetchWallet } from '../api/cash';
import { formatMoney, ridesLabel } from '../format';
import { makeStyles } from '../theme';
import type { DriverParamList } from '../navigation/types';

/**
 * « Argent » (28 novembre, maquette du maître d'ouvrage) : ouvert par le bouton « Solde » de la
 * carte. En haut, la recette encaissée du jour choisi parmi les sept derniers (aujourd'hui par
 * défaut) ; puis « Dernières commandes », « Ma caisse » ; puis la carte « Solde », qui ouvre le
 * détail (`WalletScreen`).
 *
 * **« Recette encaissée », jamais « revenus »** (É6, comme « Ma caisse ») : tous les chiffres sont
 * ceux d'Odoo (`GET /drivers/me/activity`, `GET /drivers/me/wallet`), rien n'est recalculé.
 */
type Props = NativeStackScreenProps<DriverParamList, 'Money'>;

export function MoneyScreen({ navigation }: Props) {
  const styles = useStyles();
  const [days, setDays] = useState<http.ActivityBucket[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [wallet, setWallet] = useState<http.DriverWalletResponse | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    fetchActivity().then(
      (activity) => {
        setDays(activity.day);
        setSelected((current) => current ?? activity.day.length - 1);
      },
      () => setFailed(true)
    );
    fetchWallet().then(setWallet, () => setFailed(true));
  }, []);

  useEffect(() => {
    load();
    // Relu au retour du détail : une demande vient peut-être d'être faite.
    return navigation.addListener('focus', load);
  }, [navigation, load]);

  const day = days && selected !== null ? days[selected] : undefined;
  const isToday = days !== null && selected === days.length - 1;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.top}>
        <View style={styles.topRow}>
          <View style={styles.amountBlock}>
            <Text style={styles.amount} testID="money-day-amount" adjustsFontSizeToFit numberOfLines={1}>
              {day ? formatMoney(day.collected) : '—'}
            </Text>
            <Text style={styles.dayLabel} testID="money-day-label">
              {day ? (isToday ? 'Aujourd’hui' : dayTitle(day.start)) : ' '}
            </Text>
            {day ? (
              <Text style={styles.rides} testID="money-day-rides">
                {ridesLabel(day.rides)}
              </Text>
            ) : null}
          </View>
          {days ? (
            <View style={styles.days} testID="money-days">
              {days.map((bucket, index) => {
                const active = index === selected;
                return (
                  <Pressable
                    key={bucket.start}
                    testID={`money-day-${bucket.start}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={dayTitle(bucket.start)}
                    onPress={() => setSelected(index)}
                    hitSlop={4}
                    style={styles.dayButton}
                  >
                    <View style={[styles.dayBar, active ? styles.dayBarActive : null]} />
                    <Text style={[styles.dayNumber, active ? styles.dayNumberActive : null]}>
                      {Number(bucket.start.slice(8, 10))}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        <Pressable
          testID="money-latest-rides"
          accessibilityRole="button"
          onPress={() => navigation.navigate('RideHistory')}
          style={({ pressed }) => [styles.rowCard, pressed ? styles.pressed : null]}
        >
          <View style={styles.rowIcon}>
            <Text style={styles.rowIconText}>↺</Text>
          </View>
          <Text style={styles.rowTitle}>Dernières commandes</Text>
        </Pressable>
        <Pressable
          testID="money-cash"
          accessibilityRole="button"
          onPress={() => navigation.navigate('Cash')}
          style={({ pressed }) => [styles.rowCard, pressed ? styles.pressed : null]}
        >
          <View style={styles.rowIcon}>
            <Text style={styles.rowIconText}>₣</Text>
          </View>
          <Text style={styles.rowTitle}>Ma caisse</Text>
        </Pressable>
      </View>

      <View style={styles.bottom}>
        <Pressable
          testID="money-wallet-card"
          accessibilityRole="button"
          onPress={() => navigation.navigate('Wallet')}
          style={({ pressed }) => [styles.walletCard, pressed ? styles.pressed : null]}
        >
          <View style={styles.walletRow}>
            <Text style={styles.walletTitle}>Solde</Text>
            <Text style={[styles.walletAmount, wallet?.blocked ? styles.danger : null]} testID="money-wallet-balance">
              {wallet ? formatMoney(wallet.balance) : '—'}
            </Text>
          </View>
          <Text style={styles.walletHint}>Recharger, retirer, historique ›</Text>
        </Pressable>
        {failed ? (
          <Pressable testID="money-retry" accessibilityRole="button" onPress={load}>
            <Text style={styles.error}>Données indisponibles pour le moment. Toucher pour réessayer.</Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** « vendredi 27 novembre » -- 'AAAA-MM-JJ' lu en date locale, jamais via `new Date(iso)`. */
export function dayTitle(start: string): string {
  const [year, month, dayOfMonth] = start.split('-').map(Number);
  const date = new Date(year ?? 1970, (month ?? 1) - 1, dayOfMonth ?? 1);
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.surfaceMuted },
  content: { paddingBottom: 32, gap: 12 },
  top: {
    backgroundColor: c.surface,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 20,
    gap: 12,
  },
  topRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 8 },
  amountBlock: { flexShrink: 1 },
  amount: { color: c.ink, fontSize: 44, fontWeight: '800' },
  dayLabel: { color: c.ink, fontSize: 18, fontWeight: '500' },
  rides: { color: c.muted, fontSize: 14, marginTop: 2 },
  days: { flexDirection: 'row', gap: 4, paddingBottom: 2 },
  dayButton: { alignItems: 'center', gap: 6, width: 26 },
  dayBar: { width: 22, height: 4, borderRadius: 2, backgroundColor: c.border },
  dayBarActive: { backgroundColor: c.brand },
  dayNumber: { color: c.subtle, fontSize: 14, fontWeight: '600' },
  dayNumberActive: { color: c.brandText },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 20,
    backgroundColor: c.surfaceMuted,
  },
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconText: { color: c.ink, fontSize: 22, fontWeight: '700' },
  rowTitle: { color: c.ink, fontSize: 18, fontWeight: '500' },
  pressed: { opacity: 0.8 },
  bottom: {
    backgroundColor: c.surface,
    borderRadius: 28,
    padding: 16,
    gap: 12,
  },
  walletCard: { borderRadius: 20, backgroundColor: c.surfaceMuted, padding: 18, gap: 24 },
  walletRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  walletTitle: { color: c.ink, fontSize: 18, fontWeight: '600' },
  walletAmount: { color: c.ink, fontSize: 22, fontWeight: '800' },
  walletHint: { color: c.muted, fontSize: 14 },
  danger: { color: c.dangerText },
  error: { color: c.dangerText, textAlign: 'center' },
}));
