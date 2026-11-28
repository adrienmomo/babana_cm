import React, { useState } from 'react';
import { Linking, Modal, Pressable, Text, View } from 'react-native';
import { POLICE_PHONE_NUMBER } from '../../config';
import { makeStyles, radius, shadow } from '../theme';
import { EmergencyButton } from './EmergencyButton';

/**
 * Centre de sécurité (28 novembre) : un bouton rond en bas à droite de la carte, au repos comme en
 * course, qui ouvre une feuille du bas -- appeler la police (117), et pendant une course, alerter
 * la supervision Babana (`EmergencyButton`, L8-04 : toujours un appui maintenu, jamais un simple
 * toucher qui partirait dans une poche).
 *
 * Le numéro appelé est un réglage (`BABANA_POLICE_PHONE_NUMBER`, invariant 5) ; l'appel passe par
 * le composeur du téléphone -- le chauffeur voit le numéro avant de lancer l'appel.
 */
export const SECURITY_BUTTON_SIZE = 52;

export interface SecurityCenterProps {
  /** Course en cours : ajoute « Alerter Babana ». `null` au repos. */
  rideId: string | null;
  getPosition: () => Promise<{ latitude: number; longitude: number } | null>;
}

export function SecurityCenter({ rideId, getPosition }: SecurityCenterProps) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);

  function callPolice() {
    setOpen(false);
    Linking.openURL(`tel:${POLICE_PHONE_NUMBER}`).catch(() => undefined);
  }

  return (
    <>
      <Pressable
        testID="security-button"
        accessibilityRole="button"
        accessibilityLabel="Centre de sécurité"
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
      >
        <Text style={styles.buttonLabel}>SOS</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable testID="security-backdrop" style={styles.backdrop} onPress={() => setOpen(false)}>
          {/* Un appui dans la feuille ne la referme pas. */}
          <Pressable style={styles.sheet} testID="security-sheet" onPress={() => undefined}>
            <View style={styles.header}>
              <Text style={styles.title}>Centre de sécurité</Text>
              <Pressable
                testID="security-close"
                accessibilityRole="button"
                accessibilityLabel="Fermer"
                hitSlop={10}
                onPress={() => setOpen(false)}
              >
                <Text style={styles.close}>✕</Text>
              </Pressable>
            </View>

            <Pressable
              testID="security-call-police"
              accessibilityRole="button"
              onPress={callPolice}
              style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{`Appeler le ${POLICE_PHONE_NUMBER}`}</Text>
                <Text style={styles.rowSubtitle}>Contactez la police</Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>

            {rideId ? (
              <View style={styles.row} testID="security-alert-babana">
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>Alerter Babana</Text>
                  <Text style={styles.rowSubtitle}>Maintenez le bouton : la supervision reçoit votre position</Text>
                </View>
                <EmergencyButton rideId={rideId} getPosition={getPosition} />
              </View>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  button: {
    width: SECURITY_BUTTON_SIZE,
    height: SECURITY_BUTTON_SIZE,
    borderRadius: SECURITY_BUTTON_SIZE / 2,
    backgroundColor: c.surface,
    borderWidth: 2,
    borderColor: c.danger,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  buttonPressed: { backgroundColor: c.dangerSoft },
  buttonLabel: { color: c.dangerText, fontSize: 14, fontWeight: '800', letterSpacing: 0.5 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.overlay },
  sheet: {
    backgroundColor: c.surface,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
    gap: 4,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { color: c.ink, fontSize: 22, fontWeight: '700' },
  close: { color: c.muted, fontSize: 20, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderRadius: 12 },
  rowPressed: { backgroundColor: c.surfaceMuted },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: c.ink, fontSize: 17, fontWeight: '600' },
  rowSubtitle: { color: c.muted, fontSize: 14 },
  chevron: { color: c.subtle, fontSize: 22 },
}));
