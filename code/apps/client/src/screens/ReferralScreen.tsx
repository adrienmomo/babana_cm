import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button, TextField, makeStyles, IconTile } from '@babana/ui';
import type { http } from '@babana/contracts';
import { ApiError, translateApiError } from '@babana/api-client';
import { applyReferralCode, fetchClientReferral } from '../referral';
import { clearPendingReferralCode, pendingReferralCode } from '../referralLink';
import type { ClientParamList } from '../navigation/types';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * Code de parrainage (28 novembre) : le client indique le chauffeur qui lui a fait découvrir
 * Babana. Ouvert depuis le profil, depuis l'invitation de l'accueil, ou pré-rempli par le lien du
 * QR code (export web). Rien n'est décidé ici (invariant 3) : le serveur dit si un code peut
 * encore être saisi, et refuse ce qui ne va pas.
 */
type Props = NativeStackScreenProps<ClientParamList, 'Referral'>;

type State =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'loaded'; referral: http.ClientReferralResponse };

const NETWORK_ERROR = tl('Connexion impossible. Vérifiez votre réseau et réessayez.');

function formatDeadline(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function ReferralScreen({ route }: Props) {
  const styles = useStyles();
  useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [code, setCode] = useState(() => route.params?.code ?? pendingReferralCode() ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'loaded', referral: await fetchClientReferral() });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const referral = await applyReferralCode(code.trim());
      clearPendingReferralCode();
      setState({ status: 'loaded', referral });
    } catch (cause) {
      setError(cause instanceof ApiError ? translateApiError(cause) : t(NETWORK_ERROR));
    } finally {
      setBusy(false);
    }
  }, [code]);

  if (state.status === 'loading') {
    return (
      <View style={styles.centered}>
        <ActivityIndicator />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <Pressable testID="referral-error" accessibilityRole="button" onPress={load} style={styles.centered}>
        <Text style={styles.muted}>{t('Parrainage indisponible pour le moment. Toucher pour réessayer.')}</Text>
      </Pressable>
    );
  }

  const { referral } = state;
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {referral.sponsor ? (
        <View testID="referral-linked" style={styles.card}>
          <IconTile glyph="✓" tone="brand" size={56} />
          <Text style={styles.title}>
            {referral.sponsor.firstName ? t('Parrainé par {name}', { name: referral.sponsor.firstName }) : t('Votre parrain est enregistré')}
          </Text>
          <Text style={[styles.body, styles.centeredText]}>{t("Merci d'avoir rejoint Babana grâce à votre chauffeur.")}</Text>
        </View>
      ) : referral.canEnterCode ? (
        <View testID="referral-form" style={[styles.form, styles.formCard]}>
          <Text style={styles.title}>{t('Un chauffeur vous a fait découvrir Babana ?')}</Text>
          <Text style={styles.body}>
            {t('Saisissez son code de parrainage. Il le retrouve dans son application, sous son QR code.')}
          </Text>
          <TextField
            testID="referral-code-input"
            value={code}
            onChangeText={(text) => setCode(text.toUpperCase())}
            placeholder={t('Ex. K7M2QX')}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={12}
            style={styles.input}
          />
          {error ? (
            <Text testID="referral-code-error" style={styles.error}>
              {error}
            </Text>
          ) : null}
          {busy ? (
            <ActivityIndicator />
          ) : (
            <Button testID="referral-submit" label={t('Valider le code')} onPress={submit} disabled={!code.trim()} />
          )}
          {referral.enterCodeUntil ? (
            <Text style={styles.muted}>{t("Possible jusqu'au {date}.", { date: formatDeadline(referral.enterCodeUntil) })}</Text>
          ) : null}
        </View>
      ) : (
        <View testID="referral-closed" style={styles.card}>
          <Text style={styles.body}>
            {t(
              "Le code de parrainage ne peut être ajouté que dans les jours qui suivent l'inscription, avant la première course."
            )}
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  // Langage des maquettes Stitch (29 novembre) : cartes bordées, tuile de validation.
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 40 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: c.canvas },
  form: { gap: 14 },
  formCard: { padding: 20, borderRadius: 20, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  card: { alignItems: 'center', gap: 12, padding: 24, borderRadius: 20, borderWidth: 1, borderColor: c.brandBorder, backgroundColor: c.brandSoft },
  title: { color: c.ink, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  body: { color: c.inkSoft, fontSize: 16, lineHeight: 22 },
  muted: { color: c.muted, fontSize: 14, textAlign: 'center' },
  centeredText: { textAlign: 'center' },
  input: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: c.borderStrong,
    borderRadius: 16,
    paddingHorizontal: 16,
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: 4,
    textAlign: 'center',
    backgroundColor: c.surfaceMuted,
  },
  error: { color: c.dangerText, fontSize: 15 },
}));
