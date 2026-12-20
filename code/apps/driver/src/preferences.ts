import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { tl } from '@babana/i18n';

/**
 * Préférences du chauffeur sur ce téléphone (Paramètres, SETTINGS, 20 décembre) -- comme
 * l'apparence, jamais sur le serveur : ce sont des choix d'affichage et de son, pas des règles
 * (invariant 3). Chargées une fois au démarrage (`loadPreferences`, `bootstrap.ts`) ; tant qu'elles
 * ne le sont pas, les valeurs par défaut valent -- celles d'avant ces Paramètres.
 */
export type RingtoneVolume = 'high' | 'medium' | 'low';

export interface DriverPreferences {
  /** Montant encaissé du jour masqué sur la carte (« •••• ») : l'écran se voit dans la rue. */
  hideEarnings: boolean;
  /** Bulle flottante quand l'app est cachée et le chauffeur en ligne (`floatingBubble.ts`). */
  floatingBubble: boolean;
  /** Volume de la sonnerie d'une proposition, relatif au volume des alarmes du téléphone. */
  ringtoneVolume: RingtoneVolume;
  /** Vibrations avec la sonnerie. */
  ringtoneVibrate: boolean;
}

export const DEFAULT_PREFERENCES: DriverPreferences = {
  hideEarnings: false,
  floatingBubble: true,
  ringtoneVolume: 'high',
  ringtoneVibrate: true,
};

/** Fraction du volume des alarmes jouée par la sonnerie (`MediaPlayer.setVolume`). */
export const RINGTONE_VOLUME_LEVELS: Record<RingtoneVolume, number> = { high: 1, medium: 0.6, low: 0.3 };
export const RINGTONE_VOLUME_LABELS: Record<RingtoneVolume, string> = { high: tl('Fort'), medium: tl('Moyen'), low: tl('Faible') };

const STORAGE_KEY = 'babana.driver.preferences';

let current: DriverPreferences = DEFAULT_PREFERENCES;
const listeners = new Set<(next: DriverPreferences) => void>();

function sanitize(raw: unknown): DriverPreferences {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof DriverPreferences, unknown>>;
  return {
    hideEarnings: typeof value.hideEarnings === 'boolean' ? value.hideEarnings : DEFAULT_PREFERENCES.hideEarnings,
    floatingBubble: typeof value.floatingBubble === 'boolean' ? value.floatingBubble : DEFAULT_PREFERENCES.floatingBubble,
    ringtoneVolume:
      value.ringtoneVolume === 'high' || value.ringtoneVolume === 'medium' || value.ringtoneVolume === 'low'
        ? value.ringtoneVolume
        : DEFAULT_PREFERENCES.ringtoneVolume,
    ringtoneVibrate: typeof value.ringtoneVibrate === 'boolean' ? value.ringtoneVibrate : DEFAULT_PREFERENCES.ringtoneVibrate,
  };
}

export async function loadPreferences(): Promise<DriverPreferences> {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    current = stored ? sanitize(JSON.parse(stored)) : DEFAULT_PREFERENCES;
  } catch {
    current = DEFAULT_PREFERENCES;
  }
  listeners.forEach((listener) => listener(current));
  return current;
}

export function getPreferences(): DriverPreferences {
  return current;
}

export async function setPreference<K extends keyof DriverPreferences>(key: K, value: DriverPreferences[K]): Promise<void> {
  current = { ...current, [key]: value };
  listeners.forEach((listener) => listener(current));
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Sans stockage : le choix vaut jusqu'à la fermeture de l'app.
  }
}

export function subscribePreferences(listener: (next: DriverPreferences) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePreferences(): DriverPreferences {
  const [value, setValue] = useState(current);
  useEffect(() => {
    setValue(current);
    return subscribePreferences(setValue);
  }, []);
  return value;
}

/** Tests seulement. */
export function _resetPreferencesForTests(): void {
  current = DEFAULT_PREFERENCES;
  listeners.clear();
}
