import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

// 28 novembre : « Conflit » du centre de sécurité -- l'état vient de `audioRecording.ts`
// (testé à part, src/__tests__/audioRecording.test.ts) ; ici, ce que la feuille en montre.

jest.mock('../EmergencyButton', () => ({ EmergencyButton: () => null }));

type Listener = (next: unknown) => void;
let mockState: unknown = { status: 'idle', lastOutcome: null };
let mockAvailable = true;
const mockListeners = new Set<Listener>();
const mockStart = jest.fn(async () => undefined);
const mockStop = jest.fn(async () => undefined);
const mockFlush = jest.fn(async () => 'sent');
jest.mock('../../audioRecording', () => ({
  isAudioRecordingAvailable: () => mockAvailable,
  getRecordingState: () => mockState,
  subscribeRecording: (listener: Listener) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
  startRecording: (...args: unknown[]) => mockStart(...(args as [])),
  stopRecording: () => mockStop(),
  flushAudioQueue: () => mockFlush(),
}));

import { SecurityCenter } from '../SecurityCenter';

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockListeners.clear();
  mockState = { status: 'idle', lastOutcome: null };
  mockAvailable = true;
  jest.clearAllMocks();
});

async function render(rideId: string | null = null) {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<SecurityCenter rideId={rideId} getPosition={async () => null} />);
  });
  roots.push(root);
  return root;
}

const has = (root: ReactTestRenderer, testID: string) =>
  root.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID).length > 0;
const label = (root: ReactTestRenderer) =>
  has(root, 'security-button-icon') ? 'bouclier' : root.root.findByProps({ testID: 'security-button-label' }).props.children;

async function press(root: ReactTestRenderer, testID: string) {
  await act(async () => {
    root.root.findByProps({ testID }).props.onPress();
  });
}

function emit(next: unknown) {
  mockState = next;
  act(() => mockListeners.forEach((listener) => listener(next)));
}

test('« Conflit » lance l’enregistrement, rattaché à la course, et referme la feuille', async () => {
  const root = await render('ride-3');
  await press(root, 'security-button');
  await press(root, 'security-record-audio');
  expect(mockStart).toHaveBeenCalledWith('ride-3');
  expect(has(root, 'security-sheet')).toBe(false);
});

test('pendant l’enregistrement, le bouton dit REC et la feuille propose d’arrêter', async () => {
  const root = await render();
  emit({ status: 'recording', startedAtMs: Date.now() - 65_000, rideId: null });
  expect(label(root)).toBe('REC');
  await press(root, 'security-button');
  const title = root.root.findByProps({ testID: 'security-record-audio' }).findAllByType(require('react-native').Text)[0]!.props.children;
  expect(title).toBe("Arrêter l'enregistrement · 01:05");
  await press(root, 'security-record-audio');
  expect(mockStop).toHaveBeenCalled();
  emit({ status: 'idle', lastOutcome: 'queued' });
  expect(label(root)).toBe('bouclier');
  expect(root.root.findByProps({ testID: 'security-record-audio-subtitle' }).props.children).toBe(
    'Dernier enregistrement en attente du réseau'
  );
});

test('au repos, le bouton montre le bouclier', async () => {
  const root = await render();
  expect(label(root)).toBe('bouclier');
});

test('ce qui attend dans la file repart dès que le bouton est monté', async () => {
  await render();
  expect(mockFlush).toHaveBeenCalled();
});

test('sans module natif (iOS), l’option n’existe pas', async () => {
  mockAvailable = false;
  const root = await render();
  await press(root, 'security-button');
  expect(has(root, 'security-record-audio')).toBe(false);
  expect(mockFlush).not.toHaveBeenCalled();
});
