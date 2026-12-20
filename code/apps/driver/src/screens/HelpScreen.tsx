import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { FaqList, SupportContactCard } from '@babana/ui';
import { apiClient } from '../auth';
import { makeStyles } from '../theme';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Aide » (HELP, 20 décembre), ouverte depuis le profil : joindre l'agence et les questions
 * fréquentes, tels que le back-office les règle (`GET /support`) -- un numéro ou une réponse se
 * corrige sans nouvelle version de l'app.
 */
type Props = NativeStackScreenProps<DriverParamList, 'Help'>;

type State = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; data: http.SupportResponse };

export function HelpScreen(_props: Props) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'loaded', data: (await apiClient.request('support')) as http.SupportResponse });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.status === 'loading') return <ActivityIndicator style={styles.loading} testID="help-loading" />;
  if (state.status === 'error') {
    return (
      <Pressable testID="help-error" accessibilityRole="button" onPress={load} style={styles.container}>
        <Text style={styles.error}>{t('L’aide n’a pas pu être chargée. Toucher pour réessayer.')}</Text>
      </Pressable>
    );
  }
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="help">
      <SupportContactCard contact={state.data.contact} />
      <FaqList items={state.data.faq} />
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  loading: { paddingVertical: 32 },
  error: { color: c.muted, fontSize: 15, textAlign: 'center', padding: 24 },
}));
