import React, { useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppVersion, LanguagePicker, makeStyles, SettingsRow, SettingsSection, ThemePicker } from '@babana/ui';
import { clearMapCache } from '@babana/maps';
import { APP_VERSION_CODE, APP_VERSION_NAME, PRIVACY_URL, TERMS_URL } from '../../config';
import type { ClientParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';
import { languagePreference } from '../language';

/**
 * Paramètres du client (SETTINGS, 20 décembre), ouverts depuis le profil : apparence (déplacée du
 * profil), cache de la carte, pages légales, version et suppression du compte. Tout y est rangé sur ce téléphone.
 *
 * Les pages légales s'ouvrent dans le navigateur : `react-native-webview` est réservé à
 * `@babana/maps` par la frontière de lint (D13) -- voir le rapport SETTINGS. Même chemin sur
 * l'export web (un nouvel onglet), sans différence de plateforme dans l'écran.
 */
type Props = NativeStackScreenProps<ClientParamList, 'Settings'>;

function openPage(url: string): void {
  Linking.openURL(url).catch(() => undefined);
}

export function SettingsScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const [cacheCleared, setCacheCleared] = useState(false);
  const privacyUrl = PRIVACY_URL;
  const termsUrl = TERMS_URL;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="settings">
      <SettingsSection title={t('Général')}>
        <View style={styles.padded}>
          <ThemePicker />
        </View>
        {/* I18N-EN : à l'écran tout de suite, puis sur le profil (langue des notifications et SMS). */}
        <View style={styles.padded}>
          <LanguagePicker onChoose={(locale) => languagePreference.choose(locale)} />
        </View>
      </SettingsSection>

      <SettingsSection title={t('Autre')}>
        <SettingsRow
          testID="settings-clear-map-cache"
          label={t('Vider le cache de la carte')}
          detail={cacheCleared ? t('Cache vidé') : t('Libère de la place ; la carte se retélécharge au besoin')}
          onPress={() => {
            clearMapCache();
            setCacheCleared(true);
          }}
        />
      </SettingsSection>

      <SettingsSection title={t('Informations')}>
        {privacyUrl ? <SettingsRow testID="settings-privacy" label={t('Politique de confidentialité')} onPress={() => openPage(privacyUrl)} /> : null}
        {termsUrl ? <SettingsRow testID="settings-terms" label={t("Conditions d'utilisation")} onPress={() => openPage(termsUrl)} /> : null}
        <AppVersion name={APP_VERSION_NAME} code={APP_VERSION_CODE} />
      </SettingsSection>

      {/* Suppression du compte (20 décembre) -- exigée par Google Play. */}
      <SettingsSection title={t('Compte')}>
        <SettingsRow testID="settings-delete-account" label={t('Supprimer mon compte')} destructive onPress={() => navigation.navigate('DeleteAccount')} />
      </SettingsSection>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 20 },
  padded: { paddingVertical: 14 },
}));
