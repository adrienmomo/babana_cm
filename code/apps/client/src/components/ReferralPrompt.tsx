import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { makeStyles } from '@babana/ui';
import { fetchClientReferral } from '../referral';
import { pendingReferralCode } from '../referralLink';
import { t, useLocale } from '@babana/i18n';

/**
 * Invitation de l'accueil (parrainage, 28 novembre) : tant que le serveur dit qu'un code peut
 * encore être saisi -- client nouveau, sans parrain, dans le délai, avant sa première course --,
 * l'accueil le propose. Le ✕ la masque jusqu'au prochain lancement ; elle disparaît d'elle-même
 * passé le délai. Hors connexion, rien n'est affiché : ce n'est jamais un écran bloquant.
 *
 * Arrivé par le lien d'un QR code (export web), le code reçu est déjà là : un geste le valide.
 */
let dismissedThisLaunch = false;

export function ReferralPrompt({ onOpen }: { onOpen: () => void }) {
  const styles = useStyles();
  useLocale();
  const [visible, setVisible] = useState(false);
  const linkCode = pendingReferralCode();

  useEffect(() => {
    if (dismissedThisLaunch) return;
    let cancelled = false;
    fetchClientReferral().then(
      (referral) => {
        if (!cancelled) setVisible(referral.canEnterCode);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (!visible) return null;
  return (
    <View testID="referral-prompt" style={styles.banner}>
      <Pressable testID="referral-prompt-open" accessibilityRole="button" onPress={onOpen} style={styles.body}>
        <Text style={styles.title}>{linkCode ? t('Code de parrainage {code}', { code: linkCode }) : t('Un chauffeur vous a parrainé ?')}</Text>
        <Text style={styles.action}>{linkCode ? t('Toucher pour le valider ›') : t('Saisir son code ›')}</Text>
      </Pressable>
      <Pressable
        testID="referral-prompt-dismiss"
        accessibilityRole="button"
        accessibilityLabel={t('Masquer')}
        hitSlop={10}
        onPress={() => {
          dismissedThisLaunch = true;
          setVisible(false);
        }}
      >
        <Text style={styles.close}>✕</Text>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.brandBorder,
    backgroundColor: c.brandSoft,
  },
  body: { flex: 1, gap: 2 },
  title: { color: c.ink, fontSize: 15, fontWeight: '700' },
  action: { color: c.brandText, fontSize: 14, fontWeight: '600' },
  close: { color: c.muted, fontSize: 18, paddingHorizontal: 4 },
}));
