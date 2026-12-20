import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { formatDay, formatLocalDay } from '../format';
import { makeStyles } from '../theme';
import { Card, Chip, type Tone } from '../components/kit';
import type { DriverParamList } from '../navigation/types';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * « Ma moto » (MY-BIKE, 20 décembre ; « Mes véhicules » chez Yango) : la moto de la flotte affectée
 * au chauffeur -- plaque, modèle, gamme, état, assurance -- et « Signaler un problème ». L'état de
 * l'assurance vient du serveur (`insuranceStatus`) : l'app ne compare aucune date (invariant 3).
 * Relue à chaque retour sur l'écran (un signalement vient d'être fait, l'agence a changé la moto).
 */
type Props = NativeStackScreenProps<DriverParamList, 'MyBike'>;

type State = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; data: http.MyMotorcycleResponse };

export const REPORT_KIND_LABELS: Record<http.MotorcycleReportKind, string> = {
  breakdown: tl('Panne'),
  flat_tyre: tl('Crevaison'),
  accident: tl('Accident'),
  other: tl('Autre problème'),
};

const REPORT_STATUS_LABELS: Record<http.MotorcycleReport['status'], string> = {
  open: tl('Envoyé'),
  in_progress: tl('Pris en charge'),
  resolved: tl('Résolu'),
};

const STATE_LABELS: Record<http.MyMotorcycle['state'], string> = {
  available: tl('Disponible'),
  assigned: tl('En service'),
  maintenance: tl('En maintenance'),
  retired: tl('Retirée'),
};

const CLASS_LABELS: Record<http.MyMotorcycle['vehicleClass'], string> = { standard: tl('Standard'), premium: tl('Premium') };

const INSURANCE: Record<http.MyMotorcycle['insuranceStatus'], { label: string; tone: Tone }> = {
  valid: { label: tl('Valide'), tone: 'brand' },
  expiring: { label: tl('Expire bientôt'), tone: 'warning' },
  expired: { label: tl('Expirée'), tone: 'danger' },
  unknown: { label: tl('Non renseignée'), tone: 'neutral' },
};

export function MyBikeScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });

  const load = useCallback(async () => {
    try {
      const data = (await apiClient.request('myMotorcycle')) as http.MyMotorcycleResponse;
      setState({ status: 'loaded', data });
    } catch {
      setState((previous) => (previous.status === 'loaded' ? previous : { status: 'error' }));
    }
  }, []);

  useEffect(() => {
    load();
    return navigation.addListener('focus', () => {
      load();
    });
  }, [load, navigation]);

  if (state.status === 'loading') return <ActivityIndicator style={styles.loading} testID="my-bike-loading" />;
  if (state.status === 'error') {
    return (
      <Pressable testID="my-bike-error" accessibilityRole="button" onPress={load} style={styles.container}>
        <Card style={styles.margin}>
          <Text style={styles.muted}>{t('Informations indisponibles pour le moment. Toucher pour réessayer.')}</Text>
        </Card>
      </Pressable>
    );
  }

  const { motorcycle, reports } = state.data;
  if (!motorcycle) {
    return (
      <View style={[styles.container, styles.empty]} testID="my-bike-none">
        <Text style={styles.emptyTitle}>{t('Aucune moto ne vous est affectée')}</Text>
        <Text style={styles.muted}>{t('Contactez l’agence pour qu’une moto vous soit attribuée.')}</Text>
      </View>
    );
  }

  const insurance = INSURANCE[motorcycle.insuranceStatus];
  const model = [motorcycle.brand, motorcycle.model, motorcycle.year ? String(motorcycle.year) : null].filter(Boolean).join(' · ');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="my-bike">
      <Card tone="brand" style={styles.hero}>
        <View style={styles.plate} testID="my-bike-plate">
          <Text style={styles.plateText}>{motorcycle.licensePlate}</Text>
        </View>
        {model ? <Text style={styles.model}>{model}</Text> : null}
        <View style={styles.chips}>
          <Chip label={t(CLASS_LABELS[motorcycle.vehicleClass])} tone="neutral" />
          <Chip label={t(STATE_LABELS[motorcycle.state])} tone={motorcycle.state === 'maintenance' ? 'warning' : 'brand'} />
        </View>
      </Card>

      <Card>
        <Text style={styles.sectionTitle}>{t('Assurance')}</Text>
        <View style={styles.line}>
          <Text style={styles.label}>{t('État')}</Text>
          <Chip label={t(insurance.label)} tone={insurance.tone} />
        </View>
        {motorcycle.insurer ? (
          <View style={styles.line}>
            <Text style={styles.label}>{t('Assureur')}</Text>
            <Text style={styles.value}>{motorcycle.insurer}</Text>
          </View>
        ) : null}
        {motorcycle.insuranceExpiresOn ? (
          <View style={styles.line}>
            <Text style={styles.label}>{t('Expire le')}</Text>
            <Text style={styles.value} testID="my-bike-insurance-expires">
              {formatDay(motorcycle.insuranceExpiresOn)}
            </Text>
          </View>
        ) : null}
      </Card>

      <Pressable testID="my-bike-report" accessibilityRole="button" onPress={() => navigation.navigate('ReportBikeProblem')} style={styles.reportButton}>
        <Text style={styles.reportLabel}>{t('Signaler un problème')}</Text>
      </Pressable>

      {reports.length > 0 ? (
        <Card>
          <Text style={styles.sectionTitle}>{t('Derniers signalements')}</Text>
          {reports.map((report) => (
            <View key={report.id} style={styles.line} testID={`my-bike-report-${report.id}`}>
              <View style={styles.reportText}>
                <Text style={styles.value}>{t(REPORT_KIND_LABELS[report.kind])}</Text>
                <Text style={styles.muted}>{formatLocalDay(report.createdAt)}</Text>
              </View>
              <Chip label={t(REPORT_STATUS_LABELS[report.status])} tone={report.status === 'resolved' ? 'brand' : 'warning'} />
            </View>
          ))}
        </Card>
      ) : null}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  margin: { margin: 16 },
  loading: { paddingVertical: 32 },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  emptyTitle: { color: c.ink, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  hero: { alignItems: 'center', gap: 10, paddingVertical: 22 },
  plate: { borderWidth: 2, borderColor: c.ink, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 6, backgroundColor: c.surface },
  plateText: { color: c.ink, fontSize: 26, fontWeight: '900', letterSpacing: 2 },
  model: { color: c.inkSoft, fontSize: 16, fontWeight: '600' },
  chips: { flexDirection: 'row', gap: 8 },
  sectionTitle: { color: c.ink, fontSize: 16, fontWeight: '800', marginBottom: 4 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, gap: 12 },
  label: { color: c.muted, fontSize: 15 },
  value: { color: c.ink, fontSize: 15, fontWeight: '700' },
  muted: { color: c.muted, fontSize: 14, textAlign: 'center' },
  reportText: { gap: 2, alignItems: 'flex-start' },
  reportButton: {
    minHeight: 52,
    borderRadius: 999,
    backgroundColor: c.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportLabel: { color: c.onBrand, fontSize: 16, fontWeight: '700' },
}));
