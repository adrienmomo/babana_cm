import {
  Linking,
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
  type Permission,
} from 'react-native';
import type { http } from '@babana/contracts';
import { apiClient } from './auth';

/**
 * Ce qui empêche le passage en ligne (1er décembre), réuni en une liste : l'accueil grise la
 * bascule et « Course directe », affiche la barre rouge, et « Pour passer en ligne » propose une
 * action par ligne.
 *
 * Deux sources, jamais mélangées :
 * - **le téléphone** -- localisation coupée, position refusée, position en arrière-plan refusée.
 *   Le serveur ne peut pas le savoir ; sans elles, un chauffeur « en ligne » n'envoie aucune
 *   position et ne reçoit aucune course (D84) ;
 * - **le serveur** -- `GET /drivers/me/availability`, chaque motif tel qu'Odoo le décide
 *   (invariant 3 : rien n'est recalculé ici). Hors connexion, la dernière liste connue reste ;
 *   jamais lue, elle ne bloque rien -- le serveur refuse de toute façon au glissement.
 */

export type DeviceBlockerCode =
  | 'LOCATION_DISABLED'
  | 'LOCATION_PERMISSION'
  | 'BACKGROUND_LOCATION_PERMISSION';

export type OnlineBlocker =
  | { source: 'device'; code: DeviceBlockerCode }
  | { source: 'server'; code: string; message: string };

export interface OnlineReadiness {
  blockers: OnlineBlocker[];
}

interface LocationStatusModule {
  isLocationEnabled(): Promise<boolean>;
}

function nativeModule(): LocationStatusModule | null {
  const native = (
    NativeModules as { BabanaOnlineService?: LocationStatusModule }
  ).BabanaOnlineService;
  return Platform.OS === 'android' &&
    native &&
    typeof native.isLocationEnabled === 'function'
    ? native
    : null;
}

const FINE = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION as Permission;
const BACKGROUND = PermissionsAndroid.PERMISSIONS
  .ACCESS_BACKGROUND_LOCATION as Permission;
/** La position en arrière-plan est une permission distincte depuis Android 10 (API 29). */
const BACKGROUND_PERMISSION_API = 29;

function needsBackgroundPermission(): boolean {
  return (
    Platform.OS === 'android' &&
    typeof Platform.Version === 'number' &&
    Platform.Version >= BACKGROUND_PERMISSION_API
  );
}

/** Les motifs du téléphone, dans l'ordre où les régler. Android seulement : ailleurs, aucune
 * lecture fiable n'existe dans cette app (iOS, `location/permissions.ts`) -- rien n'est inventé. */
export async function readDeviceBlockers(): Promise<DeviceBlockerCode[]> {
  if (Platform.OS !== 'android') return [];
  const blockers: DeviceBlockerCode[] = [];
  const native = nativeModule();
  if (native && !(await native.isLocationEnabled().catch(() => true)))
    blockers.push('LOCATION_DISABLED');
  const foreground = await PermissionsAndroid.check(FINE).catch(() => false);
  if (!foreground) blockers.push('LOCATION_PERMISSION');
  if (needsBackgroundPermission()) {
    const background = foreground
      ? await PermissionsAndroid.check(BACKGROUND).catch(() => false)
      : false;
    if (!background) blockers.push('BACKGROUND_LOCATION_PERMISSION');
  }
  return blockers;
}

/** Réponse de la fenêtre « activer la localisation » (LocationSettingsModule.kt, 10 décembre). */
type EnableOutcome = 'enabled' | 'denied' | 'unavailable';

interface LocationSettingsModule {
  requestEnable(): Promise<EnableOutcome>;
}

function locationSettings(): LocationSettingsModule | null {
  const native = (
    NativeModules as { BabanaLocationSettings?: LocationSettingsModule }
  ).BabanaLocationSettings;
  return native && typeof native.requestEnable === 'function' ? native : null;
}

/** Règle un motif du téléphone : la fenêtre système quand Android la montre encore, sinon les
 * réglages (refus définitif, ou aucune fenêtre possible). Ne lève jamais.
 *
 * La localisation coupée s'allume en un geste depuis le 10 décembre : la fenêtre des services
 * Google, sans quitter l'app. Un refus dans cette fenêtre laisse le chauffeur où il est -- il a dit
 * non ; seule l'absence de fenêtre (pas de services Google) l'envoie dans les réglages. */
export async function resolveDeviceBlocker(
  code: DeviceBlockerCode,
): Promise<void> {
  try {
    if (code === 'LOCATION_DISABLED') {
      const outcome = await (locationSettings()?.requestEnable() ??
        Promise.resolve<EnableOutcome>('unavailable')
      ).catch((): EnableOutcome => 'unavailable');
      if (outcome === 'unavailable')
        await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS');
      return;
    }
    // L'arrière-plan ne se demande qu'après le premier plan (Android le refuse sinon).
    if (!(await PermissionsAndroid.check(FINE))) {
      const result = await PermissionsAndroid.request(FINE);
      if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)
        await Linking.openSettings();
      if (
        code === 'LOCATION_PERMISSION' ||
        result !== PermissionsAndroid.RESULTS.GRANTED
      )
        return;
    }
    if (code === 'BACKGROUND_LOCATION_PERMISSION') {
      const result = await PermissionsAndroid.request(BACKGROUND);
      if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)
        await Linking.openSettings();
    }
  } catch {
    await Linking.openSettings().catch(() => undefined);
  }
}

let state: OnlineReadiness = { blockers: [] };
let serverBlockers: http.OnlineBlocker[] = [];
let deviceBlockers: DeviceBlockerCode[] = [];
const listeners = new Set<(next: OnlineReadiness) => void>();

function publish(): void {
  state = {
    blockers: [
      ...deviceBlockers.map(
        (code): OnlineBlocker => ({ source: 'device', code }),
      ),
      ...serverBlockers.map(
        (blocker): OnlineBlocker => ({ source: 'server', ...blocker }),
      ),
    ],
  };
  listeners.forEach(listener => listener(state));
}

export function getOnlineReadiness(): OnlineReadiness {
  return state;
}

export function subscribeOnlineReadiness(
  listener: (next: OnlineReadiness) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Relit le téléphone (aussitôt) et le serveur (dès qu'il répond). */
export async function refreshOnlineReadiness(): Promise<void> {
  const device = readDeviceBlockers().then(
    next => {
      deviceBlockers = next;
      publish();
    },
    () => undefined,
  );
  const server = Promise.resolve()
    .then(
      () =>
        apiClient.request(
          'getAvailability',
        ) as Promise<http.GetAvailabilityResponse>,
    )
    .then(
      response => {
        serverBlockers = Array.isArray(response?.blockers)
          ? response.blockers
          : serverBlockers;
        publish();
      },
      () => undefined, // hors connexion : la dernière liste connue reste
    );
  await Promise.all([device, server]);
}

/** Localisation activée ou coupée depuis les réglages rapides -- sans que l'app change d'état. */
export function onLocationProvidersChanged(listener: () => void): () => void {
  const native = (NativeModules as { BabanaOnlineService?: object })
    .BabanaOnlineService;
  if (Platform.OS !== 'android' || !native) return () => undefined;
  const subscription = new NativeEventEmitter(
    native as ConstructorParameters<typeof NativeEventEmitter>[0],
  ).addListener('BabanaLocationProvidersChanged', listener);
  return () => subscription.remove();
}

/** Réservé aux tests. */
export function _resetOnlineReadinessForTests(): void {
  state = { blockers: [] };
  serverBlockers = [];
  deviceBlockers = [];
  listeners.clear();
}
