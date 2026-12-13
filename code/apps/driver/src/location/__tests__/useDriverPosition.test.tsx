import React from 'react';
import { AppState, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

// 11 décembre : la position du chauffeur est lue et affichée en continu, en ligne comme hors ligne ;
// seule la moto change (grise hors ligne). Ce qui part au serveur ne passe pas par ici.

type Fix = { latitude: number; longitude: number; accuracyMeters?: number };
let mockTrackerState = 'offline';
let mockStateListener: ((state: string) => void) | null = null;
let mockDisplayListener: ((fix: Fix) => void) | null = null;
let mockCaptureListener: ((fix: Fix) => void) | null = null;
const mockGetCurrentPosition = jest.fn<Promise<Fix | null>, []>();
jest.mock('..', () => ({
  getCurrentPosition: () => mockGetCurrentPosition(),
  locationTracker: {
    getState: () => mockTrackerState,
    subscribeState: (listener: (state: string) => void) => {
      mockStateListener = listener;
      return () => {
        mockStateListener = null;
      };
    },
    // Les relevés de la capture (ceux qui partent), qui continuent en arrière-plan en ligne.
    subscribeFix: (listener: (fix: Fix) => void) => {
      mockCaptureListener = listener;
      return () => {
        mockCaptureListener = null;
      };
    },
  },
  // Les relevés de la capture (envoyés), qui continuent en arrière-plan quand le chauffeur est en ligne.
  watchPhonePosition: (listener: (fix: Fix) => void) => {
    mockDisplayListener = listener;
    return () => {
      mockDisplayListener = null;
    };
  },
}));

// 11 décembre : la dernière position lue, gardée sur le téléphone -- jamais envoyée.
const mockLoadLastPosition = jest.fn<Promise<Fix | null>, []>();
const mockRememberPosition = jest.fn();
const mockFlushLastPosition = jest.fn();
jest.mock('../lastPosition', () => ({
  loadLastPosition: () => mockLoadLastPosition(),
  rememberPosition: (position: Fix) => mockRememberPosition(position),
  flushLastPosition: () => mockFlushLastPosition(),
}));

let appStateListener: ((state: string) => void) | null = null;
jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, listener: (state: string) => void) => {
  appStateListener = listener;
  return { remove: () => undefined };
}) as never);

import { useDriverPosition } from '../useDriverPosition';

function Probe({ onScreen }: { onScreen: boolean }) {
  const { position, live, fresh } = useDriverPosition(onScreen);
  return <Text testID="probe">{JSON.stringify({ position, live, fresh })}</Text>;
}

const rendered: ReactTestRenderer[] = [];
async function render(onScreen = true) {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<Probe onScreen={onScreen} />);
  });
  rendered.push(root);
  return root;
}
const read = (root: ReactTestRenderer) => JSON.parse(root.root.findByProps({ testID: 'probe' }).props.children as string);

beforeEach(() => {
  mockTrackerState = 'offline';
  mockStateListener = null;
  mockDisplayListener = null;
  mockCaptureListener = null;
  appStateListener = null;
  mockGetCurrentPosition.mockResolvedValue(null);
  mockLoadLastPosition.mockResolvedValue(null);
  mockRememberPosition.mockClear();
  mockFlushLastPosition.mockClear();
});
afterEach(async () => {
  await act(async () => {
    for (const root of rendered.splice(0)) root.unmount();
  });
});

test('hors ligne : la position lue à l’ouverture, puis chaque position du téléphone', async () => {
  mockGetCurrentPosition.mockResolvedValue({ latitude: 4.05, longitude: 9.7 });
  const root = await render();
  expect(read(root)).toEqual({ position: { latitude: 4.05, longitude: 9.7 }, live: false, fresh: true });

  await act(async () => {
    mockDisplayListener?.({ latitude: 4.06, longitude: 9.7 });
  });
  expect(read(root).position).toEqual({ latitude: 4.06, longitude: 9.7 });
});

test('localisation coupée à l’ouverture : la carte attend, puis prend la première position livrée', async () => {
  const root = await render();
  expect(read(root).position).toBeNull();
  expect(mockDisplayListener).not.toBeNull();

  await act(async () => {
    mockDisplayListener?.({ latitude: 4.07, longitude: 9.7 });
  });
  expect(read(root).position).toEqual({ latitude: 4.07, longitude: 9.7 });
});

test('en ligne : toujours chaque position du téléphone, et `live` le dit ; hors ligne de nouveau, plus `live`', async () => {
  const root = await render();
  await act(async () => {
    mockStateListener?.('online_idle');
  });
  expect(read(root).live).toBe(true);
  await act(async () => {
    mockDisplayListener?.({ latitude: 4.08, longitude: 9.7 });
  });
  expect(read(root).position).toEqual({ latitude: 4.08, longitude: 9.7 });

  await act(async () => {
    mockStateListener?.('offline');
  });
  expect(read(root).live).toBe(false);
  expect(mockDisplayListener).not.toBeNull();
});

test('accueil hors de l’écran : aucun abonnement d’affichage', async () => {
  await render(false);
  expect(mockDisplayListener).toBeNull();
});

describe('11 décembre : rouvrir sur la dernière position, n’envoyer que du frais', () => {
  test('la dernière position gardée s’affiche à l’ouverture, pas fraîche (moto grise), jusqu’à une position du GPS', async () => {
    mockLoadLastPosition.mockResolvedValue({ latitude: 4.04, longitude: 9.69 });
    const root = await render();
    expect(read(root)).toEqual({ position: { latitude: 4.04, longitude: 9.69 }, live: false, fresh: false });

    await act(async () => {
      mockDisplayListener?.({ latitude: 4.05, longitude: 9.7 });
    });
    expect(read(root)).toMatchObject({ position: { latitude: 4.05, longitude: 9.7 }, fresh: true });
  });

  test('une position fraîche déjà là n’est jamais remplacée par la position gardée', async () => {
    let resolveSaved: ((fix: Fix | null) => void) | null = null;
    mockLoadLastPosition.mockReturnValue(new Promise((resolve) => (resolveSaved = resolve)));
    mockGetCurrentPosition.mockResolvedValue({ latitude: 4.05, longitude: 9.7 });
    const root = await render();
    await act(async () => {
      resolveSaved?.({ latitude: 4.04, longitude: 9.69 });
    });
    expect(read(root)).toMatchObject({ position: { latitude: 4.05, longitude: 9.7 }, fresh: true });
  });

  test('chaque position fraîche est confiée au stockage du téléphone', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: 4.05, longitude: 9.7 });
    await render();
    await act(async () => {
      mockDisplayListener?.({ latitude: 4.06, longitude: 9.7 });
    });
    expect(mockRememberPosition).toHaveBeenCalledWith({ latitude: 4.05, longitude: 9.7 });
    expect(mockRememberPosition).toHaveBeenLastCalledWith({ latitude: 4.06, longitude: 9.7 });
  });

  test('en ligne, les relevés de la capture tiennent la position à jour, même l’accueil hors de l’écran', async () => {
    const root = await render(false);
    await act(async () => {
      mockStateListener?.('online_idle');
      mockCaptureListener?.({ latitude: 4.09, longitude: 9.7 });
    });
    expect(read(root)).toEqual({ position: { latitude: 4.09, longitude: 9.7 }, live: true, fresh: true });
  });

  test('en arrière-plan : la position est gardée ; hors ligne, elle n’est plus fraîche au retour (moto grise)', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: 4.05, longitude: 9.7 });
    const root = await render();
    await act(async () => {
      appStateListener?.('background');
    });
    expect(mockFlushLastPosition).toHaveBeenCalledTimes(1);
    expect(mockDisplayListener).toBeNull();
    await act(async () => {
      appStateListener?.('active');
    });
    expect(read(root)).toMatchObject({ position: { latitude: 4.05, longitude: 9.7 }, fresh: false });
    expect(mockDisplayListener).not.toBeNull();
  });

  test('en ligne, l’arrière-plan ne rend pas la position périmée : la capture continue', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: 4.05, longitude: 9.7 });
    const root = await render();
    await act(async () => {
      mockStateListener?.('online_idle');
      appStateListener?.('background');
    });
    await act(async () => {
      appStateListener?.('active');
    });
    expect(read(root).fresh).toBe(true);
  });
});

// 13 décembre : la position combinée des services Google arrive à quelques centaines de mètres près
// avant que le GPS ne capte les satellites. L'accueil le dit (« Position imprécise »), sans rien bloquer.
describe('13 décembre : la précision de la dernière position du téléphone', () => {
  function AccuracyProbe() {
    const { accuracyMeters } = useDriverPosition(true);
    return <Text testID="accuracy">{JSON.stringify(accuracyMeters)}</Text>;
  }
  const accuracy = (root: ReactTestRenderer) =>
    JSON.parse(root.root.findByProps({ testID: 'accuracy' }).props.children as string);

  test('celle de chaque position du téléphone, puis des relevés de la capture ; inconnue avant', async () => {
    let root!: ReactTestRenderer;
    await act(async () => {
      root = create(<AccuracyProbe />);
    });
    rendered.push(root);
    expect(accuracy(root)).toBeNull();

    await act(async () => {
      mockDisplayListener?.({ latitude: 4.09, longitude: 9.74, accuracyMeters: 800 });
    });
    expect(accuracy(root)).toBe(800);

    await act(async () => {
      mockCaptureListener?.({ latitude: 4.09, longitude: 9.74, accuracyMeters: 9 });
    });
    expect(accuracy(root)).toBe(9);
  });
});
