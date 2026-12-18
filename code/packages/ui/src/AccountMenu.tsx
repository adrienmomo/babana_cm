import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { makeStyles, useTheme } from './theme';

/**
 * Le ⋮ de l'écran de profil, en haut à droite : aujourd'hui une seule entrée, « Se déconnecter »,
 * confirmée avant de partir -- une déconnexion par mégarde coûte une nouvelle vérification par
 * SMS. La confirmation est dans le menu lui-même, pas dans `Alert.alert`, qui ne fait rien dans
 * l'export web (D22).
 */
export interface AccountMenuProps {
  appName: string;
  /** Déconnecte. Rend un message à afficher si la déconnexion n'a pas eu lieu (refus du serveur),
   * rien sinon -- la garde d'authentification démonte alors l'écran. */
  onSignOut: () => Promise<string | null | void>;
}

type MenuState = { open: false } | { open: true; confirming: boolean; busy: boolean; error: string | null };

export function AccountMenu({ appName, onSignOut }: AccountMenuProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [menu, setMenu] = useState<MenuState>({ open: false });

  function close() {
    if (menu.open && menu.busy) return;
    setMenu({ open: false });
  }

  async function confirmSignOut() {
    setMenu({ open: true, confirming: true, busy: true, error: null });
    let error: string | null = null;
    try {
      error = (await onSignOut()) ?? null;
    } catch {
      error = 'La déconnexion a échoué. Réessayez.';
    }
    // Déconnecté : l'écran (et ce menu) est démonté par la garde d'authentification.
    if (error) setMenu({ open: true, confirming: true, busy: false, error });
  }

  return (
    <>
      <Pressable
        testID="account-menu-button"
        accessibilityRole="button"
        accessibilityLabel="Plus d’options"
        hitSlop={8}
        onPress={() => setMenu({ open: true, confirming: false, busy: false, error: null })}
        style={({ pressed }) => [styles.kebab, pressed ? styles.pressed : null]}
      >
        <View style={styles.dot} />
        <View style={styles.dot} />
        <View style={styles.dot} />
      </Pressable>

      <Modal visible={menu.open} transparent animationType="fade" onRequestClose={close}>
        <Pressable testID="account-menu-backdrop" style={styles.backdrop} onPress={close}>
          {/* Edge-to-edge (18 décembre) : la fenêtre du Modal commence sous la barre d'état ; le menu
              se place sous elle, sous l'en-tête. */}
          <SafeAreaView edges={['top', 'left', 'right']} style={styles.anchor} pointerEvents="box-none">
          {menu.open ? (
            // Un appui dans la carte ne doit pas refermer le menu.
            <Pressable style={styles.card} onPress={() => undefined}>
              {menu.confirming ? (
                <View style={styles.confirm}>
                  <Text style={styles.question}>{`Se déconnecter de ${appName} ?`}</Text>
                  {menu.error ? (
                    <Text testID="account-menu-error" style={styles.error}>
                      {menu.error}
                    </Text>
                  ) : null}
                  <View style={styles.actions}>
                    <Pressable
                      testID="account-menu-confirm-sign-out"
                      accessibilityRole="button"
                      disabled={menu.busy}
                      onPress={confirmSignOut}
                      style={[styles.action, styles.actionDanger]}
                    >
                      {menu.busy ? (
                        <ActivityIndicator color={colors.dangerText} />
                      ) : (
                        <Text style={styles.actionDangerLabel}>Se déconnecter</Text>
                      )}
                    </Pressable>
                    <Pressable
                      testID="account-menu-cancel"
                      accessibilityRole="button"
                      disabled={menu.busy}
                      onPress={() => setMenu({ open: false })}
                      style={[styles.action, styles.actionSecondary]}
                    >
                      <Text style={styles.actionSecondaryLabel}>Annuler</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable
                  testID="account-menu-sign-out"
                  accessibilityRole="button"
                  onPress={() => setMenu({ open: true, confirming: true, busy: false, error: null })}
                  style={({ pressed }) => [styles.item, pressed ? styles.pressed : null]}
                >
                  <Text style={styles.itemDanger}>Se déconnecter</Text>
                </Pressable>
              )}
            </Pressable>
          ) : null}
          </SafeAreaView>
        </Pressable>
      </Modal>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  kebab: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: c.ink,
  },
  pressed: {
    opacity: 0.6,
  },
  backdrop: {
    flex: 1,
    backgroundColor: c.overlay,
  },
  anchor: {
    flex: 1,
    alignItems: 'flex-end',
    paddingTop: 56,
    paddingHorizontal: 12,
  },
  card: {
    width: 280,
    maxWidth: '100%',
    borderRadius: 16,
    backgroundColor: c.surface,
    paddingVertical: 4,
    elevation: 6,
    shadowColor: c.shadow,
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  item: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  itemDanger: {
    color: c.dangerText,
    fontSize: 16,
    fontWeight: '600',
  },
  confirm: {
    padding: 16,
    gap: 12,
  },
  question: {
    color: c.ink,
    fontSize: 16,
    fontWeight: '600',
  },
  error: {
    color: c.dangerText,
  },
  // Empilés pleine largeur : côte à côte, « Se déconnecter » se coupait en deux lignes.
  actions: {
    gap: 8,
  },
  action: {
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  actionSecondary: {
    backgroundColor: c.surface,
    borderColor: c.border,
  },
  actionSecondaryLabel: {
    color: c.ink,
    fontWeight: '600',
  },
  actionDanger: {
    backgroundColor: c.dangerSoft,
    borderColor: c.dangerBorder,
  },
  actionDangerLabel: {
    color: c.dangerText,
    fontWeight: '600',
  },
}));
