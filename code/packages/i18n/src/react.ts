import { useCallback, useSyncExternalStore } from 'react';
import { getLocale, plural, subscribeLocale, t, type Locale, type TranslationParams } from './translate';

/** La langue courante ; le composant se redessine quand elle change. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

export interface Translator {
  (source: string, params?: TranslationParams): string;
  plural: (count: number, one: string, other: string, params?: TranslationParams) => string;
  locale: Locale;
}

/**
 * `const t = useT()` en tête de tout composant qui affiche du texte : le composant se redessine
 * au changement de langue, et la fonction change d'identité avec elle -- un `useMemo` qui en
 * dépend se recalcule. Un composant qui n'affiche du texte que par une fonction utilitaire
 * appelle `useT()` (ou `useLocale()`) tout de même, pour être redessiné.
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
