import React, { useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppVersion, SettingsRow, SettingsSection, SettingsSwitch, ThemePicker } from '@babana/ui';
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
  const preferences = usePreferences();
  const [cacheCleared, setCacheCleared] = useState(false);
  const privacyUrl = PRIVACY_URL;
  const termsUrl = TERMS_URL;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} testID="settings">
      <SettingsSection title="Général">
        <View style={styles.padded}>
          <ThemePicker />
        </View>
      </SettingsSection>

      <SettingsSection title="Sonnerie des courses" testID="settings-ringtone">
        <View style={styles.padded}>
          <Text style={styles.label}>Volume</Text>
          <Text style={styles.detail}>Par rapport au volume des alarmes du téléphone</Text>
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
                  <Text style={[styles.optionLabel, selected ? styles.optionLabelSelected : null]}>{RINGTONE_VOLUME_LABELS[volume]}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <SettingsSwitch
          testID="settings-ringtone-vibrate"
          label="Vibrations"
          detail="Avec la sonnerie d'une nouvelle course"
          value={preferences.ringtoneVibrate}
          onValueChange={(next) => setPreference('ringtoneVibrate', next)}
        />
        <SettingsRow testID="settings-ringtone-test" label="Tester la sonnerie" detail="Trois secondes, au volume choisi" onPress={testProposalRingtone} />
      </SettingsSection>

      <SettingsSection title="Confidentialité">
        <SettingsSwitch
          testID="settings-hide-earnings"
          label="Masquer mes revenus"
          detail="Sur la carte, le montant du jour est remplacé par ••••. Il reste dans « Ma caisse »."
          value={preferences.hideEarnings}
          onValueChange={(next) => setPreference('hideEarnings', next)}
        />
      </SettingsSection>

      <SettingsSection title="Autre">
        <SettingsSwitch
          testID="settings-floating-bubble"
          label="Bulle flottante"
          detail="En ligne, l'icône Babana reste par-dessus les autres applis"
          value={preferences.floatingBubble}
          onValueChange={(next) => setPreference('floatingBubble', next)}
        />
        <SettingsRow
          testID="settings-clear-map-cache"
          label="Vider le cache de la carte"
          detail={cacheCleared ? 'Cache vidé' : 'Libère de la place ; la carte se retélécharge au besoin'}
          onPress={() => {
            clearMapCache();
            setCacheCleared(true);
          }}
        />
      </SettingsSection>

      <SettingsSection title="Informations">
        {privacyUrl ? (
          <SettingsRow
            testID="settings-privacy"
            label="Politique de confidentialité"
            onPress={() => openPage(privacyUrl)}
          />
        ) : null}
        {termsUrl ? (
          <SettingsRow
            testID="settings-terms"
            label="Conditions d'utilisation"
            onPress={() => openPage(termsUrl)}
          />
        ) : null}
        <AppVersion name={APP_VERSION_NAME} code={APP_VERSION_CODE} />
      </SettingsSection>

      {/* Suppression du compte (20 décembre) -- exigée par Google Play ; une demande à l'agence. */}
      <SettingsSection title="Compte">
        <SettingsRow testID="settings-delete-account" label="Supprimer mon compte" destructive onPress={() => navigation.navigate('DeleteAccount')} />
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
