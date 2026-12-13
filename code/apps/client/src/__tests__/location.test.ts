// Teste `../location.ts` (L6-06) en isolation, en contrôlant Platform.OS et PermissionsAndroid --
// le double automatique (__mocks__/@react-native-community/geolocation.js) sert les tests qui
// montent un écran sans se soucier de la position ; celui-ci vérifie le module lui-même.
let mockPlatformOS: 'ios' | 'android' = 'ios';
const mockPermissionRequest = jest.fn();
const mockGetCurrentPosition = jest.fn();
const mockRequestAuthorization = jest.fn();

// Localisation en un geste (10 décembre) : le module natif `BabanaLocationSettings`, et les
// réglages du téléphone en dernier recours.
const mockNativeModules: {
  BabanaLocationSettings?: { requestEnable: jest.Mock; isLocationEnabled: jest.Mock };
  // 13 décembre : la position combinée des services Google (Wi-Fi, antennes, GPS).
  BabanaFusedLocation?: { isAvailable: jest.Mock; getCurrentPosition: jest.Mock };
} = {};
// 11 décembre : l'événement « fournisseurs de position changés » du même module natif.
const mockEmitterListeners = new Map<string, () => void>();
const mockOpenSettings = jest.fn().mockResolvedValue(undefined);
const mockSendIntent = jest.fn().mockResolvedValue(undefined);

jest.mock('react-native', () => ({
  get Platform() {
    return { OS: mockPlatformOS };
  },
  get NativeModules() {
    return mockNativeModules;
  },
  NativeEventEmitter: class {
    addListener(event: string, listener: () => void) {
      mockEmitterListeners.set(event, listener);
      return { remove: () => mockEmitterListeners.delete(event) };
    }
  },
  Linking: {
    openSettings: (...args: unknown[]) => mockOpenSettings(...args),
    sendIntent: (...args: unknown[]) => mockSendIntent(...args),
  },
  PermissionsAndroid: {
    request: (...args: unknown[]) => mockPermissionRequest(...args),
    PERMISSIONS: { ACCESS_FINE_LOCATION: 'android.permission.ACCESS_FINE_LOCATION' },
    RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  },
}));

jest.mock('@react-native-community/geolocation', () => ({
  getCurrentPosition: (...args: unknown[]) => mockGetCurrentPosition(...args),
  requestAuthorization: (...args: unknown[]) => mockRequestAuthorization(...args),
}));

jest.mock('../../config', () => ({ LOCATION_MAX_AGE_MS: 60_000 }));

import { getCurrentPosition, onLocationEnabled } from '../location';

beforeEach(() => {
  jest.clearAllMocks();
  mockPlatformOS = 'ios';
  delete mockNativeModules.BabanaLocationSettings;
  delete mockNativeModules.BabanaFusedLocation;
  mockEmitterListeners.clear();
});

describe('getCurrentPosition (L6-06)', () => {
  it('iOS : déclenche requestAuthorization puis renvoie la position obtenue', async () => {
    mockGetCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 4.05, longitude: 9.7 } }));

    const result = await getCurrentPosition();

    expect(mockRequestAuthorization).toHaveBeenCalled();
    expect(result).toEqual({ status: 'success', position: { latitude: 4.05, longitude: 9.7 } });
  });

  // Doute L6-06 §2 (amoa/questions/REPONSES-2026-08-23.md §2) : les trois causes d'échec
  // appellent des réactions opposées et ne doivent plus produire le même résultat générique.
  it('refus de permission (code 1) -- reason "permission-denied"', async () => {
    mockGetCurrentPosition.mockImplementation((_success, error) => error({ code: 1 }));

    await expect(getCurrentPosition()).resolves.toEqual({ status: 'error', reason: 'permission-denied' });
  });

  it('position indisponible (code 2) -- reason "position-unavailable"', async () => {
    mockGetCurrentPosition.mockImplementation((_success, error) => error({ code: 2 }));

    await expect(getCurrentPosition()).resolves.toEqual({ status: 'error', reason: 'position-unavailable' });
  });

  it('délai dépassé (code 3) -- reason "timeout"', async () => {
    mockGetCurrentPosition.mockImplementation((_success, error) => error({ code: 3 }));

    await expect(getCurrentPosition()).resolves.toEqual({ status: 'error', reason: 'timeout' });
  });

  it('un code non reconnu dégrade vers "position-unavailable", jamais une exception', async () => {
    mockGetCurrentPosition.mockImplementation((_success, error) => error({ code: 99 }));

    await expect(getCurrentPosition()).resolves.toEqual({ status: 'error', reason: 'position-unavailable' });
  });

  it('Android : demande la permission runtime avant tout appel de géolocalisation', async () => {
    mockPlatformOS = 'android';
    mockPermissionRequest.mockResolvedValue('granted');
    mockGetCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 4.06, longitude: 9.71 } }));

    const result = await getCurrentPosition();

    expect(mockPermissionRequest).toHaveBeenCalledWith(
      'android.permission.ACCESS_FINE_LOCATION',
      expect.anything()
    );
    expect(result).toEqual({ status: 'success', position: { latitude: 4.06, longitude: 9.71 } });
  });

  it('Android : une permission refusée renvoie "permission-denied" sans jamais appeler la géolocalisation (spécification L6-06)', async () => {
    mockPlatformOS = 'android';
    mockPermissionRequest.mockResolvedValue('denied');

    const result = await getCurrentPosition();

    expect(result).toEqual({ status: 'error', reason: 'permission-denied' });
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
  });
});

describe('localisation du téléphone allumée en un geste (10 décembre)', () => {
  function android(enable: 'enabled' | 'denied' | 'unavailable', locationEnabled = false) {
    mockPlatformOS = 'android';
    mockPermissionRequest.mockResolvedValue('granted');
    const requestEnable = jest.fn().mockResolvedValue(enable);
    mockNativeModules.BabanaLocationSettings = { requestEnable, isLocationEnabled: jest.fn().mockResolvedValue(locationEnabled) };
    mockGetCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 4.06, longitude: 9.71 } }));
    return requestEnable;
  }

  it('après la permission, la fenêtre des services Google ; acceptée, le relevé suit', async () => {
    const requestEnable = android('enabled');

    const result = await getCurrentPosition();

    expect(requestEnable).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ status: 'success', position: { latitude: 4.06, longitude: 9.71 } });
    expect(mockSendIntent).not.toHaveBeenCalled();
  });

  it('fenêtre refusée : « location-disabled », sans relevé ni réglages ouverts', async () => {
    android('denied');

    const result = await getCurrentPosition({ userInitiated: true });

    expect(result).toEqual({ status: 'error', reason: 'location-disabled' });
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
    expect(mockSendIntent).not.toHaveBeenCalled();
  });

  it('aucune fenêtre possible et localisation coupée : les réglages, seulement sur un geste du client', async () => {
    android('unavailable');
    await expect(getCurrentPosition()).resolves.toEqual({ status: 'error', reason: 'location-disabled' });
    expect(mockSendIntent).not.toHaveBeenCalled();

    await expect(getCurrentPosition({ userInitiated: true })).resolves.toEqual({ status: 'error', reason: 'location-disabled' });
    expect(mockSendIntent).toHaveBeenCalledWith('android.settings.LOCATION_SOURCE_SETTINGS');
  });

  it('aucune fenêtre possible mais localisation allumée : le relevé, comme avant', async () => {
    android('unavailable', true);

    await expect(getCurrentPosition()).resolves.toEqual({ status: 'success', position: { latitude: 4.06, longitude: 9.71 } });
  });

  it('la permission refusée définitivement : les réglages de l’app, seulement sur un geste du client', async () => {
    mockPlatformOS = 'android';
    mockPermissionRequest.mockResolvedValue('never_ask_again');

    await expect(getCurrentPosition()).resolves.toEqual({ status: 'error', reason: 'permission-denied' });
    expect(mockOpenSettings).not.toHaveBeenCalled();

    await expect(getCurrentPosition({ userInitiated: true })).resolves.toEqual({ status: 'error', reason: 'permission-denied' });
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('juste allumée, la position tarde : quelques nouveaux essais au lieu d’un échec (vu sur l’émulateur le 10 décembre)', async () => {
    jest.useFakeTimers();
    android('enabled');
    mockGetCurrentPosition
      .mockImplementationOnce((_success, error) => error({ code: 2 }))
      .mockImplementationOnce((_success, error) => error({ code: 2 }))
      .mockImplementation((success) => success({ coords: { latitude: 4.06, longitude: 9.71 } }));

    const pending = getCurrentPosition({ userInitiated: true });
    await jest.advanceTimersByTimeAsync(5_000);

    await expect(pending).resolves.toEqual({ status: 'success', position: { latitude: 4.06, longitude: 9.71 } });
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(3);
    jest.useRealTimers();
  });

  it('déjà allumée : un seul relevé, et son échec est rendu tel quel', async () => {
    android('enabled', true);
    mockGetCurrentPosition.mockImplementation((_success, error) => error({ code: 2 }));

    await expect(getCurrentPosition()).resolves.toEqual({ status: 'error', reason: 'position-unavailable' });
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
    expect(mockNativeModules.BabanaLocationSettings?.requestEnable).not.toHaveBeenCalled();
  });
});

describe('11 décembre : localisation allumée hors de l’app (réglages rapides)', () => {
  let enabled = false;
  function androidWithSwitch() {
    mockPlatformOS = 'android';
    mockPermissionRequest.mockResolvedValue('granted');
    mockNativeModules.BabanaLocationSettings = {
      requestEnable: jest.fn().mockResolvedValue('enabled'),
      isLocationEnabled: jest.fn(async () => enabled),
    };
  }
  const settle = () => new Promise<void>((resolve) => setImmediate(() => resolve()));
  async function providersChanged(nowEnabled: boolean) {
    enabled = nowEnabled;
    mockEmitterListeners.get('BabanaLocationProvidersChanged')?.();
    await settle();
  }

  beforeEach(() => {
    enabled = false;
  });

  it('coupée puis allumée : prévenu une fois, même si Android annonce plusieurs fournisseurs', async () => {
    androidWithSwitch();
    const listener = jest.fn();
    onLocationEnabled(listener);
    await settle();

    await providersChanged(true);
    await providersChanged(true);
    expect(listener).toHaveBeenCalledTimes(1);

    await providersChanged(false);
    await providersChanged(true);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('se désabonner arrête l’écoute ; sans module natif (web, iOS), rien', async () => {
    androidWithSwitch();
    const unsubscribe = onLocationEnabled(jest.fn());
    expect(mockEmitterListeners.size).toBe(1);
    unsubscribe();
    expect(mockEmitterListeners.size).toBe(0);

    delete mockNativeModules.BabanaLocationSettings;
    expect(() => onLocationEnabled(jest.fn())()).not.toThrow();
  });

  it('« justEnabled » : la localisation déjà allumée, le premier relevé qui tarde est réessayé', async () => {
    jest.useFakeTimers();
    androidWithSwitch();
    enabled = true;
    mockGetCurrentPosition
      .mockImplementationOnce((_success, error) => error({ code: 2 }))
      .mockImplementation((success) => success({ coords: { latitude: 4.06, longitude: 9.71 } }));

    const pending = getCurrentPosition({ justEnabled: true });
    await jest.advanceTimersByTimeAsync(5_000);

    await expect(pending).resolves.toEqual({ status: 'success', position: { latitude: 4.06, longitude: 9.71 } });
    expect(mockNativeModules.BabanaLocationSettings?.requestEnable).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
});

// 13 décembre (vidéo d'un testeur à Logpom) : « La localisation prend du temps » côté client,
// « Position introuvable » côté chauffeur, alors que le GPS du téléphone était allumé. Le relevé
// n'écoutait que les satellites -- à l'intérieur, plusieurs minutes. Les services Google donnent
// une position (Wi-Fi, antennes, puis GPS) en une ou deux secondes.
describe('13 décembre : la position combinée des services Google', () => {
  function androidWithGoogle(fused: { isAvailable: boolean; getCurrentPosition?: jest.Mock }) {
    mockPlatformOS = 'android';
    mockPermissionRequest.mockResolvedValue('granted');
    mockNativeModules.BabanaLocationSettings = {
      requestEnable: jest.fn().mockResolvedValue('enabled'),
      isLocationEnabled: jest.fn().mockResolvedValue(true),
    };
    const native = {
      isAvailable: jest.fn(() => fused.isAvailable),
      getCurrentPosition:
        fused.getCurrentPosition ?? jest.fn().mockResolvedValue({ latitude: 4.0912, longitude: 9.7438, accuracy: 600 }),
    };
    mockNativeModules.BabanaFusedLocation = native;
    return native;
  }

  it('lue par les services Google, imprécise ou non, une position récente acceptée -- jamais les seuls satellites', async () => {
    const native = androidWithGoogle({ isAvailable: true });

    const result = await getCurrentPosition();

    expect(result).toEqual({ status: 'success', position: { latitude: 4.0912, longitude: 9.7438 } });
    expect(native.getCurrentPosition).toHaveBeenCalledWith(60_000, 10_000);
    expect(mockGetCurrentPosition).not.toHaveBeenCalled();
  });

  it.each([
    ['TIMEOUT', 'timeout'],
    ['PERMISSION_DENIED', 'permission-denied'],
    ['UNAVAILABLE', 'position-unavailable'],
    [undefined, 'position-unavailable'],
  ])('échec %s du module natif : « %s », jamais une exception', async (code, reason) => {
    androidWithGoogle({
      isAvailable: true,
      getCurrentPosition: jest.fn().mockRejectedValue(Object.assign(new Error('échec'), { code })),
    });

    await expect(getCurrentPosition()).resolves.toEqual({ status: 'error', reason });
  });

  it('sans services Google (téléphone sans Play Services) : la bibliothèque, mais une position récente acceptée', async () => {
    const native = androidWithGoogle({ isAvailable: false });
    mockGetCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 4.06, longitude: 9.71 } }));

    const result = await getCurrentPosition();

    expect(result).toEqual({ status: 'success', position: { latitude: 4.06, longitude: 9.71 } });
    expect(native.getCurrentPosition).not.toHaveBeenCalled();
    expect(mockGetCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      expect.objectContaining({ maximumAge: 60_000 })
    );
  });
});
