import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '@babana/api-client';

// 28 novembre : enregistrement audio du centre de sécurité -- module natif Android, file locale
// hors connexion, renvoi idempotent (clientId).

jest.mock('@react-native-async-storage/async-storage', () => {
  let store: Record<string, string> = {};
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => store[key] ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        store[key] = value;
      }),
      clear: () => {
        store = {};
      },
    },
  };
});

jest.mock('../auth', () => ({ authClient: { getAccessToken: () => 'tok', refresh: jest.fn() } }));

const recorder = {
  start: jest.fn(async () => null),
  stop: jest.fn(async () => ({ uri: 'file:///data/files/audio/a.m4a', durationMs: 42_400, sizeBytes: 1000 })),
  delete: jest.fn(),
};
(NativeModules as Record<string, unknown>).BabanaAudioRecorder = recorder;
Platform.OS = 'android';

import {
  _resetRecordingForTests,
  _setAudioUploaderForTests,
  flushAudioQueue,
  getRecordingState,
  isAudioRecordingAvailable,
  startRecording,
  stopRecording,
} from '../audioRecording';

const upload = jest.fn();
const queued = async () => JSON.parse((await AsyncStorage.getItem('babana.audioUploadQueue')) ?? '[]');

beforeEach(() => {
  jest.clearAllMocks();
  (AsyncStorage as unknown as { clear: () => void }).clear();
  _resetRecordingForTests();
  _setAudioUploaderForTests({ upload });
  upload.mockResolvedValue({ id: 1, clientId: 'x', recordedAt: '2026-11-28T10:00:00+00:00' });
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
});

// Le minuteur de durée maximale (dix minutes) ne doit pas survivre à un test.
afterEach(() => _resetRecordingForTests());

test('disponible seulement avec le module natif', () => {
  expect(isAudioRecordingAvailable()).toBe(true);
});

test('lance, arrête, envoie avec la course, puis supprime le fichier local', async () => {
  await startRecording('ride-7');
  expect(recorder.start).toHaveBeenCalled();
  expect(getRecordingState().status).toBe('recording');

  await stopRecording();
  expect(upload).toHaveBeenCalledTimes(1);
  const sent = upload.mock.calls[0][0];
  expect(sent.rideId).toBe('ride-7');
  expect(sent.durationSeconds).toBe(42);
  expect(sent.file).toEqual({ uri: 'file:///data/files/audio/a.m4a', name: 'recording.m4a', mimeType: 'audio/mp4' });
  expect(sent.clientId).toMatch(/[0-9a-f-]{36}/);
  expect(recorder.delete).toHaveBeenCalledWith('file:///data/files/audio/a.m4a');
  expect(await queued()).toEqual([]);
  expect(getRecordingState()).toEqual({ status: 'idle', lastOutcome: 'sent' });
});

test('micro refusé : rien ne démarre, et le refus est dit', async () => {
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
  await startRecording(null);
  expect(recorder.start).not.toHaveBeenCalled();
  expect(getRecordingState()).toEqual({ status: 'idle', lastOutcome: 'denied' });
});

test('hors connexion : le fichier reste en file, puis repart avec le même clientId', async () => {
  upload.mockRejectedValueOnce(new TypeError('Network request failed'));
  await startRecording(null);
  await stopRecording();
  expect(getRecordingState()).toEqual({ status: 'idle', lastOutcome: 'queued' });
  const [pending] = await queued();
  expect(recorder.delete).not.toHaveBeenCalled();

  await expect(flushAudioQueue()).resolves.toBe('sent');
  expect(upload.mock.calls[1][0].clientId).toBe(pending.clientId);
  expect(await queued()).toEqual([]);
});

test('un fichier refusé par le serveur est abandonné ; une erreur serveur le garde', async () => {
  upload.mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', 'x', 500));
  await startRecording(null);
  await stopRecording();
  expect(await queued()).toHaveLength(1);

  upload.mockRejectedValueOnce(new ApiError('DOCUMENT_TYPE_MISMATCH', 'x', 400));
  await expect(flushAudioQueue()).resolves.toBe('sent');
  expect(await queued()).toEqual([]);
  expect(recorder.delete).toHaveBeenCalled();
});

test('un second démarrage pendant un enregistrement ne fait rien', async () => {
  await startRecording(null);
  await startRecording(null);
  expect(recorder.start).toHaveBeenCalledTimes(1);
});
