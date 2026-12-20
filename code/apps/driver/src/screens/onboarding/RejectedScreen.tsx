import React, { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { makeStyles } from '../../theme';
import { Button } from '@babana/ui';
import { t, useLocale } from '@babana/i18n';

/**
 * Dossier refusé globalement (amoa/questions/REPONSES-2026-09-04.md §2) : `driverStatus`
 * 'rejected' (candidature écartée par un gestionnaire) ou 'suspended' (compte suspendu). C'est
 * la troisième des trois situations qui n'appellent pas la même action -- pas « en cours de
 * validation » (PendingScreen, rien à faire qu'attendre), pas « il manque telle pièce »
 * (DocumentsScreen), mais **le motif**, et le chemin pour corriger et resoumettre.
 *
 * Sans cet écran, un chauffeur refusé était routé comme un `pending` : il redéposait des pièces
 * qui seraient refusées de nouveau, sans jamais savoir pourquoi.
 */
export interface RejectedScreenProps {
  status: 'rejected' | 'suspended';
  /** `AuthenticatedUser.driverRejectionReason` -- `null` si le gestionnaire n'en a pas laissé
   * (ne devrait pas arriver, le motif est obligatoire côté Odoo, L1-06 critère 3). */
  reason: string | null;
  /** Ramène à l'écran de dépôt des pièces pour corriger et resoumettre. */
  onResubmit: () => void;
}

export function RejectedScreen({ status, reason, onResubmit }: RejectedScreenProps) {
  const styles = useStyles();
  useLocale();
  const [busy, setBusy] = useState(false);
  // Garde synchrone : deux appuis rapprochés (avant le re-rendu qui désactive le bouton) ne
  // doivent pas naviguer deux fois vers l'écran des documents.
  const triggered = useRef(false);

  function handleResubmit() {
    if (triggered.current) return;
    triggered.current = true;
    setBusy(true);
    onResubmit();
  }

  return (
    <View style={styles.container}>
      {/* Maquette Stitch (29 novembre) : une icône calme, le titre, le motif en carte. */}
      <View style={styles.hero}>
        <Text style={styles.heroGlyph}>{status === 'suspended' ? '⏸' : '!'}</Text>
      </View>
      <Text style={styles.title} testID="rejected-title">
        {status === 'suspended' ? t('Votre compte est suspendu') : t("Votre dossier n'a pas été retenu")}
      </Text>

      <View style={styles.reasonBox}>
        <Text style={styles.reasonLabel}>{t('Motif')}</Text>
        <Text style={styles.reason} testID="rejected-reason">
          {reason && reason.trim() ? reason : t("Aucun motif n'a été communiqué. Contactez le support pour en savoir plus.")}
        </Text>
      </View>

      <Text style={styles.help} testID="rejected-help">
        {status === 'suspended'
          ? t('Corrigez ce qui est signalé, renvoyez les pièces concernées, puis attendez un nouvel examen.')
          : t('Vous pouvez corriger les pièces concernées et les renvoyer pour un nouvel examen.')}
      </Text>

      <Button
        label={busy ? t('Un instant…') : t('Corriger et renvoyer mes pièces')}
        onPress={handleResubmit}
        disabled={busy}
        testID="rejected-resubmit"
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, gap: 16, padding: 24, justifyContent: 'center', backgroundColor: c.canvas },
  hero: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.dangerSoft,
    borderWidth: 1,
    borderColor: c.dangerBorder,
  },
  heroGlyph: { fontSize: 32, fontWeight: '800', color: c.dangerText },
  title: { color: c.ink, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  reasonBox: { gap: 6, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: c.dangerBorder, backgroundColor: c.dangerSoft },
  reasonLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 1.1, color: c.dangerText, textTransform: 'uppercase' },
  reason: { color: c.dangerText, fontSize: 16 },
  help: { color: c.inkSoft, textAlign: 'center', lineHeight: 20 },
}));
