import { useCallback, useSyncExternalStore } from 'react';
import { getLocale, plural, subscribeLocale, t, type Locale, type TranslationParams } from './translate';

/**
 * La langue courante ; le composant se redessine quand elle change. **Convention des apps** : tout
 * composant qui affiche du texte appelle `useLocale()` en tête, et traduit avec le `t` importé de
 * ce paquet -- toujours à jour au moment de l'appel, jamais une dépendance de `useCallback`, et
 * aucun `t` local qui masquerait celui des fonctions utilitaires du même fichier.
 */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

export interface Translator {
  (source: string, params?: TranslationParams): string;
  plural: (count: number, one: string, other: string, params?: TranslationParams) => string;
  locale: Locale;
}

/**
 * Variante : une fonction qui change d'identité avec la langue -- pour un `useMemo` qui doit se
 * recalculer au changement de langue. Les apps préfèrent `useLocale()` et le `t` importé.
 */
export function useT(): Translator {
  const locale = useLocale();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- la langue est la dépendance voulue
  const translate = useCallback((source: string, params?: TranslationParams) => t(source, params), [locale]);
  const translator = translate as Translator;
  translator.plural = plural;
  translator.locale = locale;
  return translator;
}
