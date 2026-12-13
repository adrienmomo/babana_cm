import { NativeEventEmitter, NativeModules } from 'react-native';
import type { GeolocationLike } from './watcher';

/**
 * La position combinée des services Google (13 décembre, `FusedLocationModule.kt`) : Wi-Fi,
 * antennes et GPS, en une ou deux secondes, même à l'intérieur. Jusque-là, la bibliothèque
 * (`@react-native-community/geolocation`) n'écoutait que les satellites : vu dans la vidéo d'un
 * testeur à Logpom, en ligne sans aucune position pendant plus de deux minutes, et « Position
 * introuvable » sur la course directe. Son propre mode « services Google » n'est pas utilisé : il
 * ignore le délai d'une lecture et laisse un abonnement ouvert quand deux lectures se chevauchent.
 *
 * Une position peut donc arriver à quelques centaines de mètres près avant que le GPS ne capte les
 * satellites : elle compte quand même (le serveur l'accepte), l'accueil dit seulement « Position
 * imprécise ».
 */

/** Une position livrée par le module natif. */
export interface FusedFix {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
}

export interface FusedLocationModule {
  /** `false` sans services Google : la bibliothèque prend le relais. */
  isAvailable(): boolean;
  /** Une position connue depuis moins de `maxAgeMs`, sinon la prochaine. Rejette avec un `code` :
   * `PERMISSION_DENIED`, `TIMEOUT` (rien dans le délai), `UNAVAILABLE`. */
  getCurrentPosition(maxAgeMs: number, timeoutMs: number): Promise<FusedFix>;
  /** Un seul abonnement continu à la fois : en ouvrir un remplace le précédent. */
  startWatch(intervalMs: number, fastestIntervalMs: number): void;
  stopWatch(): void;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

/** Chaque position de l'abonnement continu. */
export const FUSED_POSITION_EVENT = 'BabanaFusedPosition';
/** L'abonnement continu n'a pas pu s'ouvrir (`{ code }`, comme les rejets ci-dessus). « Pas encore
 * de position » n'en est jamais une : l'abonnement attend. */
export const FUSED_ERROR_EVENT = 'BabanaFusedPositionError';

export function fusedLocationModule(): FusedLocationModule | null {
  const native = (NativeModules as { BabanaFusedLocation?: FusedLocationModule }).BabanaFusedLocation;
  if (!native || typeof native.startWatch !== 'function') return null;
  try {
    return native.isAvailable() ? native : null;
  } catch {
    return null;
  }
}

/**
 * L'abonnement continu des services Google, sous la forme qu'attend `PositionWatcher` -- qui
 * arrête toujours l'abonnement en cours avant d'en ouvrir un autre. Codes d'erreur du standard
 * (1 = permission, 2 = position) : ceux que la bibliothèque donnait.
 */
export function createFusedGeolocation(
  native: FusedLocationModule,
  emitter: Pick<NativeEventEmitter, 'addListener'> = new NativeEventEmitter(native)
): GeolocationLike {
  let nextId = 1;
  let active: { id: number; remove: () => void } | null = null;

  const stop = () => {
    if (!active) return;
    active.remove();
    active = null;
    native.stopWatch();
  };

  return {
    watchPosition(success, error, options) {
      stop();
      const id = nextId++;
      const positions = emitter.addListener(FUSED_POSITION_EVENT, (fix: FusedFix) =>
        success({
          coords: {
            latitude: fix.latitude,
            longitude: fix.longitude,
            accuracy: fix.accuracy,
            speed: fix.speed,
            heading: fix.heading,
          },
        })
      );
      const failures = emitter.addListener(FUSED_ERROR_EVENT, (failure: { code?: string } | undefined) =>
        error({ code: failure?.code === 'PERMISSION_DENIED' ? 1 : 2 })
      );
      active = {
        id,
        remove: () => {
          positions.remove();
          failures.remove();
        },
      };
      native.startWatch(options.interval, options.fastestInterval);
      return id;
    },
    clearWatch(watchId) {
      if (active?.id === watchId) stop();
    },
  };
}
