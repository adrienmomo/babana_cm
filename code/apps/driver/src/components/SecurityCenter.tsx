import React, { useEffect, useState } from 'react';
import { Image, Linking, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { POLICE_PHONE_NUMBER } from '../../config';
import { makeStyles, radius, shadow } from '../theme';
import { EmergencyButton } from './EmergencyButton';
import { t, tl, useLocale } from '@babana/i18n';
import {
  flushAudioQueue,
  getRecordingState,
  isAudioRecordingAvailable,
  startRecording,
  stopRecording,
  subscribeRecording,
  type RecordingState,
} from '../audioRecording';

/**
 * Centre de sécurité (28 novembre) : un bouton rond en bas à droite de la carte, au repos comme en
 * course, qui ouvre une feuille du bas -- appeler la police (117), et pendant une course, alerter
 * la supervision Babana (`EmergencyButton`, L8-04 : toujours un appui maintenu, jamais un simple
 * toucher qui partirait dans une poche).
 *
 * « Conflit » lance un enregistrement audio (Android), envoyé au back-office à l'arrêt
 * (`audioRecording.ts`) ; pendant l'enregistrement, le bouton passe au rouge (« REC »). Au repos, il
 * montre un bouclier.
 *
 * Le numéro appelé est un réglage (`BABANA_POLICE_PHONE_NUMBER`, invariant 5) ; l'appel passe par
 * le composeur du téléphone -- le chauffeur voit le numéro avant de lancer l'appel.
 */
export const SECURITY_BUTTON_SIZE = 52;

// Bouclier et point d'exclamation (dessin de l'app, 28 novembre) : masque teinté par le thème.
const SHIELD_ICON = require('../assets/shield.png');

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes < 10 ? '0' : ''}${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

const OUTCOME_TEXT: Record<'sent' | 'queued' | 'denied' | 'failed', string> = {
  sent: tl('Dernier enregistrement envoyé à Babana'),
  queued: tl('Dernier enregistrement en attente du réseau'),
  denied: tl('Micro refusé : autorisez-le dans les réglages du téléphone'),
  failed: tl("L'enregistrement n'a pas pu se faire"),
};

export interface SecurityCenterProps {
  /** Course en cours : ajoute « Alerter Babana ». `null` au repos. */
  rideId: string | null;
  getPosition: () => Promise<{ latitude: number; longitude: number } | null>;
}

export function SecurityCenter({ rideId, getPosition }: SecurityCenterProps) {
  const styles = useStyles();
  useLocale();
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState<RecordingState>(getRecordingState);
  const [, tick] = useState(0);
  const audioAvailable = isAudioRecordingAvailable();

  useEffect(() => {
    const unsubscribe = subscribeRecording(setRecording);
    // Ce qui attend encore depuis une coupure repart dès qu'un bouton de sécurité est à l'écran.
    if (audioAvailable) flushAudioQueue().catch(() => undefined);
    return unsubscribe;
  }, [audioAvailable]);

  // Le compteur avance chaque seconde, seulement pendant l'enregistrement.
  useEffect(() => {
    if (recording.status !== 'recording') return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [recording.status]);

  function toggleRecording() {
    if (recording.status === 'recording') {
      stopRecording().catch(() => undefined);
    } else {
      setOpen(false);
      startRecording(rideId).catch(() => undefined);
    }
  }

  function callPolice() {
    setOpen(false);
    Linking.openURL(`tel:${POLICE_PHONE_NUMBER}`).catch(() => undefined);
  }

  return (
    <>
      <Pressable
        testID="security-button"
        accessibilityRole="button"
        accessibilityLabel={recording.status === 'recording' ? t('Centre de sécurité -- enregistrement en cours') : t('Centre de sécurité')}
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.button,
          recording.status === 'recording' ? styles.buttonRecording : null,
          pressed ? styles.buttonPressed : null,
        ]}
      >
        {recording.status === 'recording' ? (
          <Text style={[styles.buttonLabel, styles.buttonLabelRecording]} testID="security-button-label">
            REC
          </Text>
        ) : (
          <Image source={SHIELD_ICON} style={styles.buttonIcon} testID="security-button-icon" accessibilityIgnoresInvertColors />
        )}
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable testID="security-backdrop" style={styles.backdrop} onPress={() => setOpen(false)}>
          {/* Un appui dans la feuille ne la referme pas. Edge-to-edge (18 décembre) : elle s'arrête
              au-dessus de la barre de navigation. */}
          <SafeAreaView edges={['bottom']} style={styles.sheetArea}>
          <Pressable style={styles.sheet} testID="security-sheet" onPress={() => undefined}>
            <View style={styles.header}>
              <Text style={styles.title}>{t('Centre de sécurité')}</Text>
              <Pressable
                testID="security-close"
                accessibilityRole="button"
                accessibilityLabel={t('Fermer')}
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
                <Text style={styles.rowTitle}>{t('Appeler le {number}', { number: POLICE_PHONE_NUMBER })}</Text>
                <Text style={styles.rowSubtitle}>{t('Contactez la police')}</Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>

            {audioAvailable ? (
              <Pressable
                testID="security-record-audio"
                accessibilityRole="button"
                onPress={toggleRecording}
                style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, recording.status === 'recording' ? styles.recordingText : null]}>
                    {recording.status === 'recording'
                      ? t("Arrêter l'enregistrement · {duration}", { duration: formatElapsed(Date.now() - recording.startedAtMs) })
                      : t('Conflit')}
                  </Text>
                  <Text style={styles.rowSubtitle} testID="security-record-audio-subtitle">
                    {recording.status === 'recording'
                      ? t("L'audio part à Babana dès l'arrêt")
                      : recording.lastOutcome
                        ? t(OUTCOME_TEXT[recording.lastOutcome])
                        : t("Lancer l'enregistrement audio")}
                  </Text>
                </View>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ) : null}

            {rideId ? (
              <View style={styles.row} testID="security-alert-babana">
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{t('Alerter Babana')}</Text>
                  <Text style={styles.rowSubtitle}>{t('Maintenez le bouton : la supervision reçoit votre position')}</Text>
                </View>
                <EmergencyButton rideId={rideId} getPosition={getPosition} />
              </View>
            ) : null}
          </Pressable>
          </SafeAreaView>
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
    // Icône noire sur fond blanc (1er décembre), sans contour -- comme les autres boutons ronds de
    // la carte, quel que soit le thème.
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  buttonPressed: { backgroundColor: '#E6E6E6' },
  buttonIcon: { width: 28, height: 28, tintColor: '#000000' },
  buttonRecording: { backgroundColor: c.danger },
  buttonLabelRecording: { color: c.onBrand },
  recordingText: { color: c.dangerText },
  buttonLabel: { color: c.dangerText, fontSize: 14, fontWeight: '800', letterSpacing: 0.5 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.overlay },
  sheetArea: { backgroundColor: c.surface },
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
