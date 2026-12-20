import type { http } from '@babana/contracts';

/**
 * Langue des écrans (I18N-EN, 20 décembre). Le français est la langue source : la clé d'une
 * traduction est le texte français lui-même, comme un `msgid` gettext. Un écran s'écrit donc
 * toujours en français (`t('Paramètres')`) et se lit comme avant ; une traduction absente
 * retombe sur le français plutôt que sur une clé technique. Le test de complétude
 * (`testing.ts`) fait échouer la suite d'un espace de travail dont un texte n'a pas sa
 * traduction anglaise.
 *
 * Une seule valeur courante pour tout le processus : elle vit ici, pas dans un contexte React,
 * pour que le code hors composant (messages d'erreur de @babana/api-client, notifications
 * locales) parle la même langue que l'écran.
 */
export type Locale = http.Language;

export const LOCALES: readonly Locale[] = ['fr', 'en'];
export const SOURCE_LOCALE: Locale = 'fr';

export type TranslationParams = Readonly<Record<string, string | number>>;
export type Catalog = Readonly<Record<string, string>>;

const catalogs: Record<Locale, Record<string, string>> = { fr: {}, en: {} };
let current: Locale = SOURCE_LOCALE;
const listeners = new Set<() => void>();

export function parseLocale(value: unknown): Locale | null {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value) ? (value as Locale) : null;
}

/**
 * Déclare des traductions -- chaque paquet la sienne, à son chargement. Une même clé déclarée
 * deux fois avec deux traductions différentes est une erreur : deux paquets qui ne s'accordent
 * pas sur le sens d'un texte français doivent le dire, pas laisser l'ordre des imports trancher.
 */
export function addTranslations(locale: Locale, catalog: Catalog): void {
  const target = catalogs[locale];
  for (const [source, translation] of Object.entries(catalog)) {
    const existing = target[source];
    if (existing !== undefined && existing !== translation) {
      throw new Error(`Traduction ${locale} en conflit pour « ${source} » : « ${existing} » / « ${translation} »`);
    }
    target[source] = translation;
  }
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  listeners.forEach((listener) => listener());
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function interpolate(text: string, params?: TranslationParams): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole
  );
}

/**
 * Marque un texte gardé dans une constante (une table de libellés, une liste) : rendu tel quel, il
 * sera traduit à l'affichage par `t(libellé)`. Le relevé des textes le compte comme `t()` -- sans
 * cette marque, un libellé de constante échapperait au test de complétude (le `N_()` de gettext).
 */
export function tl<T extends string>(source: T): T {
  return source;
}

/** Le texte dans la langue courante, `{nom}` remplacé par `params.nom`. */
export function t(source: string, params?: TranslationParams): string {
  const translated = current === SOURCE_LOCALE ? source : catalogs[current][source] ?? source;
  return interpolate(translated, params);
}

/**
 * Accord en nombre. Les deux formes s'écrivent en français, chacune traduite comme un texte à
 * part ; la langue courante choisit laquelle : en français, 0 et 1 sont au singulier ; en
 * anglais, seul 1 l'est (« 0 course », mais « 0 rides »). `{count}` vaut `count`. Quand les deux
 * formes françaises sont identiques, la traduction porte les deux formes : `un||plusieurs`.
 */
export function plural(count: number, one: string, other: string, params?: TranslationParams): string {
  const singular = current === 'fr' ? Math.abs(count) < 2 : Math.abs(count) === 1;
  const translated = t(singular ? one : other, { count, ...params });
  // Un mot invariable en français (« 3 avis ») n'a qu'une clé pour deux formes anglaises : sa
  // traduction les porte toutes deux, séparées par `||` (« {count} review||{count} reviews »).
  const forms = translated.split('||');
  return forms.length === 2 ? forms[singular ? 0 : 1]! : translated;
}

/** Étiquette BCP 47 pour `toLocaleString` et `Intl` : nombres et dates dans la langue courante. */
export function localeTag(locale: Locale = current): string {
  return locale === 'en' ? 'en-GB' : 'fr-FR';
}

/** Nombre entier groupé à la façon de la langue : « 1 500 » en français, « 1,500 » en anglais. */
export function formatNumber(value: number): string {
  return value.toLocaleString(localeTag());
}

/**
 * Langue du téléphone, pour un tout premier lancement, avant tout choix : l'anglais si le système
 * est en anglais, le français sinon (y compris pour une langue que Babana ne parle pas).
 */
export function deviceLocale(): Locale {
  try {
    const tag = Intl.DateTimeFormat().resolvedOptions().locale;
    return tag.toLowerCase().startsWith('en') ? 'en' : SOURCE_LOCALE;
  } catch {
    return SOURCE_LOCALE;
  }
}

/** Toutes les traductions déclarées dans une langue -- pour les tests de complétude. */
export function translationsOf(locale: Locale): Catalog {
  return catalogs[locale];
}
