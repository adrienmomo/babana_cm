import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { makeStyles } from '../../theme';
import { SectionLabel } from '../../components/kit';
import { Button } from '@babana/ui';
import { t, useLocale } from '@babana/i18n';

/**
 * Première étape de l'inscription chauffeur (L6-15) : le chauffeur confirme l'identité issue de
 * sa connexion avant de déposer ses pièces. Rien d'autre n'est demandé ici -- le nom
 * légal et la pièce d'identité sont vérifiés à l'étape suivante, et le numéro de téléphone
 * relève de L1-09 (voir `amoa/questions/L6-15.md`).
 *
 * `onContinue` marque le profil confirmé (persisté, critère 1 -- reprenable) puis fait avancer
 * vers l'écran des documents ; le conteneur (`navigation/index.tsx`) fournit les deux gestes.
 */
export interface ProfileScreenProps {
  user: { displayName: string; photoUrl: string | null };
  onContinue: () => Promise<void> | void;
}

export function ProfileScreen({ user, onContinue }: ProfileScreenProps) {
  const styles = useStyles();
  useLocale();
  const [busy, setBusy] = useState(false);

  async function handleContinue() {
    setBusy(true);
    try {
      await onContinue();
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      {/* Maquette Stitch (29 novembre) : étape 1 sur 2, la photo dans un anneau teal. */}
      <View style={styles.steps}>
        <SectionLabel>{t('Étape 1 sur 2 · Profil')}</SectionLabel>
        <View style={styles.progress}>
          <View style={styles.progressFill} />
        </View>
      </View>
      <Text style={styles.title}>{t('Votre inscription')}</Text>
      <Text style={styles.intro}>
        {t("Vérifiez vos informations, puis déposez votre permis et votre pièce d'identité. Un gestionnaire validera votre dossier.")}
      </Text>

      {user.photoUrl ? (
        <View style={styles.avatarRing}>
          <Image source={{ uri: user.photoUrl }} style={styles.avatar} testID="profile-avatar" />
        </View>
      ) : null}
      <Text style={styles.name} testID="profile-name">
        {user.displayName || t('Compte sans nom')}
      </Text>

      <Button label={busy ? t('Un instant…') : t('Continuer')} onPress={handleContinue} disabled={busy} testID="profile-continue" />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: c.canvas },
  steps: { alignSelf: 'stretch', gap: 8, marginBottom: 8 },
  progress: { height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' },
  progressFill: { width: '50%', height: 6, borderRadius: 3, backgroundColor: c.brand },
  title: { color: c.ink, fontSize: 24, fontWeight: '800' },
  intro: { textAlign: 'center', color: c.inkSoft, lineHeight: 20 },
  avatarRing: { padding: 4, borderRadius: 999, borderWidth: 2, borderColor: c.brand },
  avatar: { width: 88, height: 88, borderRadius: 44 },
  name: { color: c.ink, fontSize: 20, fontWeight: '700' },
}));
