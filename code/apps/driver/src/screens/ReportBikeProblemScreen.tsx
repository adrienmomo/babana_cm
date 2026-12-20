import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ApiError, translateApiError } from '@babana/api-client';
import { SettingsSwitch, TextField } from '@babana/ui';
import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { goOffline } from '../availability';
import { makeStyles, useColors } from '../theme';
import { Card } from '../components/kit';
import { REPORT_KIND_LABELS } from './MyBikeScreen';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Signaler un problème » sur la moto (BIKE-REPORT, 20 décembre) : le type (panne, crevaison,
 * accident, autre), quelques mots, et « Je ne peux plus rouler ». Le gestionnaire de flotte le
 * reçoit dans le back-office. Ne peut plus rouler : l'app passe hors ligne (même chemin que la
 * bascule) -- une course en cours le refuse, et l'écran le dit.
 */
type Props = NativeStackScreenProps<DriverParamList, 'ReportBikeProblem'>;

const KINDS: readonly http.MotorcycleReportKind[] = ['breakdown', 'flat_tyre', 'accident', 'other'];
const NOTE_MAX = 500;

type Outcome = { offlineRefusal: string | null; cannotRide: boolean };

export function ReportBikeProblemScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const colors = useColors();
  const [kind, setKind] = useState<http.MotorcycleReportKind | null>(null);
  const [note, setNote] = useState('');
  const [cannotRide, setCannotRide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Outcome | null>(null);

  async function send() {
    if (!kind) return;
    setBusy(true);
    setError(null);
    try {
      const body: http.ReportMotorcycleProblemRequest = { kind, cannotRide, ...(note.trim() ? { note: note.trim() } : {}) };
      await apiClient.request('reportMotorcycleProblem', { body });
      const offlineRefusal = cannotRide ? await goOffline() : null;
      setSent({ offlineRefusal, cannotRide });
    } catch (cause) {
      setError(cause instanceof ApiError ? translateApiError(cause) : t("Le signalement n'a pas pu être envoyé. Vérifiez votre connexion et réessayez."));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <View style={[styles.container, styles.done]} testID="report-bike-sent">
        <Text style={styles.doneTitle}>{t('Signalement envoyé')}</Text>
        <Text style={styles.doneText}>{t('Le gestionnaire de flotte est prévenu et vous contactera.')}</Text>
        {sent.cannotRide && !sent.offlineRefusal ? <Text style={styles.doneText}>{t('Vous êtes hors ligne : vous ne recevrez plus de courses.')}</Text> : null}
        {sent.offlineRefusal ? (
          <Text style={styles.warning} testID="report-bike-offline-refused">
            {sent.offlineRefusal}
          </Text>
        ) : null}
        <Pressable testID="report-bike-back" accessibilityRole="button" onPress={() => navigation.goBack()} style={styles.submit}>
          <Text style={styles.submitLabel}>{t('Retour à ma moto')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="report-bike" keyboardShouldPersistTaps="handled">
      <Text style={styles.question}>{t('Quel est le problème ?')}</Text>
      <View style={styles.kinds} accessibilityRole="radiogroup">
        {KINDS.map((option) => {
          const selected = option === kind;
          return (
            <Pressable
              key={option}
              testID={`report-bike-kind-${option}`}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => setKind(option)}
              style={[styles.kind, selected ? styles.kindSelected : null]}
            >
              <Text style={[styles.kindLabel, selected ? styles.kindLabelSelected : null]}>{t(REPORT_KIND_LABELS[option])}</Text>
            </Pressable>
          );
        })}
      </View>

      <Card>
        <TextField
          testID="report-bike-note"
          placeholder={t('Quelques mots (facultatif) : ce qui se passe, où vous êtes')}
          value={note}
          onChangeText={(text) => setNote(text.slice(0, NOTE_MAX))}
          multiline
          style={styles.note}
        />
      </Card>

      <Card>
        <SettingsSwitch
          testID="report-bike-cannot-ride"
          label={t('Je ne peux plus rouler')}
          detail={t('Vous passerez hors ligne et ne recevrez plus de courses.')}
          value={cannotRide}
          onValueChange={setCannotRide}
        />
      </Card>

      {error ? (
        <Text style={styles.error} testID="report-bike-error">
          {error}
        </Text>
      ) : null}

      <Pressable
        testID="report-bike-send"
        accessibilityRole="button"
        accessibilityState={{ disabled: !kind || busy }}
        disabled={!kind || busy}
        onPress={send}
        style={[styles.submit, !kind ? styles.submitDisabled : null]}
      >
        {busy ? <ActivityIndicator color={colors.onBrand} /> : <Text style={styles.submitLabel}>{t('Envoyer le signalement')}</Text>}
      </Pressable>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  question: { color: c.ink, fontSize: 17, fontWeight: '800' },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kind: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    justifyContent: 'center',
  },
  kindSelected: { borderColor: c.brand, backgroundColor: c.brandSoft },
  kindLabel: { color: c.inkSoft, fontSize: 16, fontWeight: '600' },
  kindLabelSelected: { color: c.brandText },
  note: { minHeight: 90, textAlignVertical: 'top', fontSize: 15 },
  error: { color: c.dangerText, textAlign: 'center' },
  warning: { color: c.dangerText, textAlign: 'center', fontSize: 15 },
  submit: { minHeight: 52, borderRadius: 999, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  submitDisabled: { opacity: 0.45 },
  submitLabel: { color: c.onBrand, fontSize: 16, fontWeight: '700' },
  done: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  doneTitle: { color: c.ink, fontSize: 20, fontWeight: '800' },
  doneText: { color: c.inkSoft, fontSize: 15, textAlign: 'center' },
}));
