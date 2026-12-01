import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  getOnlineReadiness,
  onLocationProvidersChanged,
  refreshOnlineReadiness,
  subscribeOnlineReadiness,
  type OnlineReadiness,
} from './onlineReadiness';

/**
 * La liste de ce qui bloque le passage en ligne (`onlineReadiness.ts`), relue à chaque retour sur
 * l'écran, au retour dans l'app (le chauffeur revient des réglages) et quand la localisation est
 * activée ou coupée -- jamais par minuterie.
 */
/** Ce que le hook lit de la navigation de l'écran : son retour au premier plan (`focus`). */
interface FocusSource {
  addListener(event: 'focus', listener: () => void): () => void;
}

export function useOnlineReadiness(navigation: FocusSource): OnlineReadiness {
  const [readiness, setReadiness] = useState(getOnlineReadiness);

  useEffect(() => {
    const unsubscribe = subscribeOnlineReadiness(setReadiness);
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshOnlineReadiness();
    });
    const unsubscribeProviders = onLocationProvidersChanged(() => {
      refreshOnlineReadiness();
    });
    const unsubscribeFocus = navigation.addListener('focus', () => {
      refreshOnlineReadiness();
    });
    refreshOnlineReadiness();
    return () => {
      unsubscribe();
      appState.remove();
      unsubscribeProviders();
      unsubscribeFocus();
    };
  }, [navigation]);

  return readiness;
}
