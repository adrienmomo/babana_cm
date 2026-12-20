import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { http } from '@babana/contracts';
import { makeStyles, radius } from '../theme';
import { formatMoney } from '../format';
import { monthLong, monthShort, weekdayShort } from '../calendar';
import { plural, t, tl, useLocale } from '@babana/i18n';

/**
 * Activité du chauffeur en barres (écran « Ma caisse ») : recette encaissée par jour, semaine ou
 * mois -- sept barres, la période en cours à droite. **« Recette encaissée », jamais « revenus »**
 * (É6, même règle que CashScreen).
 *
 * Les trois vues arrivent dans une seule réponse (`GET /drivers/me/activity`) : basculer ne coûte
 * aucun appel. Rien n'est calculé ici hors de la mise à l'échelle des barres (hauteur relative à la
 * plus haute) et des libellés de date -- les montants et les nombres de courses sont ceux d'Odoo.
 *
 * Barres en simples `View` : pas de bibliothèque de graphiques pour sept rectangles.
 */

export type ActivityView = 'day' | 'week' | 'month';

const VIEWS: ReadonlyArray<{ key: ActivityView; label: string }> = [
  { key: 'day', label: tl('Jour') },
  { key: 'week', label: tl('Semaine') },
  { key: 'month', label: tl('Mois') },
];

const CHART_HEIGHT = 120;
// Une barre vide reste visible : « rien encaissé » se voit, au lieu d'un trou dans l'axe.
const EMPTY_BAR_HEIGHT = 2;

/** 'AAAA-MM-JJ' en date LOCALE -- `new Date('2026-10-26')` serait minuit UTC, la veille ailleurs. */
function localDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

function twoDigits(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function barLabel(view: ActivityView, start: string, isCurrent: boolean): string {
  const date = localDate(start);
  if (view === 'day') return isCurrent ? t('Auj.') : weekdayShort(date);
  if (view === 'week') return `${twoDigits(date.getDate())}/${twoDigits(date.getMonth() + 1)}`;
  return monthShort(date);
}

export function periodTitle(view: ActivityView, start: string, isCurrent: boolean): string {
  const date = localDate(start);
  if (view === 'day') {
    if (isCurrent) return t('Aujourd’hui');
    return `${weekdayShort(date)} ${date.getDate()} ${monthLong(date)}`;
  }
  if (view === 'week') {
    return isCurrent ? t('Cette semaine') : t('Semaine du {day}', { day: `${date.getDate()} ${monthLong(date)}` });
  }
  return isCurrent ? t('Ce mois-ci') : `${monthLong(date)} ${date.getFullYear()}`;
}

function ridesLabel(rides: number): string {
  return plural(rides, '{count} course', '{count} courses');
}

export interface ActivityChartProps {
  activity: http.DriverActivityResponse;
  /** La période affichée (vue et barre choisies) : « Ma caisse » liste ses courses dessous
   * (29 novembre). Appelée au montage puis à chaque changement de vue ou de barre. */
  onSelect?: (view: ActivityView, bucket: http.ActivityBucket) => void;
}

export function ActivityChart({ activity, onSelect }: ActivityChartProps) {
  const styles = useStyles();
  useLocale();
  const [view, setView] = useState<ActivityView>('day');
  const buckets = activity[view];
  const [selected, setSelected] = useState(buckets.length - 1);

  // Changer de vue ramène à la période en cours, la plus utile.
  useEffect(() => {
    setSelected(activity[view].length - 1);
  }, [view, activity]);

  const highest = Math.max(0, ...buckets.map((bucket) => bucket.collected));
  const current = buckets[selected];

  useEffect(() => {
    if (current) onSelect?.(view, current);
  }, [view, current, onSelect]);

  return (
    <View style={styles.card} testID="activity-chart">
      <Text style={styles.title}>{t('Activité')}</Text>

      <View style={styles.switcher} accessibilityRole="tablist">
        {VIEWS.map(({ key, label }) => (
          <Pressable
            key={key}
            testID={`activity-view-${key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: key === view }}
            onPress={() => setView(key)}
            style={[styles.switch, key === view && styles.switchActive]}
          >
            <Text style={[styles.switchText, key === view && styles.switchTextActive]}>{t(label)}</Text>
          </Pressable>
        ))}
      </View>

      {current ? (
        <View style={styles.summary} testID="activity-summary">
          <Text style={styles.summaryPeriod}>{periodTitle(view, current.start, selected === buckets.length - 1)}</Text>
          <Text style={styles.summaryAmount} testID="activity-selected-amount">
            {formatMoney(current.collected)}
          </Text>
          <Text style={styles.summaryRides} testID="activity-selected-rides">
            {t('Recette encaissée · {rides}', { rides: ridesLabel(current.rides) })}
          </Text>
        </View>
      ) : null}

      <View style={styles.chart}>
        {buckets.map((bucket, index) => {
          const isCurrent = index === buckets.length - 1;
          const height =
            highest > 0 && bucket.collected > 0
              ? Math.max(EMPTY_BAR_HEIGHT, Math.round((bucket.collected / highest) * CHART_HEIGHT))
              : EMPTY_BAR_HEIGHT;
          return (
            <Pressable
              key={bucket.start}
              testID={`activity-bar-${index}`}
              accessibilityLabel={`${periodTitle(view, bucket.start, isCurrent)} : ${formatMoney(bucket.collected)}, ${ridesLabel(bucket.rides)}`}
              onPress={() => setSelected(index)}
              style={styles.column}
            >
              <View style={styles.barTrack}>
                <View
                  testID={`activity-bar-fill-${index}`}
                  style={[
                    styles.bar,
                    { height },
                    index === selected ? styles.barSelected : null,
                  ]}
                />
              </View>
              <Text style={[styles.barLabel, index === selected && styles.barLabelSelected]} numberOfLines={1}>
                {barLabel(view, bucket.start, isCurrent)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    gap: 12,
    padding: 16,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: c.ink,
  },
  switcher: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.pill,
    backgroundColor: c.canvas,
  },
  switch: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: radius.pill,
    alignItems: 'center',
  },
  switchActive: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.brandBorder,
  },
  switchText: {
    color: c.muted,
    fontWeight: '600',
  },
  switchTextActive: {
    color: c.brandText,
  },
  summary: {
    gap: 2,
  },
  summaryPeriod: {
    color: c.muted,
    fontSize: 13,
  },
  summaryAmount: {
    fontSize: 22,
    fontWeight: '800',
    color: c.ink,
  },
  summaryRides: {
    color: c.muted,
    fontSize: 12,
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  column: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  barTrack: {
    height: CHART_HEIGHT,
    width: '100%',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '100%',
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    backgroundColor: c.brandBorder,
  },
  barSelected: {
    backgroundColor: c.brand,
  },
  barLabel: {
    fontSize: 11,
    color: c.muted,
  },
  barLabelSelected: {
    color: c.brandText,
    fontWeight: '700',
  },
}));
