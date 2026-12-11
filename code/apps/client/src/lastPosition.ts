import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LatLng } from '@babana/maps';
import { onSessionLost } from './auth';

/**
 * La dernière position lue par le GPS, gardée sur le téléphone (11 décembre) : l'accueil rouvre
 * dessus, épingle grise, au lieu du centre de Douala, le temps qu'une position fraîche arrive.
 *
 * **Ni envoyée ni prise pour départ** : le départ d'une course, et le centre des motos proches,
 * ne viennent que d'une position fraîche du GPS (`HomeScreen`). Effacée à la fin de la session
 * (déconnexion, session révoquée) : un autre compte sur le même téléphone ne la voit pas.
 */
const KEY = 'babana.client.lastPosition';

function isLatLng(value: unknown): value is LatLng {
  const candidate = value as Partial<LatLng> | null;
  return (
    candidate !== null &&
    typeof candidate === 'object' &&
    typeof candidate.latitude === 'number' &&
    typeof candidate.longitude === 'number'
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

/** Une position fraîche du GPS (le client n'en lit qu'à l'ouverture et sur ses gestes). */
export function rememberPosition(position: LatLng): void {
  AsyncStorage.setItem(KEY, JSON.stringify({ latitude: position.latitude, longitude: position.longitude })).catch(
    () => undefined
  );
}

onSessionLost(() => {
  AsyncStorage.removeItem(KEY).catch(() => undefined);
});
