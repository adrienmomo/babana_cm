import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LatLng } from '@babana/maps';
import { LAST_POSITION_SAVE_INTERVAL_MS } from '../../config';
import { onSessionLost } from '../auth';

/**
 * La dernière position lue par le GPS, gardée sur le téléphone (11 décembre) : l'accueil rouvre
 * dessus, moto grise, au lieu du centre de Douala, le temps qu'une position fraîche arrive.
 *
 * **Jamais envoyée au serveur** : seules les positions fraîches du GPS partent (`tracker.ts`), et
 * ce module n'est lu que par l'affichage (`useDriverPosition.ts`).
 *
 * Gardée au plus une fois par `LAST_POSITION_SAVE_INTERVAL_MS` (une écriture par position, à la
 * cadence du GPS, userait le stockage d'un terminal d'entrée de gamme), et au passage en
 * arrière-plan (`flushLastPosition`). Effacée à la fin de la session (déconnexion, session
 * révoquée) : un autre compte sur le même téléphone ne la voit pas.
 */
const KEY = 'babana.driver.lastPosition';

let lastSavedAtMs: number | null = null;
let pending: LatLng | null = null;

function isLatLng(value: unknown): value is LatLng {
  const candidate = value as Partial<LatLng> | null;
  return (
    candidate !== null &&
    typeof candidate === 'object' &&
    typeof candidate.latitude === 'number' &&
    typeof candidate.longitude === 'number'
  );
}

function save(position: LatLng, nowMs: number): void {
  lastSavedAtMs = nowMs;
  pending = null;
  AsyncStorage.setItem(KEY, JSON.stringify({ latitude: position.latitude, longitude: position.longitude })).catch(
    () => undefined
  );
}

export async function loadLastPosition(): Promise<LatLng | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isLatLng(parsed) ? { latitude: parsed.latitude, longitude: parsed.longitude } : null;
  } catch {
    return null;
  }
}

/** Une position fraîche du GPS : gardée tout de suite si la dernière l'a été il y a assez longtemps,
 * sinon au prochain passage (`flushLastPosition` ou position suivante). */
export function rememberPosition(position: LatLng, nowMs: number = Date.now()): void {
  if (lastSavedAtMs === null || nowMs - lastSavedAtMs >= LAST_POSITION_SAVE_INTERVAL_MS) {
    save(position, nowMs);
    return;
  }
  pending = position;
}

/** L'app part en arrière-plan : la dernière position non encore gardée l'est maintenant. */
export function flushLastPosition(nowMs: number = Date.now()): void {
  if (pending) save(pending, nowMs);
}

onSessionLost(() => {
  pending = null;
  lastSavedAtMs = null;
  AsyncStorage.removeItem(KEY).catch(() => undefined);
});

/** Réservé aux tests. */
export function _resetLastPositionForTests(): void {
  lastSavedAtMs = null;
  pending = null;
}
