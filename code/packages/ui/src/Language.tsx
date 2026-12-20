import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { LOCALES, t, useLocale, type Locale } from '@babana/i18n';
import { usePickerStyles } from './theme';

/**
 * Chaque langue sous son propre nom, jamais traduit (I18N-EN) : quelqu'un perdu dans une langue
 * qu'il ne lit pas retrouve la sienne.
 */
export const LANGUAGE_NAMES: Record<Locale, string> = { fr: 'Français', en: 'English' };

/**
 * Le choix de la langue, dans les Paramètres des deux apps -- même forme que le choix d'apparence.
 * L'app décide de ce que fait le choix (`onChoose` : l'écran passe tout de suite dans la langue,
 * le profil côté serveur suit).
 */
export function LanguagePicker({ onChoose, testID = 'language-picker' }: { onChoose: (locale: Locale) => void; testID?: string }) {
  const styles = usePickerStyles();
  const current = useLocale();
  return (
    <View testID={testID}>
      <Text style={styles.title}>{t('Langue')}</Text>
      <View style={styles.row} accessibilityRole="radiogroup">
        {LOCALES.map((locale) => {
          const selected = locale === current;
          return (
            <Pressable
              key={locale}
              testID={`${testID}-${locale}`}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLanguage={locale}
              onPress={() => onChoose(locale)}
              style={[styles.option, selected ? styles.optionSelected : null]}
            >
              <Text style={[styles.optionLabel, selected ? styles.optionLabelSelected : null]}>{LANGUAGE_NAMES[locale]}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
