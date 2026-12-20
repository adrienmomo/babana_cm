import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { makeStyles, TextField } from './theme';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * « Signaler un problème » sur une course passée (RIDE-REPORT, 20 décembre), commun aux deux apps :
 * le problème (selon le rôle -- le client perd un objet, le chauffeur en trouve un), quelques mots,
 * l'envoi. L'app fournit l'envoi (`onSubmit`, qui rend un message d'erreur ou rien) et le retour.
 */
export type RideReportRole = 'client' | 'driver';

export const RIDE_REPORT_KINDS: Record<RideReportRole, ReadonlyArray<{ kind: string; label: string }>> = {
  client: [
    { kind: 'lost_item', label: tl('Objet oublié') },
    { kind: 'price', label: tl('Prix contesté') },
    { kind: 'driver_behaviour', label: tl('Comportement du chauffeur') },
    { kind: 'route', label: tl('Trajet ou détour') },
    { kind: 'no_helmet', label: tl('Pas de casque passager') },
    { kind: 'other', label: tl('Autre problème') },
  ],
  driver: [
    { kind: 'found_item', label: tl('Objet trouvé') },
    { kind: 'client_behaviour', label: tl('Comportement du client') },
    { kind: 'payment', label: tl('Paiement non reçu') },
    { kind: 'other', label: tl('Autre problème') },
  ],
};

const NOTE_MAX = 1000;

export function RideReportForm({
  role,
  rideLabel,
  onSubmit,
  onDone,
}: {
  role: RideReportRole;
  /** « 19/12/2026 · 18:12 -- Akwa → Bonapriso », pour que la personne sache de quelle course il s'agit. */
  rideLabel?: string;
  onSubmit: (kind: string, note: string | undefined) => Promise<string | null>;
  onDone: () => void;
}) {
  const styles = useStyles();
  useLocale();
  const [kind, setKind] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function send() {
    if (!kind) return;
    setBusy(true);
    setError(null);
    const failure = await onSubmit(kind, note.trim() || undefined);
    setBusy(false);
    if (failure) setError(failure);
    else setSent(true);
  }

  if (sent) {
    return (
      <View style={[styles.container, styles.done]} testID="ride-report-sent">
        <Text style={styles.doneTitle}>{t('Signalement envoyé')}</Text>
        <Text style={styles.doneText}>{t('L’agence l’examine et vous contactera si nécessaire.')}</Text>
        <Pressable testID="ride-report-back" accessibilityRole="button" onPress={onDone} style={styles.submit}>
          <Text style={styles.submitLabel}>{t('Retour à mes courses')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="ride-report" keyboardShouldPersistTaps="handled">
      {rideLabel ? <Text style={styles.ride}>{rideLabel}</Text> : null}
      <Text style={styles.question}>{t('Quel est le problème ?')}</Text>
      <View style={styles.kinds} accessibilityRole="radiogroup">
        {RIDE_REPORT_KINDS[role].map((option) => {
          const selected = option.kind === kind;
          return (
            <Pressable
              key={option.kind}
              testID={`ride-report-kind-${option.kind}`}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => setKind(option.kind)}
              style={[styles.kind, selected ? styles.kindSelected : null]}
            >
              <Text style={[styles.kindLabel, selected ? styles.kindLabelSelected : null]}>{t(option.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.card}>
        <TextField
          testID="ride-report-note"
          placeholder={t("Quelques mots (facultatif) : ce qui s'est passé")}
          value={note}
          onChangeText={(text) => setNote(text.slice(0, NOTE_MAX))}
          multiline
          style={styles.note}
        />
      </View>
      {error ? (
        <Text style={styles.error} testID="ride-report-error">
          {error}
        </Text>
      ) : null}
      <Pressable
        testID="ride-report-send"
        accessibilityRole="button"
        accessibilityState={{ disabled: !kind || busy }}
        disabled={!kind || busy}
        onPress={send}
        style={[styles.submit, !kind ? styles.submitDisabled : null]}
      >
        {busy ? <ActivityIndicator /> : <Text style={styles.submitLabel}>{t('Envoyer le signalement')}</Text>}
      </Pressable>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  ride: { color: c.muted, fontSize: 14 },
  question: { color: c.ink, fontSize: 17, fontWeight: '800' },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kind: { minHeight: 48, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, justifyContent: 'center' },
  kindSelected: { borderColor: c.brand, backgroundColor: c.brandSoft },
  kindLabel: { color: c.inkSoft, fontSize: 15, fontWeight: '600' },
  kindLabelSelected: { color: c.brandText },
  card: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 14 },
  note: { minHeight: 90, textAlignVertical: 'top', fontSize: 15 },
  error: { color: c.dangerText, textAlign: 'center' },
  submit: { minHeight: 52, borderRadius: 999, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  submitDisabled: { opacity: 0.45 },
  submitLabel: { color: c.onBrand, fontSize: 16, fontWeight: '700' },
  done: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  doneTitle: { color: c.ink, fontSize: 20, fontWeight: '800' },
  doneText: { color: c.inkSoft, fontSize: 15, textAlign: 'center' },
}));
