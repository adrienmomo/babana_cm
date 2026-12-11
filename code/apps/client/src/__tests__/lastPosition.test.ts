// 11 décembre : la dernière position lue par le GPS est gardée sur le téléphone -- l'accueil rouvre
// dessus. Jamais envoyée ni prise pour départ ; effacée à la fin de la session.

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
import { loadLastPosition, rememberPosition } from '../lastPosition';

// Abonné une fois, au chargement du module (même patron que `realtime.ts`).
const sessionLost = (onSessionLost as jest.Mock).mock.calls[0]![0] as () => void;
const settle = () => new Promise<void>((resolve) => setImmediate(() => resolve()));

beforeEach(() => mockStore.clear());

test('rien de gardé : null ; une valeur illisible : null', async () => {
  await expect(loadLastPosition()).resolves.toBeNull();
  mockStore.set('babana.client.lastPosition', '{pas du json');
  await expect(loadLastPosition()).resolves.toBeNull();
});

test('une position gardée se relit telle quelle', async () => {
  rememberPosition({ latitude: 4.05, longitude: 9.7 });
  await settle();
  await expect(loadLastPosition()).resolves.toEqual({ latitude: 4.05, longitude: 9.7 });
});

test('fin de session : effacée', async () => {
  rememberPosition({ latitude: 4.05, longitude: 9.7 });
  await settle();
  sessionLost();
  await settle();
  await expect(loadLastPosition()).resolves.toBeNull();
});
