// 11 décembre : « nom à donner » gardé sur le téléphone -- une réouverture hors connexion, qui ne
// peut pas demander le profil au serveur, rouvre quand même sur « Votre nom ».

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
jest.mock('../auth', () => ({ onSessionLost: jest.fn(() => () => undefined) }));

import { onSessionLost } from '../auth';
import { loadNamePending, rememberNamePending } from '../namePending';

const sessionLost = (onSessionLost as jest.Mock).mock.calls[0]![0] as () => void;
const settle = () => new Promise<void>((resolve) => setImmediate(() => resolve()));

beforeEach(() => mockStore.clear());

test('rien de gardé : pas de nom à donner', async () => {
  await expect(loadNamePending()).resolves.toBe(false);
});

test('gardé tant que le nom manque, oublié une fois donné', async () => {
  rememberNamePending(true);
  await settle();
  await expect(loadNamePending()).resolves.toBe(true);
  rememberNamePending(false);
  await settle();
  await expect(loadNamePending()).resolves.toBe(false);
});

test('fin de session : oublié', async () => {
  rememberNamePending(true);
  await settle();
  sessionLost();
  await settle();
  await expect(loadNamePending()).resolves.toBe(false);
});
