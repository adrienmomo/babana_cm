import React from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { t, tl, useT } from '@babana/i18n';
import { makeStyles, useTheme } from './theme';

/**
 * Suppression du compte (ACCOUNT-DELETION, 20 décembre) : ce que les deux apps disent avant la
 * demande -- les mêmes listes que la page publique https://babana.dev/suppression-compte, pour
 * qu'aucun écran ne promette autre chose que ce que le serveur fait.
 */
export function deletedData(role: 'client' | 'driver'): readonly string[] {
  return [
    t('Votre profil : nom, numéro de téléphone, photo'),
    // Un passager n'a ni pièces ni selfies (vu sur émulateur : la ligne ne le concernait pas).
    ...(role === 'driver' ? [t('Vos documents et vos selfies')] : []),
    t('Les tracés GPS détaillés de vos courses'),
    t('Vos jetons de notification et vos sessions'),
  ];
}

export const KEPT_DATA: readonly string[] = [
  tl('Les courses et les paiements, sans votre identité, pour la comptabilité et les impôts'),
  tl("Ce qui touche un incident ou un litige en cours, jusqu'à sa clôture"),
];

export function AccountDeletionSummary({ role }: { role: 'client' | 'driver' }) {
  const styles = useStyles();
  const t = useT();
  return (
    <View style={styles.summary} testID="account-deletion-summary">
      <Text style={styles.heading}>{t('Ce qui est supprimé')}</Text>
      {deletedData(role).map((line) => (
        <Text key={line} style={styles.item}>{`•  ${line}`}</Text>
      ))}
      <Text style={[styles.heading, styles.spaced]}>{t('Ce qui est gardé')}</Text>
      {KEPT_DATA.map((line) => (
        <Text key={line} style={styles.item}>{`•  ${t(line)}`}</Text>
      ))}
    </View>
  );
}

/**
 * Fenêtre de confirmation, dans l'app (pas `Alert.alert`, sans effet sur l'export web, D22). Le
 * bouton qui agit est en rouge et dit ce qu'il fait ; « Annuler » ferme.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  busy,
  error,
  onConfirm,
  onCancel,
  testID = 'confirm-dialog',
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const close = () => {
    if (!busy) onCancel();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} testID={`${testID}-backdrop`}>
        {visible ? (
          <Pressable style={styles.card} onPress={() => undefined} testID={testID}>
            <Text style={styles.title}>{title}</Text>
            {message ? <Text style={styles.message}>{message}</Text> : null}
            {error ? (
              <Text style={styles.error} testID={`${testID}-error`}>
                {error}
              </Text>
            ) : null}
            <Pressable
              testID={`${testID}-confirm`}
              accessibilityRole="button"
              disabled={busy}
              onPress={onConfirm}
              style={[styles.action, styles.danger]}
            >
              {busy ? <ActivityIndicator color={colors.dangerText} /> : <Text style={styles.dangerLabel}>{confirmLabel}</Text>}
            </Pressable>
            <Pressable testID={`${testID}-cancel`} accessibilityRole="button" disabled={busy} onPress={close} style={[styles.action, styles.secondary]}>
              <Text style={styles.secondaryLabel}>{t('Annuler')}</Text>
            </Pressable>
          </Pressable>
        ) : null}
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  summary: { gap: 6 },
  heading: { color: c.ink, fontSize: 16, fontWeight: '800' },
  spaced: { marginTop: 10 },
  item: { color: c.inkSoft, fontSize: 15, lineHeight: 21 },
  backdrop: { flex: 1, backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: 340,
    maxWidth: '100%',
    borderRadius: 20,
    backgroundColor: c.surface,
    padding: 20,
    gap: 12,
    elevation: 6,
    shadowColor: c.shadow,
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  title: { color: c.ink, fontSize: 17, fontWeight: '700' },
  message: { color: c.inkSoft, fontSize: 15 },
  error: { color: c.dangerText },
  action: { minHeight: 48, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  danger: { backgroundColor: c.dangerSoft, borderColor: c.dangerBorder },
  dangerLabel: { color: c.dangerText, fontWeight: '700' },
  secondary: { backgroundColor: c.surface, borderColor: c.border },
  secondaryLabel: { color: c.ink, fontWeight: '600' },
}));
