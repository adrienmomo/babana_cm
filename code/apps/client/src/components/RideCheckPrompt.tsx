import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { realtime } from '@babana/contracts';
import { makeStyles } from '@babana/ui';
import { raiseIncidentAlert } from '../incidentAlert';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * « Tout va bien ? » (RIDE-CHECK, 20 décembre) : le service temps réel a vu un arrêt prolongé ou un
 * détour. « Tout va bien » le lui dit ; « J'ai besoin d'aide » alerte l'agence comme le bouton
 * Urgence. Sans réponse, l'agence est alertée par le serveur à l'échéance : l'app n'en décide pas.
 */
const REASON_LINES: Record<realtime.RideCheckMessage['payload']['reason'], string> = {
  long_stop: tl('La moto est arrêtée depuis un moment.'),
  detour: tl('Le trajet s’éloigne de votre destination.'),
};

export function RideCheckPrompt({
  check,
  onAnswer,
  onDone,
}: {
  check: realtime.RideCheckMessage['payload'];
  /** Envoie `ride.check.answer` au service temps réel. */
  onAnswer: (safe: boolean) => void;
  onDone: () => void;
}) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<'ask' | 'sending' | 'sent' | 'queued' | 'error'>('ask');
  const [error, setError] = useState<string | null>(null);

  async function askForHelp() {
    onAnswer(false);
    setState('sending');
    const outcome = await raiseIncidentAlert(check.rideId);
    if (outcome.status === 'error') {
      setError(outcome.message);
      setState('error');
    } else {
      setState(outcome.status);
    }
  }

  if (state === 'sent' || state === 'queued') {
    return (
      <View style={[styles.card, styles.alert]} testID="ride-check-alerted">
        <Text style={styles.title}>{state === 'sent' ? t('L’agence est alertée') : t('Alerte en file -- envoi dès que possible')}</Text>
        <Text style={styles.text}>{t('Elle voit votre course et votre position. Gardez votre téléphone avec vous.')}</Text>
        <Pressable testID="ride-check-close" accessibilityRole="button" onPress={onDone} style={styles.link}>
          <Text style={styles.linkLabel}>{t('Fermer')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.card, styles.alert]} testID="ride-check">
      <Text style={styles.title}>{check.question}</Text>
      <Text style={styles.text}>{t(REASON_LINES[check.reason])}</Text>
      {error ? (
        <Text style={styles.error} testID="ride-check-error">
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          testID="ride-check-safe"
          accessibilityRole="button"
          disabled={state === 'sending'}
          onPress={() => {
            onAnswer(true);
            onDone();
          }}
          style={[styles.button, styles.safe]}
        >
          <Text style={styles.safeLabel}>{t('Tout va bien')}</Text>
        </Pressable>
        <Pressable testID="ride-check-help" accessibilityRole="button" disabled={state === 'sending'} onPress={askForHelp} style={[styles.button, styles.help]}>
          {state === 'sending' ? <ActivityIndicator /> : <Text style={styles.helpLabel}>{t('J’ai besoin d’aide')}</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1 },
  alert: { borderColor: c.dangerBorder, backgroundColor: c.dangerSoft },
  title: { color: c.ink, fontSize: 16, fontWeight: '800' },
  text: { color: c.inkSoft, fontSize: 14 },
  error: { color: c.dangerText, fontSize: 14 },
  actions: { flexDirection: 'row', gap: 10 },
  button: { flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', borderWidth: 1, paddingHorizontal: 8 },
  safe: { backgroundColor: c.brand, borderColor: c.brand },
  safeLabel: { color: c.onBrand, fontSize: 15, fontWeight: '700' },
  help: { backgroundColor: c.surface, borderColor: c.dangerBorder },
  helpLabel: { color: c.dangerText, fontSize: 15, fontWeight: '700' },
  link: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' },
  linkLabel: { color: c.dangerText, fontWeight: '700' },
}));
