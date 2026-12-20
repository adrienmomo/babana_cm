import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { makeStyles } from '../theme';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button } from '@babana/ui';
import type { http } from '@babana/contracts';
import { fetchActivity, fetchActivityRides } from '../api/cash';
import { ActivityChart, type ActivityView } from '../components/ActivityChart';
import { formatMoney, formatRideDate } from '../format';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * Écran de recette « Ma caisse » (L5-07). **« Recette encaissée », jamais « revenus »** (É6) --
 * vérifié par un test qui recherche « revenus », « gains », « salaire » et « bénéfice » dans les
 * libellés (critère 1).
 *
 * 29 novembre : l'encaisse à remettre a été retirée (le solde prépayé est le seul compte du
 * chauffeur). Plus de « Solde à remettre », de marge avant plafond ni de remise : à leur place,
 * sous le graphique, **la liste des courses réglées de la période affichée** -- jour, semaine ou
 * mois, et la barre choisie. Le serveur pose les bornes de la période (`GET /drivers/me/activity/
 * rides`, D45) : la liste et la barre comptent exactement les mêmes courses, l'app ne calcule
 * aucune date (invariant 3).
 */

type Props = NativeStackScreenProps<DriverParamList, 'Cash'>;

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'loaded'; activity: http.DriverActivityResponse };

type RidesState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'loaded'; rides: http.ActivityRide[]; truncated: boolean };

export function CashScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [period, setPeriod] = useState<http.ActivityRidesQuery | null>(null);
  const [rides, setRides] = useState<RidesState>({ status: 'loading' });
  // La dernière période demandée : une réponse lente d'une période déjà quittée ne doit pas
  // remplacer la liste de celle qu'on regarde.
  const requested = useRef<string | null>(null);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'loaded', activity: await fetchActivity() });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
    // Relu au retour sur l'écran : une course vient peut-être d'être réglée.
    return navigation.addListener('focus', load);
  }, [navigation, load]);

  const loadRides = useCallback(async (query: http.ActivityRidesQuery) => {
    const key = `${query.view}:${query.start}`;
    requested.current = key;
    setRides({ status: 'loading' });
    try {
      const response = await fetchActivityRides(query);
      if (requested.current === key) setRides({ status: 'loaded', rides: response.rides, truncated: response.truncated });
    } catch {
      if (requested.current === key) setRides({ status: 'error' });
    }
  }, []);

  const handleSelect = useCallback((view: ActivityView, bucket: http.ActivityBucket) => {
    setPeriod((current) =>
      current && current.view === view && current.start === bucket.start ? current : { view, start: bucket.start }
    );
  }, []);

  useEffect(() => {
    if (period) loadRides(period);
  }, [period, loadRides]);

  if (state.status === 'loading') {
    return (
      <View style={styles.container} testID="cash-screen">
        <Text testID="cash-loading">{t('Chargement…')}</Text>
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <View style={styles.container} testID="cash-screen">
        <Text style={styles.error} testID="cash-error">
          {t('Impossible de charger votre caisse pour le moment.')}
        </Text>
        <Button label={t('Réessayer')} onPress={load} testID="cash-retry" />
      </View>
    );
  }

  const { activity } = state;
  const today = activity.day[activity.day.length - 1];

  return (
    <ScrollView style={styles.container} testID="cash-screen" contentContainerStyle={styles.content}>
      {/* Le titre « Ma caisse » est déjà dans la barre de navigation : pas de second titre. */}
      <View style={styles.block}>
        <Text style={styles.label}>{t('Recette encaissée aujourd’hui')}</Text>
        <Text style={styles.amount} testID="cash-collected-today">
          {today ? formatMoney(today.collected) : '—'}
        </Text>
      </View>

      <ActivityChart activity={activity} onSelect={handleSelect} />

      <View style={styles.historyBlock} testID="cash-period-rides">
        <Text style={styles.historyTitle}>{t('Courses de la période')}</Text>
        {rides.status === 'loading' ? (
          <ActivityIndicator testID="cash-rides-loading" />
        ) : rides.status === 'error' ? (
          <Pressable testID="cash-rides-retry" accessibilityRole="button" onPress={() => period && loadRides(period)}>
            <Text style={styles.error}>{t('Liste indisponible pour le moment. Toucher pour réessayer.')}</Text>
          </Pressable>
        ) : rides.rides.length === 0 ? (
          <Text style={styles.historyEmpty} testID="cash-rides-empty">
            {t('Aucune course réglée sur cette période.')}
          </Text>
        ) : (
          <>
            {rides.rides.map((ride) => (
              <Animated.View key={ride.id} style={styles.historyRow} testID={`cash-ride-${ride.id}`}>
                <View style={styles.rideText}>
                  <Text style={styles.rideTitle} numberOfLines={1}>
                    {ride.dropoffLabel ?? ride.reference}
                  </Text>
                  <Text style={styles.historyDate}>{formatRideDate(ride.settledAt)}</Text>
                </View>
                <Text style={styles.historyAmount} testID={`cash-ride-amount-${ride.id}`}>
                  {formatMoney(ride.amount)}
                </Text>
              </Animated.View>
            ))}
            {rides.truncated ? (
              <Text style={styles.historyEmpty} testID="cash-rides-truncated">
                {t('Seules les courses les plus récentes de la période sont affichées.')}
              </Text>
            ) : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  // Langage des maquettes Stitch (29 novembre) : fond en retrait, blocs en cartes bordées,
  // intitulés en petites capitales, montants en grand.
  container: {
    flex: 1,
    backgroundColor: c.canvas,
  },
  content: {
    padding: 16,
    gap: 12,
  },
  block: {
    gap: 4,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.brandBorder,
    backgroundColor: c.brandSoft,
  },
  label: {
    color: c.muted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  amount: {
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: c.ink,
  },
  historyBlock: {
    gap: 10,
  },
  historyTitle: {
    color: c.muted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  historyEmpty: {
    color: c.muted,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  rideText: {
    flex: 1,
    gap: 2,
  },
  rideTitle: {
    color: c.ink,
    fontWeight: '600',
  },
  historyDate: {
    color: c.inkSoft,
    fontSize: 13,
  },
  historyAmount: {
    fontSize: 16,
    fontWeight: '800',
    color: c.ink,
  },
  error: {
    color: c.dangerText,
  },
}));
