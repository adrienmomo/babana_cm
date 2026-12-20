import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { ApiError, type AuthUser } from '@babana/api-client';
import type { http } from '@babana/contracts';
import { Button, TextField, makeStyles } from '@babana/ui';
import { apiClient, authClient } from '../auth';
import { t, tl, useLocale } from '@babana/i18n';

/**
 * « Votre nom » (11 décembre, maître d'ouvrage) : un compte créé par téléphone porte son numéro
 * pour nom. Après le code, l'app ne montre que cet écran, et y rouvre, tant que le serveur dit le
 * nom manquant (`nameRequired`) -- aucun bouton pour passer.
 *
 * Les règles du nom sont celles du serveur (`POST /me/name`, invariant 3) : l'écran n'envoie
 * qu'un nom non vide et dit la règle quand le serveur le refuse.
 */
export interface NameScreenProps {
  /** Le profil à jour, nom donné : l'app passe à l'accueil. */
  onNamed: (user: AuthUser) => void;
}

const RULE_MESSAGE = tl('Indiquez votre nom : au moins 2 caractères, dont une lettre.');
const FAILED_MESSAGE = tl('Le nom n’a pas pu être enregistré. Vérifiez la connexion et réessayez.');

export function NameScreen({ onNamed }: NameScreenProps) {
  const styles = useStyles();
  useLocale();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();

  async function save() {
    if (!trimmed || saving) return;
    setSaving(true);
    setError(null);
    try {
      await apiClient.request('setMyName', { body: { displayName: trimmed } satisfies http.SetMyNameRequest });
      // Le profil de la session (nom affiché partout, `nameRequired` faux) : relu du serveur.
      const fresh = await authClient.refreshUser(apiClient);
      onNamed(fresh.user);
    } catch (cause) {
      setError(cause instanceof ApiError && cause.code === 'VALIDATION_ERROR' ? t(RULE_MESSAGE) : t(FAILED_MESSAGE));
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.content}>
        <Text style={styles.title} accessibilityRole="header">
          {t('Comment vous appelez-vous ?')}
        </Text>
        <Text style={styles.subtitle}>{t('Votre nom aide le chauffeur à vous reconnaître.')}</Text>
        <TextField
          testID="name-input"
          accessibilityLabel={t('Votre nom')}
          placeholder={t('Prénom et nom')}
          value={name}
          onChangeText={(text: string) => {
            setName(text);
            setError(null);
          }}
          autoFocus
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          returnKeyType="done"
          onSubmitEditing={save}
          editable={!saving}
        />
        {error ? (
          <Text testID="name-error" style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
        <Button testID="name-submit" label={saving ? 'Enregistrement…' : t('Continuer')} onPress={save} disabled={!trimmed || saving} />
      </View>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, gap: 16 },
  title: { fontSize: 26, fontWeight: '700', color: c.ink },
  subtitle: { fontSize: 16, color: c.inkSoft },
  error: { fontSize: 14, color: c.dangerText },
}));
