import '@babana/api-client';
import '@babana/ui';
import { setLocale, t, translationsOf } from '@babana/i18n';
import { missingTranslations, packageSource, placeholderMismatches, unusedTranslations } from '@babana/i18n/dist/testing';
import { EN as UI_EN } from '@babana/ui/dist/i18n/en';

/**
 * I18N-EN : chaque texte affiché a sa traduction anglaise -- filet contre l'oubli (CLAUDE.md). Le
 * relevé lit le code source (`t()`, `tl()`, `plural()` littéraux) des paquets que cette app charge.
 */
const UI_SRC = packageSource('ui');

describe('I18N-EN — traductions anglaises', () => {
  afterEach(() => setLocale('fr'));

  it('@babana/ui : chaque texte a sa traduction, et aucune traduction ne reste sans texte', () => {
    expect(missingTranslations([UI_SRC], translationsOf('en'))).toEqual([]);
    expect(unusedTranslations([UI_SRC], UI_EN)).toEqual([]);
  });

  it('aucune traduction ne perd ni n’invente un paramètre', () => {
    expect(placeholderMismatches(translationsOf('en'))).toEqual([]);
  });

  it('les textes partagés passent bien en anglais', () => {
    setLocale('en');
    expect(t('Se connecter')).toBe('Sign in');
  });
});
