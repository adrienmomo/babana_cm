import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { makeStyles, useTheme } from './theme';
import { t, useLocale } from '@babana/i18n';

/**
 * « Se déconnecter », dernière ligne du profil (20 décembre ; jusque-là seule entrée d'un ⋮ en haut
 * à droite, que personne ne trouvait). Confirmée avant de partir -- une déconnexion par mégarde
 * coûte une nouvelle vérification par SMS. La confirmation est une fenêtre de l'app, pas
 * `Alert.alert`, qui ne fait rien dans l'export web (D22).
 */
export interface SignOutRowProps {
  appName: string;
  /** Déconnecte. Rend un message à afficher si la déconnexion n'a pas eu lieu (refus du serveur),
   * rien sinon -- la garde d'authentification démonte alors l'écran. */
  onSignOut: () => Promise<string | null | void>;
}

type DialogState = { open: false } | { open: true; busy: boolean; error: string | null };

export function SignOutRow({ appName, onSignOut }: SignOutRowProps) {
  const styles = useStyles();
  useLocale();
  const { colors } = useTheme();
  const [dialog, setDialog] = useState<DialogState>({ open: false });

  function close() {
    if (dialog.open && dialog.busy) return;
    setDialog({ open: false });
  }

  async function confirm() {
    setDialog({ open: true, busy: true, error: null });
    let error: string | null = null;
    try {
      error = (await onSignOut()) ?? null;
    } catch {
      error = t('La déconnexion a échoué. Réessayez.');
    }
    // Déconnecté : l'écran (et cette fenêtre) est démonté par la garde d'authentification.
    if (error) setDialog({ open: true, busy: false, error });
  }

  return (
    <>
      <Pressable
        testID="sign-out-row"
        accessibilityRole="button"
        onPress={() => setDialog({ open: true, busy: false, error: null })}
        style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
      >
        <Text style={styles.rowLabel}>{t('Se déconnecter')}</Text>
      </Pressable>

      <Modal visible={dialog.open} transparent animationType="fade" onRequestClose={close}>
        <Pressable testID="sign-out-backdrop" style={styles.backdrop} onPress={close}>
          {dialog.open ? (
            // Un appui dans la fenêtre ne doit pas la refermer.
            <Pressable style={styles.card} onPress={() => undefined}>
              <Text style={styles.question}>{t('Se déconnecter de {appName} ?', { appName })}</Text>
              {dialog.error ? (
                <Text testID="sign-out-error" style={styles.error}>
                  {dialog.error}
                </Text>
              ) : null}
              <View style={styles.actions}>
                <Pressable
                  testID="sign-out-confirm"
                  accessibilityRole="button"
                  disabled={dialog.busy}
                  onPress={confirm}
                  style={[styles.action, styles.actionDanger]}
                >
                  {dialog.busy ? <ActivityIndicator color={colors.dangerText} /> : <Text style={styles.actionDangerLabel}>{t('Se déconnecter')}</Text>}
                </Pressable>
                <Pressable
                  testID="sign-out-cancel"
                  accessibilityRole="button"
                  disabled={dialog.busy}
                  onPress={() => setDialog({ open: false })}
                  style={[styles.action, styles.actionSecondary]}
                >
                  <Text style={styles.actionSecondaryLabel}>{t('Annuler')}</Text>
                </Pressable>
              </View>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  row: {
    minHeight: 56,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.dangerBorder,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: { color: c.dangerText, fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.6 },
  backdrop: { flex: 1, backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: 320,
    maxWidth: '100%',
    borderRadius: 20,
    backgroundColor: c.surface,
    padding: 20,
    gap: 14,
    elevation: 6,
    shadowColor: c.shadow,
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  question: { color: c.ink, fontSize: 17, fontWeight: '700' },
  error: { color: c.dangerText },
  // Empilés pleine largeur : côte à côte, « Se déconnecter » se coupait en deux lignes.
  actions: { gap: 8 },
  action: { minHeight: 48, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  actionSecondary: { backgroundColor: c.surface, borderColor: c.border },
  actionSecondaryLabel: { color: c.ink, fontWeight: '600' },
  actionDanger: { backgroundColor: c.dangerSoft, borderColor: c.dangerBorder },
  actionDangerLabel: { color: c.dangerText, fontWeight: '600' },
}));
