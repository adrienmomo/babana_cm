import React, { useEffect, useRef, useState } from 'react';
import { Text, View, ScrollView } from 'react-native';
import { makeStyles } from '../../theme';
import { Chip, IconTile, SectionLabel, type Tone } from '../../components/kit';
import { Button, TextField } from '@babana/ui';
import { ApiError, translateApiError, type DriverDocumentUploader } from '@babana/api-client';
import { DOCUMENT_LABELS, allDocumentsSubmitted, type DocumentSlot, type PendingUpload, type RequiredDocumentType } from './state';
import type { ImageSource } from './imageSource';
import { t, useLocale } from '@babana/i18n';

/**
 * Dépôt des pièces (L6-15). Une ligne par document requis (permis, pièce d'identité -- jamais de
 * carte grise, É2, critère 4). Pour chaque ligne :
 *
 * - **Reprise possible** : l'état affiché vient du serveur (`slots`), pas d'un suivi local.
 * - **Compression avant envoi** (critère 2) : `imageSource.pick` compresse sous `maxBytes` ;
 *   une image encore trop lourde est refusée, jamais envoyée.
 * - **Survit à une coupure** (spécification) : la photo prise est persistée (`onSavePending`)
 *   AVANT l'envoi. Un échec réseau laisse un bouton « Réessayer l'envoi » qui rejoue le MÊME
 *   fichier -- le chauffeur ne reprend pas la photo.
 * - **Renvoi d'un seul document** (critère 3) : chaque ligne est indépendante ; un rejet
 *   n'affecte que sa ligne.
 */
export interface DocumentsScreenProps {
  slots: DocumentSlot[];
  pendingUploads: Partial<Record<RequiredDocumentType, PendingUpload>>;
  imageSource: ImageSource;
  uploader: DriverDocumentUploader;
  maxBytes: number;
  /** Un type à mettre en avant (arrive depuis l'écran d'attente, « Renvoyer ce document »). */
  focusType?: RequiredDocumentType;
  onSavePending: (upload: PendingUpload) => Promise<void>;
  onClearPending: (type: RequiredDocumentType) => Promise<void>;
  /** Relit l'état serveur -- appelé après chaque envoi réussi. */
  onRefresh: () => Promise<void>;
  /** Tous les documents déposés (pending ou verified) -- fait avancer vers l'écran d'attente. */
  onAllSubmitted: () => void;
}

export function DocumentsScreen({
  slots,
  pendingUploads,
  imageSource,
  uploader,
  maxBytes,
  focusType,
  onSavePending,
  onClearPending,
  onRefresh,
  onAllSubmitted,
}: DocumentsScreenProps) {
  const styles = useStyles();
  useLocale();
  const submittedRef = useRef(false);

  useEffect(() => {
    if (!submittedRef.current && slots.length > 0 && allDocumentsSubmitted(slots)) {
      submittedRef.current = true;
      onAllSubmitted();
    }
  }, [slots, onAllSubmitted]);

  // Maquette Stitch (29 novembre) : étape 2 sur 2, une barre de progression (pièces déposées,
  // telles que le serveur les compte), puis une carte par pièce.
  const submitted = slots.filter((slot) => slot.status === 'pending' || slot.status === 'verified').length;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <SectionLabel trailing={<Chip label={t('{submitted}/{total} déposées', { submitted, total: slots.length })} tone="brand" />}>
        {t('Étape 2 sur 2 · Documents')}
      </SectionLabel>
      <View style={styles.progress}>
        <View style={[styles.progressFill, { width: `${slots.length ? (submitted / slots.length) * 100 : 0}%` }]} />
      </View>
      <Text style={styles.title}>{t('Vos documents')}</Text>
      <Text style={styles.intro}>{t('Prenez une photo nette de chaque pièce. Elles ne sont jamais partagées publiquement.')}</Text>

      {slots.map((slot) => (
        <DocumentRow
          key={slot.type}
          slot={slot}
          highlighted={slot.type === focusType}
          pending={pendingUploads[slot.type]}
          imageSource={imageSource}
          uploader={uploader}
          maxBytes={maxBytes}
          onSavePending={onSavePending}
          onClearPending={onClearPending}
          onRefresh={onRefresh}
        />
      ))}
    </ScrollView>
  );
}

interface DocumentRowProps {
  slot: DocumentSlot;
  highlighted: boolean;
  pending: PendingUpload | undefined;
  imageSource: ImageSource;
  uploader: DriverDocumentUploader;
  maxBytes: number;
  onSavePending: (upload: PendingUpload) => Promise<void>;
  onClearPending: (type: RequiredDocumentType) => Promise<void>;
  onRefresh: () => Promise<void>;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function DocumentRow({
  slot,
  highlighted,
  pending,
  imageSource,
  uploader,
  maxBytes,
  onSavePending,
  onClearPending,
  onRefresh,
}: DocumentRowProps) {
  const styles = useStyles();
  useLocale();
  const { type } = slot;
  const [expiresOn, setExpiresOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Un envoi interrompu : le fichier est en attente localement, un bouton le rejoue tel quel.
  const [interrupted, setInterrupted] = useState(false);

  async function send(upload: PendingUpload) {
    try {
      await uploader.upload({
        documentType: type,
        file: { uri: upload.uri, name: upload.name, mimeType: upload.mimeType },
        expiresOn: upload.expiresOn,
      });
      await onClearPending(type);
      setInterrupted(false);
      await onRefresh();
    } catch (cause) {
      if (cause instanceof ApiError) {
        // Erreur métier (type MIME, validation) : le fichier ne passera jamais -- on l'oublie,
        // le chauffeur reprend une photo.
        await onClearPending(type);
        setInterrupted(false);
        setError(translateApiError(cause));
      } else {
        // Réseau : on garde le fichier, réessai possible sans reprendre la photo.
        setInterrupted(true);
        setError(t("L'envoi a été interrompu. Réessayez, votre photo est conservée."));
      }
    }
  }

  async function pick(source: 'camera' | 'gallery') {
    setError(null);
    if (type === 'license' && !ISO_DATE.test(expiresOn)) {
      setError(t("Indiquez la date d'expiration du permis (AAAA-MM-JJ)."));
      return;
    }
    setBusy(true);
    try {
      // La photo de profil est un portrait : appareil photo avant.
      const picked = await imageSource.pick({ source, maxBytes, ...(type === 'profile_photo' ? { cameraFacing: 'front' as const } : {}) });
      if (!picked) return; // annulé
      if (picked.sizeBytes > maxBytes) {
        setError(t('La photo est encore trop lourde. Reprenez-la de plus loin.'));
        return;
      }
      const upload: PendingUpload = {
        type,
        uri: picked.uri,
        name: picked.name,
        mimeType: picked.mimeType,
        ...(type === 'license' ? { expiresOn } : {}),
      };
      await onSavePending(upload);
      await send(upload);
    } catch {
      setError(t('La prise de photo a échoué. Réessayez.'));
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    if (!pending) return;
    setError(null);
    setBusy(true);
    try {
      await send(pending);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.row, highlighted ? styles.rowHighlighted : null]} testID={`doc-row-${type}`}>
      <View style={styles.rowHead}>
        <IconTile glyph={STATUS_GLYPHS[slot.status]} tone={STATUS_TONES[slot.status]} size={36} />
        <Text style={styles.rowTitle}>{t(DOCUMENT_LABELS[type])}</Text>
      </View>
      <Text style={[styles.status, styles[`status_${slot.status}`]]} testID={`doc-status-${type}`}>
        {statusLabel(slot)}
      </Text>
      {slot.status === 'rejected' && slot.rejectionReason ? (
        <Text style={styles.reason} testID={`doc-reason-${type}`}>
          {t('Motif : {reason}', { reason: slot.rejectionReason })}
        </Text>
      ) : null}

      {type === 'license' ? (
        <TextField
          testID="doc-license-expiry"
          style={styles.input}
          placeholder={t("Date d'expiration (AAAA-MM-JJ)")}
          autoCapitalize="none"
          value={expiresOn}
          onChangeText={setExpiresOn}
        />
      ) : null}

      {error ? (
        <Text style={styles.error} testID={`doc-error-${type}`}>
          {error}
        </Text>
      ) : null}

      {interrupted && pending ? (
        <Button label={t("Réessayer l'envoi")} onPress={retry} disabled={busy} testID={`doc-retry-${type}`} />
      ) : (
        <View style={styles.actions}>
          <Button label={t('Prendre une photo')} onPress={() => pick('camera')} disabled={busy} testID={`doc-camera-${type}`} />
          <Button label={t('Galerie')} onPress={() => pick('gallery')} disabled={busy} variant="secondary" testID={`doc-gallery-${type}`} />
        </View>
      )}
    </View>
  );
}

function statusLabel(slot: DocumentSlot): string {
  switch (slot.status) {
    case 'missing':
      return t('À déposer');
    case 'pending':
      return t('En cours de validation');
    case 'verified':
      return t('Validé');
    case 'rejected':
      return t('Refusé — à renvoyer');
  }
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
  container: { gap: 14, padding: 16, paddingBottom: 32 },
  progress: { height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: c.brand },
  title: { color: c.ink, fontSize: 24, fontWeight: '800' },
  intro: { color: c.inkSoft, lineHeight: 20 },
  row: { gap: 10, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  rowHighlighted: { borderColor: c.brand, borderWidth: 2 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowTitle: { flex: 1, color: c.ink, fontSize: 16, fontWeight: '700' },
  status: { color: c.inkSoft, fontWeight: '600' },
  status_missing: { color: c.inkSoft },
  status_pending: { color: c.warningText },
  status_verified: { color: c.brandText },
  status_rejected: { color: c.dangerText },
  reason: { color: c.dangerText },
  input: {
    color: c.ink,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 14,
    minHeight: 48,
    paddingHorizontal: 14,
    backgroundColor: c.surfaceMuted,
  },
  error: { color: c.dangerText },
  actions: { flexDirection: 'row', gap: 8 },
}));
