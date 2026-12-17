import React from 'react';
import { TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { asRideId } from '@babana/navigation';

// Seuils de l'arrêt volontairement éloignés des valeurs par défaut : le test prouve que la saisie
// suit la configuration (invariant 5), pas une constante écrite dans l'écran.
jest.mock('../../../config', () => ({
  ...jest.requireActual('../../../config'),
  CHAT_STOP_MAX_SPEED_MPS: 2,
  CHAT_STOP_MAX_ACCURACY_METERS: 100,
  CHAT_STOP_FIX_MAX_AGE_MS: 5_000,
}));

const mockRequest = jest.fn();
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
}));

jest.mock('../../realtime', () => ({
  onRealtimeMessage: () => () => undefined,
  onRealtimeConnectionStateChange: () => () => undefined,
  realtimeClient: { getState: () => 'connected', send: jest.fn() },
}));

jest.mock('../../push/firebase', () => ({ onRideChatNotification: () => () => undefined }));

let mockRideFixListener: ((fix: unknown) => void) | null = null;
jest.mock('../../location/tracker', () => ({
  locationTracker: {
    subscribeRideFix: (listener: (fix: unknown) => void) => {
      mockRideFixListener = listener;
      return () => { mockRideFixListener = null; };
    },
  },
}));

import { RideChat } from '../RideChat';

const fix = (speedMetersPerSecond: number | null, accuracyMeters: number) => ({
  latitude: 4.05, longitude: 9.7, accuracyMeters, speedMetersPerSecond, recordedAt: Date.now(),
});

function canType(root: ReactTestRenderer) {
  return root.root.findAllByType(TextInput).length === 1;
}

describe('RideChat chauffeur : saisie seulement à l’arrêt, selon la configuration', () => {
  let root: ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    mockRequest.mockResolvedValue({
      messages: [], nextBefore: null, writable: true, unread: 0, interlocutor: 'Awa Test',
    });
  });

  afterEach(async () => {
    await act(async () => { root?.unmount(); });
    root = undefined;
    jest.useRealTimers();
  });

  async function open() {
    await act(async () => {
      root = create(<RideChat rideId={asRideId('8c0b4f7e-6a43-4c1c-9d1b-0f2b6f1d2a10')} onClose={jest.fn()} />);
    });
    return root!;
  }

  async function push(value: ReturnType<typeof fix>) {
    await act(async () => { mockRideFixListener?.(value); });
  }

  it('reste verrouillée tant qu’aucun relevé ne dit l’arrêt', async () => {
    const screen = await open();
    expect(canType(screen)).toBe(false);
  });

  it('s’ouvre sous le seuil de vitesse configuré', async () => {
    const screen = await open();
    await push(fix(1.5, 10));
    expect(canType(screen)).toBe(true);
    await push(fix(2.5, 10));
    expect(canType(screen)).toBe(false);
  });

  it('accepte la précision jusqu’au seuil configuré', async () => {
    const screen = await open();
    await push(fix(0, 80));
    expect(canType(screen)).toBe(true);
    await push(fix(0, 120));
    expect(canType(screen)).toBe(false);
  });

  it('refuse un relevé sans vitesse', async () => {
    const screen = await open();
    await push(fix(null, 5));
    expect(canType(screen)).toBe(false);
  });

  it('se reverrouille quand le dernier relevé dépasse l’âge configuré', async () => {
    const screen = await open();
    await push(fix(0, 5));
    expect(canType(screen)).toBe(true);
    await act(async () => { jest.advanceTimersByTime(5_001); });
    expect(canType(screen)).toBe(false);
  });
});
