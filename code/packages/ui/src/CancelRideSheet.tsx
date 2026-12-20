import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t, tl, useLocale } from '@babana/i18n';
import { makeStyles, TextField } from './theme';

/**
 * Annuler une course en disant pourquoi (demande du 6 novembre ; motifs : L4-07, L4-12) -- les
 * deux apps. Une liste de motifs à toucher, et « Autre » pour écrire le sien : rapide d'un pouce,
 * lisible ensuite au back-office. Générique : les libellés viennent de l'app appelante, et c'est
 * le serveur qui décide si un motif est exigé (le chauffeur) -- `reasonRequired` ne fait que
 * l'annoncer avant l'envoi plutôt qu'après un refus.
 *
 * Le motif envoyé est le libellé choisi, ou le texte saisi après « Autre ». Sans motif (client
 * qui n'en choisit pas) : `null`.
 *
 * I18N-EN : les motifs arrivent en français (marqués `tl()` par l'app) et s'affichent traduits,
 * mais c'est le libellé **français** qui part au serveur -- l'agence les lit au back-office, en
 * français, quelle que soit la langue de l'app.
 */

/** Longueur maximale d'un motif -- celle du contrat (`CancelRideRequestSchema`, 280). */
export const CANCEL_REASON_MAX_LENGTH = 280;

export interface CancelRideSheetProps {
  visible: boolean;
  title: string;
  reasons: string[];
  reasonRequired: boolean;
  /** `false` : simple confirmation, sans liste de motifs (client qui arrête une recherche). */
  askReason?: boolean;
  /** Libellé de l'option qui ouvre le champ libre. */
  otherLabel?: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: (reason: string | null) => void;
  onDismiss: () => void;
  testID?: string;
}

const OTHER = '__other__';

export function CancelRideSheet({
  visible,
  title,
  reasons,
  reasonRequired,
  askReason = true,
  otherLabel = tl('Autre'),
  busy = false,
  error = null,
  onConfirm,
  onDismiss,
  testID = 'cancel-sheet',
}: CancelRideSheetProps) {
  const styles = useStyles();
  useLocale();
  const [selected, setSelected] = useState<string | null>(null);
  const [otherText, setOtherText] = useState('');

  // Rouvrir la feuille repart de zéro : un motif choisi pour une course ne vaut pas pour la suivante.
  useEffect(() => {
    if (!visible) {
      setSelected(null);
      setOtherText('');
    }
  }, [visible]);

  const reason = selected === OTHER ? otherText.trim() || null : selected;
  const canConfirm = !busy && (!askReason || !reasonRequired || reason !== null);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onDismiss}>
      {/* Le motif « Autre » se tape au clavier : en edge-to-edge, la fenêtre ne rétrécit plus
          sous lui, la feuille remonte d'elle-même. */}
      <KeyboardAvoidingView style={styles.keyboard} behavior="padding">
      <View style={styles.backdrop}>
        {/* Edge-to-edge (18 décembre) : la fenêtre du Modal passe sous la barre de navigation ; la
            feuille s'arrête au-dessus, sa couleur descend dessous. */}
        <SafeAreaView edges={['bottom']} style={styles.sheetArea}>
        <View style={styles.sheet} testID={testID}>
          <Text style={styles.title}>{title}</Text>
          {askReason ? (
            <Text style={styles.subtitle}>{reasonRequired ? t('Pourquoi ? (obligatoire)') : t('Pourquoi ? (facultatif)')}</Text>
          ) : null}

          {(askReason ? [...reasons, OTHER] : []).map((option) => {
            const label = t(option === OTHER ? otherLabel : option);
            const active = selected === option;
            return (
              <Pressable
                key={option}
                testID={option === OTHER ? `${testID}-other` : `${testID}-reason`}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={label}
                onPress={() => setSelected(option)}
                style={({ pressed }) => [styles.option, active ? styles.optionActive : null, pressed ? styles.pressed : null]}
              >
                <View style={[styles.radio, active ? styles.radioActive : null]} />
                <Text style={styles.optionLabel}>{label}</Text>
              </Pressable>
            );
          })}

          {selected === OTHER ? (
            <TextField
              testID={`${testID}-other-text`}
              value={otherText}
              onChangeText={setOtherText}
              placeholder={t('Précisez…')}
              maxLength={CANCEL_REASON_MAX_LENGTH}
              multiline
              autoFocus
              style={styles.input}
            />
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable
            testID={`${testID}-confirm`}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canConfirm }}
            disabled={!canConfirm}
            onPress={() => onConfirm(askReason ? reason : null)}
            style={({ pressed }) => [styles.confirm, !canConfirm ? styles.disabled : null, pressed ? styles.pressed : null]}
          >
            <Text style={styles.confirmLabel}>{busy ? t('Annulation…') : t("Confirmer l'annulation")}</Text>
          </Pressable>
          <Pressable
            testID={`${testID}-dismiss`}
            accessibilityRole="button"
            disabled={busy}
            onPress={onDismiss}
            style={({ pressed }) => [styles.dismiss, pressed ? styles.pressed : null]}
          >
            <Text style={styles.dismissLabel}>{t('Ne pas annuler')}</Text>
          </Pressable>
        </View>
        </SafeAreaView>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  keyboard: { flex: 1 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.overlay },
  sheetArea: { backgroundColor: c.surface },
  sheet: {
    backgroundColor: c.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
    gap: 8,
  },
  title: { fontSize: 20, fontWeight: '700', color: c.ink },
  subtitle: { fontSize: 14, color: c.muted, marginBottom: 4 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
  },
  optionActive: { borderColor: c.dangerText, backgroundColor: c.dangerSoft },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: c.subtle },
  radioActive: { borderColor: c.dangerText, backgroundColor: c.dangerText },
  optionLabel: { fontSize: 16, color: c.ink, flexShrink: 1 },
  input: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    color: c.ink,
    textAlignVertical: 'top',
  },
  error: { color: c.dangerText, fontSize: 14 },
  confirm: { marginTop: 8, borderRadius: 999, paddingVertical: 16, alignItems: 'center', backgroundColor: c.dangerText },
  confirmLabel: { color: c.onBrand, fontSize: 17, fontWeight: '700' },
  dismiss: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: c.border },
  dismissLabel: { color: c.ink, fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.8 },
}));
