// 11 décembre : la dernière position lue par le GPS est gardée sur le téléphone -- l'accueil rouvre
// dessus au lieu de Douala. Jamais envoyée ; effacée à la fin de la session.

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStore.delete(key);
    }),
  },
}));

jest.mock('../../auth', () => ({ onSessionLost: jest.fn(() => () => undefined) }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { onSessionLost } from '../../auth';
import { _resetLastPositionForTests, flushLastPosition, loadLastPosition, rememberPosition } from '../lastPosition';

const KEY = 'babana.driver.lastPosition';
// Abonné une fois, au chargement du module (même patron que `realtime.ts`) -- lu avant que
// `beforeEach` n'efface les appels enregistrés.
const sessionLost = (onSessionLost as jest.Mock).mock.calls[0]![0] as () => void;
const settle = () => new Promise<void>((resolve) => setImmediate(() => resolve()));

beforeEach(() => {
  mockStore.clear();
  jest.clearAllMocks();
  _resetLastPositionForTests();
});

test('rien de gardé : null', async () => {
  await expect(loadLastPosition()).resolves.toBeNull();
});

test('la première position est gardée aussitôt, puis au plus une fois par intervalle', async () => {
  rememberPosition({ latitude: 4.05, longitude: 9.7 }, 0);
  rememberPosition({ latitude: 4.051, longitude: 9.7 }, 1_000);
  await settle();
  expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1);
  await expect(loadLastPosition()).resolves.toEqual({ latitude: 4.05, longitude: 9.7 });

  rememberPosition({ latitude: 4.052, longitude: 9.7 }, 30_000);
  await settle();
  await expect(loadLastPosition()).resolves.toEqual({ latitude: 4.052, longitude: 9.7 });
});

test('en partant en arrière-plan, la dernière position non encore gardée l’est', async () => {
  rememberPosition({ latitude: 4.05, longitude: 9.7 }, 0);
  rememberPosition({ latitude: 4.06, longitude: 9.7 }, 1_000);
  flushLastPosition();
  await settle();
  await expect(loadLastPosition()).resolves.toEqual({ latitude: 4.06, longitude: 9.7 });
});

test('une valeur illisible est ignorée', async () => {
  mockStore.set(KEY, '{pas du json');
  await expect(loadLastPosition()).resolves.toBeNull();
  mockStore.set(KEY, JSON.stringify({ latitude: 'x' }));
  await expect(loadLastPosition()).resolves.toBeNull();
});

test('fin de session (déconnexion, session révoquée) : effacée, et plus rien n’est gardé ensuite', async () => {
  rememberPosition({ latitude: 4.05, longitude: 9.7 }, 0);
  rememberPosition({ latitude: 4.06, longitude: 9.7 }, 1_000);
  await settle();
  sessionLost();
  flushLastPosition();
  await settle();
  await expect(loadLastPosition()).resolves.toBeNull();
});
