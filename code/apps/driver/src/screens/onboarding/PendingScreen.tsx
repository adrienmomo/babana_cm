import React, { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { makeStyles } from '../../theme';
import { IconTile, type Tone } from '../../components/kit';
import { Button } from '@babana/ui';
import { DOCUMENT_LABELS, DOCUMENT_STATUS_LABELS, type DocumentSlot, type RequiredDocumentType } from './state';
import { t, useLocale } from '@babana/i18n';

/**
 * Écran d'attente de validation (L6-15). Il dit **précisément** où en est le dossier -- pas
 * « en cours de validation » tout court, mais l'état de chaque pièce (critère 5), et pour un
 * document rejeté, son motif et un chemin pour le corriger (critère 3). Un chauffeur qui sait ce
 * qu'on attend de lui n'appelle pas et n'abandonne pas.
 */
export interface PendingScreenProps {
  slots: DocumentSlot[];
  /** Ramène à l'écran des documents pour renvoyer ce type précis. */
  onFix: (type: RequiredDocumentType) => void;
  onRefresh: () => Promise<void>;
}

export function PendingScreen({ slots, onFix, onRefresh }: PendingScreenProps) {
  const styles = useStyles();
  useLocale();
  const [refreshing, setRefreshing] = useState(false);
  const needsAction = slots.some((slot) => slot.status === 'rejected' || slot.status === 'missing');

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      {/* Maquette Stitch (29 novembre) : un sablier, le titre, puis une carte par pièce. */}
      <View style={[styles.hero, needsAction ? styles.heroAction : null]}>
        <Text style={styles.heroGlyph}>{needsAction ? '!' : '⏳'}</Text>
      </View>
      <Text style={styles.title}>{t('Dossier en cours de validation')}</Text>
      <Text style={styles.intro} testID="pending-summary">
        {needsAction
          ? t('Une pièce demande votre attention avant que le dossier puisse être validé.')
          : t('Vos pièces sont déposées. Un gestionnaire les vérifie — vous serez prévenu.')}
      </Text>

      {slots.map((slot) => (
        <Animated.View key={slot.type} style={styles.row} testID={`pending-row-${slot.type}`}>
          <View style={styles.rowHead}>
            <IconTile glyph={STATUS_GLYPHS[slot.status]} tone={STATUS_TONES[slot.status]} size={36} />
            <Text style={styles.rowTitle}>{t(DOCUMENT_LABELS[slot.type])}</Text>
          </View>
          <Text style={[styles.status, styles[`status_${slot.status}`]]} testID={`pending-status-${slot.type}`}>
            {t(DOCUMENT_STATUS_LABELS[slot.status])}
          </Text>
          {slot.status === 'rejected' && slot.rejectionReason ? (
            <Text style={styles.reason} testID={`pending-reason-${slot.type}`}>
              {t('Motif : {reason}', { reason: slot.rejectionReason })}
            </Text>
          ) : null}
          {slot.status === 'rejected' || slot.status === 'missing' ? (
            <Button
              label={slot.status === 'missing' ? t('Déposer ce document') : t('Renvoyer ce document')}
              onPress={() => onFix(slot.type)}
              testID={`pending-fix-${slot.type}`}
            />
          ) : null}
        </Animated.View>
      ))}

      <Button
        label={refreshing ? 'Actualisation…' : t('Actualiser')}
        onPress={handleRefresh}
        disabled={refreshing}
        variant="secondary"
        testID="pending-refresh"
      />
    </ScrollView>
  );
}

const STATUS_TONES: Record<DocumentSlot['status'], Tone> = {
  missing: 'neutral',
  pending: 'warning',
  verified: 'brand',
  rejected: 'danger',
};
const STATUS_GLYPHS: Record<DocumentSlot['status'], string> = { missing: '+', pending: '…', verified: '✓', rejected: '!' };

const useStyles = makeStyles((c) => ({
  scroll: { flex: 1, backgroundColor: c.canvas },
  container: { gap: 14, padding: 16, paddingTop: 32, paddingBottom: 32 },
  hero: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.brandSoft,
    borderWidth: 1,
    borderColor: c.brandBorder,
  },
  heroAction: { backgroundColor: c.warningSoft, borderColor: c.warningBorder },
  heroGlyph: { fontSize: 32, fontWeight: '800', color: c.warningText },
  title: { color: c.ink, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  intro: { color: c.inkSoft, textAlign: 'center', lineHeight: 20 },
  row: { gap: 10, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowTitle: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  status: { color: c.inkSoft, fontWeight: '600' },
  status_missing: { color: c.inkSoft },
  status_pending: { color: c.warningText },
  status_verified: { color: c.brandText },
  status_rejected: { color: c.dangerText },
  reason: { color: c.dangerText },
}));
