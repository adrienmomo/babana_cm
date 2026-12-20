import { deviceLocale, parseLocale, setLocale, type Locale } from './translate';

/** Stockage du téléphone, fourni par l'app (AsyncStorage) : ce paquet n'en a pas à lui. */
export interface LanguageStorage {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
}

interface Stored {
  locale: Locale;
  /** Choisie sur ce téléphone et pas encore acceptée par le serveur (hors connexion). */
  pending: boolean;
}

function parseStored(raw: string | null): Stored | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { locale?: unknown; pending?: unknown };
    const locale = parseLocale(value.locale);
    return locale ? { locale, pending: value.pending === true } : null;
  } catch {
    return null;
  }
}

export interface LanguagePreference {
  /** Au démarrage, avant le premier écran : la langue gardée, sinon celle du téléphone. */
  restore(): Promise<Locale>;
  /** Paramètres > Langue : tout de suite à l'écran, puis au serveur (retenté plus tard s'il échoue). */
  choose(locale: Locale): Promise<void>;
  /**
   * Le profil reçu du serveur (connexion, `GET /me`). Il fait foi, sauf si un choix fait hors
   * connexion ne lui est pas encore parvenu : c'est alors ce choix qui lui est renvoyé.
   */
  fromServer(language: Locale | undefined): Promise<void>;
  /** La langue à annoncer au serveur avant que le compte n'existe (demande de code SMS). */
  current(): Locale;
}

/**
 * La langue de l'utilisateur vit sur son profil, côté serveur (I18N-EN) : c'est elle qui décide
 * de la langue des notifications et des SMS. Le téléphone en garde une copie pour s'ouvrir dans
 * la bonne langue avant le réseau, et pour un choix fait hors connexion -- le cas courant à
 * Douala -- qui part au serveur à la prochaine occasion.
 */
export function createLanguagePreference(options: {
  storage: LanguageStorage;
  /** `POST /me/language`. Rejette hors connexion ou hors session. */
  send: (locale: Locale) => Promise<unknown>;
}): LanguagePreference {
  const { storage, send } = options;
  let state: Stored = { locale: deviceLocale(), pending: false };

  async function save(next: Stored): Promise<void> {
    state = next;
    setLocale(next.locale);
    await storage.set(JSON.stringify(next)).catch(() => undefined);
  }

  async function push(locale: Locale): Promise<void> {
    try {
      await send(locale);
      if (state.locale === locale) await save({ locale, pending: false });
    } catch {
      // Gardé « en attente » : renvoyé au prochain profil reçu.
    }
  }

  return {
    async restore() {
      const stored = parseStored(await storage.get().catch(() => null));
      state = stored ?? { locale: deviceLocale(), pending: false };
      setLocale(state.locale);
      return state.locale;
    },
    async choose(locale) {
      await save({ locale, pending: true });
      await push(locale);
    },
    async fromServer(language) {
      if (state.pending) {
        if (language !== state.locale) await push(state.locale);
        else await save({ locale: state.locale, pending: false });
        return;
      }
      if (language && language !== state.locale) await save({ locale: language, pending: false });
    },
    current() {
      return state.locale;
    },
  };
}
