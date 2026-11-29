import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { fetchActivity, fetchWallet } from '../api/cash';
import { formatMoney, ridesLabel } from '../format';
import Animated from 'react-native-reanimated';
import { makeStyles } from '../theme';
import { enterUp } from '../motion';
import { BigFigure, Card, IconTile, SectionLabel } from '../components/kit';
import { PressableScale } from '../components/PressableScale';
import type { DriverParamList } from '../navigation/types';

/**
 * « Argent » (28 novembre, maquette du maître d'ouvrage) : ouvert par le bouton « Solde » de la
 * carte. En haut, la recette encaissée du jour choisi parmi les sept derniers (aujourd'hui par
 * défaut) ; puis « Dernières commandes » ; puis la carte « Solde », qui ouvre le
 * détail (`WalletScreen`).
 *
 * **« Recette encaissée », jamais « revenus »** (É6) : tous les chiffres sont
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

  // Hauteur des barres : relative au meilleur des sept jours -- un dessin, pas un chiffre (les
  // montants affichés restent ceux d'Odoo).
  const best = days ? Math.max(1, ...days.map((bucket) => bucket.collected)) : 1;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Maquette Stitch (29 novembre) : le solde en tête, la recette du jour choisi sous ses
          barres, puis les dernières commandes. */}
      <PressableScale testID="money-wallet-card" accessibilityRole="button" onPress={() => navigation.navigate('Wallet')}>
        <Card tone="brand" index={0}>
          <SectionLabel trailing={<Text style={styles.chevron}>›</Text>}>Solde</SectionLabel>
          <BigFigure testID="money-wallet-balance" value={wallet ? formatMoney(wallet.balance) : '—'} danger={wallet?.blocked} size={30} />
          <Text style={styles.walletHint}>Recharger, retirer, historique</Text>
        </Card>
      </PressableScale>

      <SectionLabel>Recette encaissée</SectionLabel>
      <Card index={1}>
        <View>
          <BigFigure testID="money-day-amount" value={day ? formatMoney(day.collected) : '—'} size={36} />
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
                  <View style={styles.barTrack}>
                    <Animated.View
                      entering={enterUp(index)}
                      style={[styles.bar, { height: `${Math.max(6, (bucket.collected / best) * 100)}%` }, active ? styles.barActive : null]}
                    />
                  </View>
                  <Text style={[styles.dayNumber, active ? styles.dayNumberActive : null]}>{Number(bucket.start.slice(8, 10))}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </Card>

      <PressableScale testID="money-latest-rides" accessibilityRole="button" onPress={() => navigation.navigate('RideHistory')}>
        <Card index={2} style={styles.rowCard}>
          <IconTile glyph="↺" tone="neutral" />
          <Text style={styles.rowTitle}>Dernières commandes</Text>
          <Text style={styles.chevron}>›</Text>
        </Card>
      </PressableScale>

      {failed ? (
        <Pressable testID="money-retry" accessibilityRole="button" onPress={load}>
          <Text style={styles.error}>Données indisponibles pour le moment. Toucher pour réessayer.</Text>
        </Pressable>
      ) : null}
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
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  chevron: { color: c.subtle, fontSize: 20, fontWeight: '600' },
  walletHint: { color: c.inkSoft, fontSize: 14 },
  dayLabel: { color: c.ink, fontSize: 16, fontWeight: '600', marginTop: 2 },
  rides: { color: c.muted, fontSize: 14, marginTop: 2 },
  days: { flexDirection: 'row', justifyContent: 'space-between', gap: 6, marginTop: 4 },
  dayButton: { flex: 1, alignItems: 'center', gap: 6 },
  barTrack: { height: 72, width: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '70%', minHeight: 4, borderRadius: 6, backgroundColor: c.border },
  barActive: { backgroundColor: c.brand },
  dayNumber: { color: c.subtle, fontSize: 13, fontWeight: '600' },
  dayNumberActive: { color: c.brandText, fontWeight: '800' },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowTitle: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  error: { color: c.dangerText, textAlign: 'center' },
}));
