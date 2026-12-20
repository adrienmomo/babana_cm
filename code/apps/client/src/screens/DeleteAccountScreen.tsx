import React, { useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ApiError } from '@babana/api-client';
import { AccountDeletionSummary, ConfirmDialog, makeStyles } from '@babana/ui';
import { apiClient, signOut } from '../auth';
import { pushRegistrar } from '../push';
import { Card } from '../components/kit';
import type { ClientParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Supprimer mon compte » (ACCOUNT-DELETION, 20 décembre), ouvert depuis les Paramètres -- exigé
 * par Google Play. Ce qui part et ce qui reste, puis une confirmation : le compte est anonymisé
 * tout de suite par le serveur (`POST /me/delete-account`), et l'app se déconnecte. Une course en
 * cours refuse (`ACCOUNT_HAS_ACTIVE_RIDE`).
 */
type Props = NativeStackScreenProps<ClientParamList, 'DeleteAccount'>;

export function DeleteAccountScreen(_props: Props) {
  const styles = useStyles();
  useLocale();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await apiClient.request('deleteMyAccount');
    } catch (cause) {
      setBusy(false);
      setError(
        cause instanceof ApiError && cause.code === 'ACCOUNT_HAS_ACTIVE_RIDE'
          ? t('Une course est en cours : terminez-la ou annulez-la avant de supprimer votre compte.')
          : t("La suppression n'a pas pu être faite. Vérifiez votre connexion et réessayez.")
      );
      return;
    }
    // Le compte n'existe plus : ce téléphone l'oublie (la garde d'authentification ramène à la connexion).
    await pushRegistrar.unregister().catch(() => undefined);
    await signOut();
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="delete-account">
      <Text style={styles.lead}>{t('La suppression de votre compte est définitive. Vous pourrez en créer un nouveau avec le même numéro.')}</Text>
      <Card>
        <AccountDeletionSummary role="client" />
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
        <Text style={styles.buttonLabel}>{t('Supprimer mon compte')}</Text>
      </Pressable>
      <ConfirmDialog
        visible={confirming}
        title={t('Supprimer votre compte ?')}
        message={t('Votre profil, votre numéro et votre photo seront effacés. Cette action ne peut pas être annulée.')}
        confirmLabel={t('Supprimer définitivement')}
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
