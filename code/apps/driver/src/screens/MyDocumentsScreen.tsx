import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { formatDay } from '../format';
import { makeStyles } from '../theme';
import { Card, IconTile, type Tone } from '../components/kit';
import { DOCUMENT_LABELS, DOCUMENT_STATUS_LABELS, documentSlots, type DocumentSlot } from './onboarding/state';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';

/**
 * « Mes documents » (20 décembre ; jusque-là une section du profil, qui s'allongeait) : chaque pièce
 * avec son état et, pour le permis, sa date d'expiration, telle qu'Odoo la connaît
 * (`GET /driver/documents`), et le motif d'un refus.
 */
type Props = NativeStackScreenProps<DriverParamList, 'MyDocuments'>;

type DocumentsState = { status: 'loading' } | { status: 'error' } | { status: 'loaded'; slots: DocumentSlot[] };

export function MyDocumentsScreen(_props: Props) {
  const styles = useStyles();
  useLocale();
  const [documents, setDocuments] = useState<DocumentsState>({ status: 'loading' });

  const load = useCallback(async () => {
    setDocuments({ status: 'loading' });
    try {
      const response = (await apiClient.request('listDriverDocuments')) as http.ListDriverDocumentsResponse;
      setDocuments({ status: 'loaded', slots: documentSlots(response.documents) });
    } catch {
      setDocuments({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="my-documents">
      {documents.status === 'loading' ? <ActivityIndicator style={styles.loading} /> : null}
      {documents.status === 'error' ? (
        <Pressable testID="account-documents-error" accessibilityRole="button" onPress={load}>
          <Card>
            <Text style={styles.muted}>{t('Documents indisponibles pour le moment. Toucher pour réessayer.')}</Text>
          </Card>
        </Pressable>
      ) : null}
      {documents.status === 'loaded'
        ? documents.slots.map((slot) => (
            <Card key={slot.type} testID={`account-document-${slot.type}`} style={styles.documentRow}>
              <View style={styles.documentHead}>
                <IconTile glyph={DOCUMENT_GLYPHS[slot.status]} tone={DOCUMENT_TONES[slot.status]} size={36} />
                <Text style={styles.rowLabel}>{t(DOCUMENT_LABELS[slot.type])}</Text>
              </View>
              <Text style={[styles.documentStatus, slot.status === 'rejected' ? styles.rejected : null]}>
                {slot.expiresOn && slot.status !== 'missing'
                  ? t('{status} · expire le {date}', { status: t(DOCUMENT_STATUS_LABELS[slot.status]), date: formatDay(slot.expiresOn) })
                  : t(DOCUMENT_STATUS_LABELS[slot.status])}
              </Text>
              {slot.rejectionReason ? <Text style={styles.rejected}>{slot.rejectionReason}</Text> : null}
            </Card>
          ))
        : null}
    </ScrollView>
  );
}

const DOCUMENT_GLYPHS: Record<DocumentSlot['status'], string> = { missing: '+', pending: '…', verified: '✓', rejected: '!' };
const DOCUMENT_TONES: Record<DocumentSlot['status'], Tone> = {
  missing: 'neutral',
  pending: 'warning',
  verified: 'brand',
  rejected: 'danger',
};

/** Résumé montré sur la ligne du profil : ce qui demande une action d'abord. */
export function documentsSummary(slots: DocumentSlot[]): string | null {
  if (slots.some((slot) => slot.status === 'rejected' || slot.status === 'missing')) return t('À compléter');
  if (slots.some((slot) => slot.status === 'pending')) return t('En vérification');
  return null;
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  rowLabel: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  documentRow: { gap: 6 },
  documentHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  documentStatus: { color: c.inkSoft, fontSize: 15 },
  rejected: { color: c.dangerText },
  muted: { color: c.muted, flexShrink: 1 },
  loading: { paddingVertical: 18 },
}));
