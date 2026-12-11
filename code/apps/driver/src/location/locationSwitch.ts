import { NativeModules, Platform } from 'react-native';
import { onLocationProvidersChanged } from '../onlineReadiness';

interface LocationStatusModule {
  isLocationEnabled(): Promise<boolean>;
}

/**
 * La localisation du téléphone vient d'être allumée (11 décembre) -- réglages rapides, réglages,
 * fenêtre des services Google : prévenu sur-le-champ, sans attendre un relevé qui échouerait.
 *
 * Android annonce un changement par fournisseur (GPS, réseau…) : seul le passage de coupée à
 * allumée appelle `listener`, une fois. Ailleurs qu'Android (aucun événement natif) : jamais.
 */
export function onLocationEnabled(listener: () => void): () => void {
  const native = (NativeModules as { BabanaOnlineService?: LocationStatusModule }).BabanaOnlineService;
  if (Platform.OS !== 'android' || !native || typeof native.isLocationEnabled !== 'function') {
    return () => undefined;
  }
  let wasEnabled: boolean | null = null;
  native.isLocationEnabled().then(
    (enabled) => {
      if (wasEnabled === null) wasEnabled = enabled;
    },
    () => undefined
  );
  return onLocationProvidersChanged(() => {
    native.isLocationEnabled().then(
      (enabled) => {
        const turnedOn = enabled && wasEnabled !== true;
        wasEnabled = enabled;
        if (turnedOn) listener();
      },
      () => undefined
    );
  });
}
