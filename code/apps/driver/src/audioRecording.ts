import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, createDriverAudioUploader, generateIdempotencyKey, type DriverAudioUploader } from '@babana/api-client';
import { API_BASE_URL, AUDIO_RECORDING_MAX_MS } from '../config';
import { authClient } from './auth';
import { t } from '@babana/i18n';

/**
 * Enregistrement audio du centre de sécurité (28 novembre) : en cas de conflit, le chauffeur
 * lance l'enregistrement, l'arrête, et le fichier part au back-office -- rattaché à la course s'il
 * y en a une. La supervision l'écoute.
 *
 * - Android seulement (`BabanaAudioRecorder`, module natif de l'app, aucune dépendance) : sans le
 *   module, l'option n'est pas proposée -- absente, jamais inerte.
 * - Un seul enregistrement à la fois, partagé par les deux endroits où le bouton de sécurité
 *   existe (carte au repos, panneau de course) : l'état vit ici, pas dans un écran.
 * - Hors connexion, le fichier attend dans une file locale et repart au prochain passage
 *   (`flushAudioQueue`) ; le serveur reconnaît un renvoi à son `clientId`.
 */

interface RecorderNativeModule {
  start(maxDurationMs: number): Promise<null>;
  stop(): Promise<{ uri: string; durationMs: number; sizeBytes: number } | null>;
  delete(uri: string): void;
}

export interface PendingAudioUpload {
  clientId: string;
  uri: string;
  recordedAt: string;
  durationSeconds: number;
  rideId: string | null;
}

export type RecordingState =
  | { status: 'idle'; lastOutcome: 'sent' | 'queued' | 'denied' | 'failed' | null }
  | { status: 'recording'; startedAtMs: number; rideId: string | null };

const QUEUE_KEY = 'babana.audioUploadQueue';

function native(): RecorderNativeModule | undefined {
  if (Platform.OS !== 'android') return undefined;
  return (NativeModules as { BabanaAudioRecorder?: RecorderNativeModule }).BabanaAudioRecorder;
}

export function isAudioRecordingAvailable(): boolean {
  return native() !== undefined;
}

let state: RecordingState = { status: 'idle', lastOutcome: null };
const listeners = new Set<(next: RecordingState) => void>();
let maxTimer: ReturnType<typeof setTimeout> | null = null;

function setState(next: RecordingState): void {
  state = next;
  listeners.forEach((listener) => listener(next));
}

export function getRecordingState(): RecordingState {
  return state;
}

export function subscribeRecording(listener: (next: RecordingState) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let uploader: DriverAudioUploader | null = null;
function defaultUploader(): DriverAudioUploader {
  uploader ??= createDriverAudioUploader({
    baseUrl: API_BASE_URL,
    getAccessToken: () => authClient.getAccessToken(),
    refreshAccessToken: () => authClient.refresh(),
  });
  return uploader;
}

/** Pour les tests. */
export function _setAudioUploaderForTests(next: DriverAudioUploader | null): void {
  uploader = next;
}

export function _resetRecordingForTests(): void {
  if (maxTimer) clearTimeout(maxTimer);
  maxTimer = null;
  state = { status: 'idle', lastOutcome: null };
  listeners.clear();
  flushing = null;
}

async function readQueue(): Promise<PendingAudioUpload[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as PendingAudioUpload[]) : [];
  } catch {
    return [];
  }
}

async function writeQueue(queue: PendingAudioUpload[]): Promise<void> {
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

let flushing: Promise<'sent' | 'queued'> | null = null;

/**
 * Envoie la file, dans l'ordre. Un fichier refusé par le serveur (ApiError : trop gros, type
 * faux) est abandonné -- le renvoyer ne changerait rien ; une erreur réseau arrête le passage et
 * garde le reste pour le suivant. Rend « sent » si la file est vide à la fin.
 */
export function flushAudioQueue(): Promise<'sent' | 'queued'> {
  flushing ??= (async () => {
    try {
      let queue = await readQueue();
      while (queue.length > 0) {
        const item = queue[0]!;
        try {
          await defaultUploader().upload({
            file: { uri: item.uri, name: 'recording.m4a', mimeType: 'audio/mp4' },
            clientId: item.clientId,
            recordedAt: item.recordedAt,
            durationSeconds: item.durationSeconds,
            rideId: item.rideId,
          });
        } catch (error) {
          if (!(error instanceof ApiError) || error.code === 'TOKEN_EXPIRED' || error.status >= 500) {
            return 'queued';
          }
        }
        native()?.delete(item.uri);
        queue = queue.slice(1);
        await writeQueue(queue);
      }
      return 'sent';
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/** Lance l'enregistrement (permission demandée à ce moment-là). */
export async function startRecording(rideId: string | null): Promise<void> {
  const recorder = native();
  if (!recorder || state.status === 'recording') return;
  const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
    title: t('Enregistrement audio'),
    message: t("Babana enregistre la conversation pour que la supervision puisse l'écouter en cas de conflit."),
    buttonPositive: t('Autoriser'),
    buttonNegative: t('Refuser'),
  });
  if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
    setState({ status: 'idle', lastOutcome: 'denied' });
    return;
  }
  try {
    await recorder.start(AUDIO_RECORDING_MAX_MS);
  } catch {
    setState({ status: 'idle', lastOutcome: 'failed' });
    return;
  }
  setState({ status: 'recording', startedAtMs: Date.now(), rideId });
  // Le natif s'arrête seul à la durée maximale ; ce minuteur récupère alors le fichier.
  maxTimer = setTimeout(() => {
    stopRecording().catch(() => undefined);
  }, AUDIO_RECORDING_MAX_MS + 500);
}

/** Arrête, met le fichier en file et tente l'envoi. */
export async function stopRecording(): Promise<void> {
  const recorder = native();
  if (!recorder || state.status !== 'recording') return;
  const { startedAtMs, rideId } = state;
  if (maxTimer) clearTimeout(maxTimer);
  maxTimer = null;
  const result = await recorder.stop().catch(() => null);
  if (!result) {
    setState({ status: 'idle', lastOutcome: 'failed' });
    return;
  }
  const queue = await readQueue();
  queue.push({
    clientId: generateIdempotencyKey(),
    uri: result.uri,
    recordedAt: new Date(startedAtMs).toISOString(),
    durationSeconds: Math.round(result.durationMs / 1000),
    rideId,
  });
  await writeQueue(queue);
  setState({ status: 'idle', lastOutcome: 'queued' });
  const outcome = await flushAudioQueue();
  if (getRecordingState().status === 'idle') setState({ status: 'idle', lastOutcome: outcome });
}
