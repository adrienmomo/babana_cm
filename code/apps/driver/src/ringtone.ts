import { NativeModules } from 'react-native';
import { getPreferences, RINGTONE_VOLUME_LEVELS } from './preferences';

/**
 * Sonnerie d'une proposition (15 novembre) : le mp3 fourni par le maître d'ouvrage
 * (`android/app/src/main/res/raw/proposal_ringtone.mp3` -- un son provisoire en attendant), en
 * boucle, au volume des alarmes, jusqu'à la réponse ou l'expiration. Android seulement : ailleurs
 * (iOS, tests) rien ne sonne, sans erreur.
 */
interface RingtoneNativeModule {
  /** `volume` : fraction du volume des alarmes (0..1) ; `vibrate` : vibrations avec le son. */
  start(maxDurationMs: number, volume: number, vibrate: boolean): void;
  stop(): void;
}

function native(): RingtoneNativeModule | undefined {
  return (NativeModules as { BabanaRingtone?: RingtoneNativeModule }).BabanaRingtone;
}

/** Sans échéance connue : au plus ce temps (une proposition expire en 30 s par défaut). */
export const RINGTONE_DEFAULT_MAX_MS = 45_000;
const RINGTONE_MIN_MS = 5_000;
const RINGTONE_MAX_MS = 60_000;

/** Durée de sonnerie jusqu'à l'échéance de la proposition, bornée (une horloge de téléphone dérive). */
export function ringDurationMs(expiresAt: string | null | undefined, nowMs: number = Date.now()): number {
  const at = expiresAt ? Date.parse(expiresAt) : NaN;
  if (Number.isNaN(at)) return RINGTONE_DEFAULT_MAX_MS;
  return Math.min(RINGTONE_MAX_MS, Math.max(RINGTONE_MIN_MS, at - nowMs));
}

/** Volume et vibrations : ceux choisis dans les Paramètres (20 décembre, `preferences.ts`). */
export function startProposalRingtone(expiresAt?: string | null): void {
  const { ringtoneVolume, ringtoneVibrate } = getPreferences();
  native()?.start(ringDurationMs(expiresAt), RINGTONE_VOLUME_LEVELS[ringtoneVolume], ringtoneVibrate);
}

/** « Tester la sonnerie » (Paramètres) : quelques secondes, au volume choisi. */
export const RINGTONE_TEST_MS = 3_000;

export function testProposalRingtone(): void {
  const { ringtoneVolume, ringtoneVibrate } = getPreferences();
  native()?.start(RINGTONE_TEST_MS, RINGTONE_VOLUME_LEVELS[ringtoneVolume], ringtoneVibrate);
}

export function stopProposalRingtone(): void {
  native()?.stop();
}
