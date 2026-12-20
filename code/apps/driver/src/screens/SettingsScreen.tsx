import React, { useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppVersion, LanguagePicker, SettingsRow, SettingsSection, SettingsSwitch, ThemePicker } from '@babana/ui';
import { clearMapCache } from '@babana/maps';
import { makeStyles } from '../theme';
import {
  RINGTONE_VOLUME_LABELS,
  setPreference,
  usePreferences,
  type RingtoneVolume,
} from '../preferences';
import { testProposalRingtone } from '../ringtone';
import { APP_VERSION_CODE, APP_VERSION_NAME, PRIVACY_URL, TERMS_URL } from '../../config';
import type { DriverParamList } from '../navigation/types';
import { t, useLocale } from '@babana/i18n';
import { languagePreference } from '../language';

/**
 * Paramètres du chauffeur (SETTINGS, 20 décembre), ouverts depuis le profil. Tout y est rangé sur
 * ce téléphone (`preferences.ts`, apparence) : rien n'y change une règle du serveur.
 *
 * - Général : apparence (déplacée du profil).
 * - Sonnerie des courses : volume, vibrations, essai.
 * - Confidentialité : masquer le montant du jour sur la carte.
 * - Autre : bulle flottante, vider le cache de la carte.
 * - Informations : politique de confidentialité, conditions d'utilisation, version.
 * - Compte : demander la suppression du compte.
 *
 * Les pages légales s'ouvrent dans le navigateur du téléphone : `react-native-webview` est réservé
 * à `@babana/maps` par la frontière de lint (D13) -- voir le rapport SETTINGS.
 */
type Props = NativeStackScreenProps<DriverParamList, 'Settings'>;

function openPage(url: string): void {
  Linking.openURL(url).catch(() => undefined);
}

const VOLUMES: readonly RingtoneVolume[] = ['high', 'medium', 'low'];

export function SettingsScreen({ navigation }: Props) {
  const styles = useStyles();
  useLocale();
  const preferences = usePreferences();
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

      <SettingsSection title={t('Sonnerie des courses')} testID="settings-ringtone">
        <View style={styles.padded}>
          <Text style={styles.label}>{t('Volume')}</Text>
          <Text style={styles.detail}>{t('Par rapport au volume des alarmes du téléphone')}</Text>
          <View style={styles.options} accessibilityRole="radiogroup">
            {VOLUMES.map((volume) => {
              const selected = preferences.ringtoneVolume === volume;
              return (
                <Pressable
                  key={volume}
                  testID={`settings-ringtone-volume-${volume}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setPreference('ringtoneVolume', volume)}
                  style={[styles.option, selected ? styles.optionSelected : null]}
                >
                  <Text style={[styles.optionLabel, selected ? styles.optionLabelSelected : null]}>{t(RINGTONE_VOLUME_LABELS[volume])}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <SettingsSwitch
          testID="settings-ringtone-vibrate"
          label={t('Vibrations')}
          detail={t("Avec la sonnerie d'une nouvelle course")}
          value={preferences.ringtoneVibrate}
          onValueChange={(next) => setPreference('ringtoneVibrate', next)}
        />
        <SettingsRow testID="settings-ringtone-test" label={t('Tester la sonnerie')} detail={t('Trois secondes, au volume choisi')} onPress={testProposalRingtone} />
      </SettingsSection>

      <SettingsSection title={t('Confidentialité')}>
        <SettingsSwitch
          testID="settings-hide-earnings"
          label={t('Masquer mes revenus')}
          detail={t('Sur la carte, le montant du jour est remplacé par ••••. Il reste dans « Ma caisse ».')}
          value={preferences.hideEarnings}
          onValueChange={(next) => setPreference('hideEarnings', next)}
        />
      </SettingsSection>

      <SettingsSection title={t('Autre')}>
        <SettingsSwitch
          testID="settings-floating-bubble"
          label={t('Bulle flottante')}
          detail={t("En ligne, l'icône Babana reste par-dessus les autres applis")}
          value={preferences.floatingBubble}
          onValueChange={(next) => setPreference('floatingBubble', next)}
        />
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
        {privacyUrl ? (
          <SettingsRow
            testID="settings-privacy"
            label={t('Politique de confidentialité')}
            onPress={() => openPage(privacyUrl)}
          />
        ) : null}
        {termsUrl ? (
          <SettingsRow
            testID="settings-terms"
            label={t("Conditions d'utilisation")}
            onPress={() => openPage(termsUrl)}
          />
        ) : null}
        <AppVersion name={APP_VERSION_NAME} code={APP_VERSION_CODE} />
      </SettingsSection>

      {/* Suppression du compte (20 décembre) -- exigée par Google Play ; une demande à l'agence. */}
      <SettingsSection title={t('Compte')}>
        <SettingsRow testID="settings-delete-account" label={t('Supprimer mon compte')} destructive onPress={() => navigation.navigate('DeleteAccount')} />
      </SettingsSection>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { padding: 16, paddingBottom: 32, gap: 20 },
  padded: { paddingVertical: 14, gap: 4 },
  label: { color: c.ink, fontSize: 16, fontWeight: '600' },
  detail: { color: c.muted, fontSize: 13 },
  options: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  option: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionSelected: { borderColor: c.brand, backgroundColor: c.brandSoft },
  optionLabel: { fontSize: 15, color: c.inkSoft },
  optionLabelSelected: { color: c.brandText, fontWeight: '600' },
}));
