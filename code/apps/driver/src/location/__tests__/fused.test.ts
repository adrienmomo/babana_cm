// 13 décembre (vidéo d'un testeur à Logpom) : en ligne, aucune position pendant plus de deux
// minutes, et « Position introuvable » sur la course directe, GPS allumé. La bibliothèque
// n'écoutait que les satellites ; les services Google (Wi-Fi, antennes, GPS) donnent une position
// en une ou deux secondes, même à l'intérieur.
let mockPlatformOS: 'ios' | 'android' = 'android';
const mockPermissionRequest = jest.fn();
const mockNativeModules: {
  BabanaFusedLocation?: {
    isAvailable: jest.Mock;
    getCurrentPosition: jest.Mock;
    startWatch: jest.Mock;
    stopWatch: jest.Mock;
    addListener: jest.Mock;
    removeListeners: jest.Mock;
  };
} = {};
const mockEmitterListeners = new Map<string, (payload: unknown) => void>();

jest.mock('react-native', () => ({
  get Platform() {
    return { OS: mockPlatformOS };
  },
  get NativeModules() {
    return mockNativeModules;
  },
  NativeEventEmitter: class {
    addListener(event: string, listener: (payload: unknown) => void) {
      mockEmitterListeners.set(event, listener);
      return { remove: () => mockEmitterListeners.delete(event) };
    }
  },
  PermissionsAndroid: {
    request: (...args: unknown[]) => mockPermissionRequest(...args),
    PERMISSIONS: { ACCESS_FINE_LOCATION: 'android.permission.ACCESS_FINE_LOCATION' },
    RESULTS: { GRANTED: 'granted', DENIED: 'denied' },
  },
}));

const mockLibraryGetCurrentPosition = jest.fn();
jest.mock('@react-native-community/geolocation', () => ({
  getCurrentPosition: (...args: unknown[]) => mockLibraryGetCurrentPosition(...args),
  requestAuthorization: jest.fn(),
}));

import { createFusedGeolocation, fusedLocationModule, FUSED_ERROR_EVENT, FUSED_POSITION_EVENT } from '../fused';
import { getCurrentPosition } from '../oneShot';

function installNative(available = true) {
  const native = {
    isAvailable: jest.fn(() => available),
    getCurrentPosition: jest.fn().mockResolvedValue({ latitude: 4.0912, longitude: 9.7438, accuracy: 600, speed: null, heading: null }),
    startWatch: jest.fn(),
    stopWatch: jest.fn(),
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  };
  mockNativeModules.BabanaFusedLocation = native;
  return native;
}

const WATCH_OPTIONS = { enableHighAccuracy: true, interval: 15_000, fastestInterval: 7_500, distanceFilter: 0, maximumAge: 15_000 };

beforeEach(() => {
  jest.clearAllMocks();
  mockPlatformOS = 'android';
  mockPermissionRequest.mockResolvedValue('granted');
  delete mockNativeModules.BabanaFusedLocation;
  mockEmitterListeners.clear();
});

describe('les services Google, quand le téléphone les a', () => {
  it('sans module natif (iOS) ou sans services Google : rien, la bibliothèque prend le relais', () => {
    expect(fusedLocationModule()).toBeNull();
    installNative(false);
    expect(fusedLocationModule()).toBeNull();
    installNative(true);
    expect(fusedLocationModule()).not.toBeNull();
  });
});

describe('l’abonnement continu (capture et carte de l’accueil)', () => {
  it('ouvert à la cadence demandée ; chaque position arrive, imprécise ou non, avec sa précision', () => {
    const native = installNative();
    const geo = createFusedGeolocation(native);
    const success = jest.fn();

    geo.watchPosition(success, jest.fn(), WATCH_OPTIONS);
    mockEmitterListeners.get(FUSED_POSITION_EVENT)?.({ latitude: 4.0912, longitude: 9.7438, accuracy: 600, speed: null, heading: null });

    expect(native.startWatch).toHaveBeenCalledWith(15_000, 7_500);
    expect(success).toHaveBeenCalledWith({
      coords: { latitude: 4.0912, longitude: 9.7438, accuracy: 600, speed: null, heading: null },
    });
  });

  it('arrêté : l’abonnement natif s’arrête, plus aucune position n’arrive', () => {
    const native = installNative();
    const geo = createFusedGeolocation(native);
    const id = geo.watchPosition(jest.fn(), jest.fn(), WATCH_OPTIONS);

    geo.clearWatch(id);

    expect(native.stopWatch).toHaveBeenCalledTimes(1);
    expect(mockEmitterListeners.has(FUSED_POSITION_EVENT)).toBe(false);
    expect(mockEmitterListeners.has(FUSED_ERROR_EVENT)).toBe(false);
  });

  it('un nouvel abonnement remplace le précédent ; arrêter l’ancien ne coupe pas le nouveau', () => {
    const native = installNative();
    const geo = createFusedGeolocation(native);
    const first = geo.watchPosition(jest.fn(), jest.fn(), WATCH_OPTIONS);
    const success = jest.fn();
    geo.watchPosition(success, jest.fn(), { ...WATCH_OPTIONS, interval: 3_000, fastestInterval: 1_500 });
    native.stopWatch.mockClear();

    geo.clearWatch(first);
    mockEmitterListeners.get(FUSED_POSITION_EVENT)?.({ latitude: 4.05, longitude: 9.7, accuracy: 12, speed: 3, heading: 90 });

    expect(native.stopWatch).not.toHaveBeenCalled();
    expect(native.startWatch).toHaveBeenLastCalledWith(3_000, 1_500);
    expect(success).toHaveBeenCalledTimes(1);
  });

  it('la permission retirée remonte comme une erreur de permission (code 1)', () => {
    const native = installNative();
    const geo = createFusedGeolocation(native);
    const error = jest.fn();
    geo.watchPosition(jest.fn(), error, WATCH_OPTIONS);

    mockEmitterListeners.get(FUSED_ERROR_EVENT)?.({ code: 'PERMISSION_DENIED' });

    expect(error).toHaveBeenCalledWith({ code: 1 });
  });
});

describe('la lecture ponctuelle (urgence, course directe, ouverture de l’accueil)', () => {
  it('par les services Google, sans attendre les satellites -- latitude et longitude seulement', async () => {
    const native = installNative();

    await expect(getCurrentPosition()).resolves.toEqual({ latitude: 4.0912, longitude: 9.7438 });
    expect(native.getCurrentPosition).toHaveBeenCalledWith(0, 10_000);
    expect(mockLibraryGetCurrentPosition).not.toHaveBeenCalled();
  });

  it('rien dans le délai : `null`, jamais une position inventée', async () => {
    const native = installNative();
    native.getCurrentPosition.mockRejectedValue(Object.assign(new Error('rien'), { code: 'TIMEOUT' }));

    await expect(getCurrentPosition()).resolves.toBeNull();
  });

  it('sans services Google : la bibliothèque, comme avant', async () => {
    installNative(false);
    mockLibraryGetCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 4.06, longitude: 9.71 } }));

    await expect(getCurrentPosition()).resolves.toEqual({ latitude: 4.06, longitude: 9.71 });
  });
});
