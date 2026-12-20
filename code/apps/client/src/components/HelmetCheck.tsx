import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { makeStyles } from '@babana/ui';
import { apiClient } from '../auth';
import { t, useLocale } from '@babana/i18n';

/**
 * « Avez-vous un casque ? » au départ de la course (HELMET, 20 décembre) : chaque moto porte un
 * casque passager. « Oui » ferme la question, sans rien envoyer ; « Non » prévient l'agence
 * (signalement `no_helmet` de la course, une fois par course côté serveur) et rappelle au client
 * qu'il peut le réclamer. Un échec d'envoi se dit et se relance.
 */
export function HelmetCheck({ rideId, onDone }: { rideId: string; onDone: () => void }) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<'ask' | 'sending' | 'reported' | 'failed'>('ask');

  async function reportNoHelmet() {
    setState('sending');
    try {
      await apiClient.request('reportRideProblem', { pathParams: { id: rideId }, body: { kind: 'no_helmet' } });
      setState('reported');
    } catch {
      setState('failed');
    }
  }

  if (state === 'reported') {
    return (
      <View style={[styles.card, styles.warning]} testID="helmet-reported">
        <Text style={styles.title}>{t('L’agence est prévenue')}</Text>
        <Text style={styles.text}>{t('Pour votre sécurité, demandez le casque passager au chauffeur : chaque moto en a un.')}</Text>
        <Pressable testID="helmet-close" accessibilityRole="button" onPress={onDone} style={styles.link}>
          <Text style={styles.linkLabel}>{t('Fermer')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.card} testID="helmet-check">
      <Text style={styles.title}>{t('Le chauffeur vous a-t-il remis un casque ?')}</Text>
      {state === 'failed' ? (
        <Text style={styles.error} testID="helmet-failed">
          {t('Votre réponse n’a pas pu être envoyée. Vérifiez votre connexion et réessayez.')}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable testID="helmet-yes" accessibilityRole="button" disabled={state === 'sending'} onPress={onDone} style={[styles.button, styles.yes]}>
          <Text style={styles.yesLabel}>{t('Oui')}</Text>
        </Pressable>
        <Pressable testID="helmet-no" accessibilityRole="button" disabled={state === 'sending'} onPress={reportNoHelmet} style={[styles.button, styles.no]}>
          {state === 'sending' ? <ActivityIndicator /> : <Text style={styles.noLabel}>{t('Non')}</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.brandBorder, backgroundColor: c.brandSoft },
  warning: { borderColor: c.dangerBorder, backgroundColor: c.dangerSoft },
  title: { color: c.ink, fontSize: 16, fontWeight: '800' },
  text: { color: c.inkSoft, fontSize: 14 },
  error: { color: c.dangerText, fontSize: 14 },
  actions: { flexDirection: 'row', gap: 10 },
  button: { flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  yes: { backgroundColor: c.brand, borderColor: c.brand },
  yesLabel: { color: c.onBrand, fontSize: 16, fontWeight: '700' },
  no: { backgroundColor: c.surface, borderColor: c.border },
  noLabel: { color: c.ink, fontSize: 16, fontWeight: '700' },
  link: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' },
  linkLabel: { color: c.dangerText, fontWeight: '700' },
}));
