import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ApiError } from '@babana/api-client';
import { AccountDeletionSummary, ConfirmDialog } from '@babana/ui';
import type { http } from '@babana/contracts';
import { apiClient, authClient } from '../auth';
import { formatLocalDay } from '../format';
import { makeStyles } from '../theme';
import { Card } from '../components/kit';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Supprimer mon compte » (ACCOUNT-DELETION, 20 décembre), ouvert depuis les Paramètres -- exigé
 * par Google Play. Pour un chauffeur, c'est une **demande** : l'agence récupère la moto, solde le
 * compte, puis le supprime. Une fois faite, l'écran dit sa date au lieu de la reproposer
 * (`deletionRequestedAt`, de la session).
 */
type Props = NativeStackScreenProps<DriverParamList, 'DeleteAccount'>;

export function DeleteAccountScreen(_props: Props) {
  const styles = useStyles();
  useLocale();
  const [requestedAt, setRequestedAt] = useState<string | null>(() => authClient.getUser()?.deletionRequestedAt ?? null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La demande a pu être faite depuis un autre téléphone, ou l'agence l'avoir traitée : relue.
  useEffect(() => {
    let cancelled = false;
    authClient.refreshUser(apiClient).then(
      (state) => {
        if (!cancelled) setRequestedAt(state.user.deletionRequestedAt ?? null);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const response = (await apiClient.request('deleteMyAccount')) as http.DeleteMyAccountResponse;
      setRequestedAt(response.requestedAt);
      setConfirming(false);
      authClient.refreshUser(apiClient).catch(() => undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.code === 'ACCOUNT_HAS_ACTIVE_RIDE'
          ? t('Une course est en cours : terminez-la avant de demander la suppression.')
          : t("La demande n'a pas pu être envoyée. Vérifiez votre connexion et réessayez.")
      );
    } finally {
      setBusy(false);
    }
  }

  if (requestedAt) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="delete-account-requested">
        <Card tone="brand">
          <Text style={styles.title}>{t('Demande envoyée')}</Text>
          <Text style={styles.lead} testID="delete-account-requested-at">
            {t('Vous avez demandé la suppression de votre compte le {date}.', { date: formatLocalDay(requestedAt) })}
          </Text>
          <Text style={styles.lead}>
            {t('L’agence vous contactera pour récupérer la moto et solder votre compte, puis le supprimera. D’ici là, votre compte reste actif.')}
          </Text>
        </Card>
        <Card>
          <AccountDeletionSummary role="driver" />
        </Card>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="delete-account">
      <Text style={styles.lead}>
        {t('Votre demande part à l’agence : elle récupère la moto, solde votre compte, puis le supprime. D’ici là, votre compte reste actif.')}
      </Text>
      <Card>
        <AccountDeletionSummary role="driver" />
      </Card>
      <Pressable
        testID="delete-account-start"
        accessibilityRole="button"
        onPress={() => {
          setError(null);
          setConfirming(true);
        }}
        style={styles.button}
      >
        <Text style={styles.buttonLabel}>{t('Demander la suppression')}</Text>
      </Pressable>
      <ConfirmDialog
        visible={confirming}
        title={t('Demander la suppression de votre compte ?')}
        message={t('Une fois votre compte supprimé par l’agence, vous ne pourrez plus vous connecter à Babana Pro avec ce compte.')}
        confirmLabel={t('Envoyer la demande')}
        busy={busy}
        error={error}
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
        testID="delete-account-confirm"
      />
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  title: { color: c.ink, fontSize: 18, fontWeight: '800' },
  lead: { color: c.ink, fontSize: 16, lineHeight: 22 },
  button: {
    minHeight: 52,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.dangerBorder,
    backgroundColor: c.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: { color: c.dangerText, fontSize: 16, fontWeight: '700' },
}));
