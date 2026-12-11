import { NativeModules, Platform } from 'react-native';

// 11 décembre : la localisation allumée depuis les réglages rapides est connue sur-le-champ, une
// fois par allumage -- Android annonce un changement par fournisseur (GPS, réseau…).

let providersListener: (() => void) | null = null;
jest.mock('../../onlineReadiness', () => ({
  onLocationProvidersChanged: (listener: () => void) => {
    providersListener = listener;
    return () => {
      providersListener = null;
    };
  },
}));

import { onLocationEnabled } from '../locationSwitch';

const ORIGINAL_OS = Platform.OS;
let enabled = false;

beforeEach(() => {
  enabled = false;
  providersListener = null;
  Platform.OS = 'android';
  (NativeModules as Record<string, unknown>).BabanaOnlineService = { isLocationEnabled: async () => enabled };
});
afterEach(() => {
  Platform.OS = ORIGINAL_OS;
  delete (NativeModules as Record<string, unknown>).BabanaOnlineService;
});

/** Laisse se résoudre les lectures natives en attente. */
function settle(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(() => resolve()));
}

async function providersChanged(nowEnabled: boolean) {
  enabled = nowEnabled;
  providersListener?.();
  await settle();
}

test('coupée puis allumée : prévenu une fois, même si Android annonce plusieurs fournisseurs', async () => {
  const listener = jest.fn();
  onLocationEnabled(listener);
  await settle();

  await providersChanged(true);
  await providersChanged(true);
  await providersChanged(true);
  expect(listener).toHaveBeenCalledTimes(1);
});

test('coupée à nouveau puis rallumée : prévenu de nouveau ; coupée seule : jamais', async () => {
  const listener = jest.fn();
  onLocationEnabled(listener);
  await settle();

  await providersChanged(true);
  await providersChanged(false);
  expect(listener).toHaveBeenCalledTimes(1);
  await providersChanged(true);
  expect(listener).toHaveBeenCalledTimes(2);
});

test('déjà allumée à l’abonnement : un changement de fournisseur ne prévient pas', async () => {
  enabled = true;
  const listener = jest.fn();
  onLocationEnabled(listener);
  await settle();

  await providersChanged(true);
  expect(listener).not.toHaveBeenCalled();
});

test('se désabonner arrête l’écoute', async () => {
  const unsubscribe = onLocationEnabled(jest.fn());
  expect(providersListener).not.toBeNull();
  unsubscribe();
  expect(providersListener).toBeNull();
});
