import { Linking, NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import { mapGeolocationErrorCode, type LocationRequestOptions, type LocationResult } from './location.types';
import { APP_NAME } from './brand';
import { LOCATION_MAX_AGE_MS } from '../config';
import { t } from '@babana/i18n';

export type { LocationResult, LocationFailureReason, LocationRequestOptions } from './location.types';

/**
 * Position ponctuelle du client (L6-06) -- native (iOS/Android). `location.web.ts` porte
 * l'équivalent web (extension de plateforme résolue par webpack ET par Metro, même mécanisme que le
 * reste du monorepo pour D22 -- aucun `Platform.OS === 'web'` dans un écran).
 *
 * Trois étapes, dans l'ordre où Android les exige : la permission, la localisation du téléphone
 * (allumée en un geste depuis le 10 décembre, `BabanaLocationSettings`), puis le relevé.
 *
 * Un échec ne rejette jamais : `{ status: 'error', reason }` -- l'écran le dit et laisse saisir
 * une adresse. `reason` distingue les causes (doute §2, 23 août) : l'écran ne doit pas les confondre.
 */

/** Réponse de la fenêtre « activer la localisation » (LocationSettingsModule.kt). */
type EnableOutcome = 'enabled' | 'denied' | 'unavailable';

interface LocationSettingsModule {
  requestEnable(): Promise<EnableOutcome>;
  isLocationEnabled(): Promise<boolean>;
  // Événements (`NativeEventEmitter`) : l'écoute des fournisseurs de position.
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

/** Émis par `LocationSettingsModule.kt` quand un fournisseur de position s'allume ou se coupe. */
const PROVIDERS_CHANGED_EVENT = 'BabanaLocationProvidersChanged';

function locationSettings(): LocationSettingsModule | null {
  const native = (NativeModules as { BabanaLocationSettings?: LocationSettingsModule }).BabanaLocationSettings;
  return native && typeof native.requestEnable === 'function' ? native : null;
}

/**
 * La position combinée des services Google (FusedLocationModule.kt, 13 décembre) : Wi-Fi, antennes
 * et GPS, en une ou deux secondes, même à l'intérieur. Ne rejette qu'avec un `code` :
 * `PERMISSION_DENIED`, `TIMEOUT` (rien dans le délai), `UNAVAILABLE`.
 */
interface FusedLocationModule {
  isAvailable(): boolean;
  getCurrentPosition(maxAgeMs: number, timeoutMs: number): Promise<{ latitude: number; longitude: number; accuracy: number }>;
}

/** Sans services Google (certains téléphones) ni module natif (iOS) : `null`, la bibliothèque. */
function fusedLocation(): FusedLocationModule | null {
  const native = (NativeModules as { BabanaFusedLocation?: FusedLocationModule }).BabanaFusedLocation;
  if (!native || typeof native.getCurrentPosition !== 'function') return null;
  try {
    return native.isAvailable() ? native : null;
  } catch {
    return null;
  }
}

function fusedFailureReason(code: unknown): LocationResult & { status: 'error' } {
  if (code === 'PERMISSION_DENIED') return { status: 'error', reason: 'permission-denied' };
  if (code === 'TIMEOUT') return { status: 'error', reason: 'timeout' };
  return { status: 'error', reason: 'position-unavailable' };
}

async function ensurePermission(userInitiated: boolean): Promise<boolean> {
  if (Platform.OS !== 'android') {
    // iOS : la boîte de dialogue système s'affiche au premier appel de getCurrentPosition ;
    // requestAuthorization() la déclenche explicitement plutôt que d'attendre ce premier appel,
    // sans quoi getCurrentPosition échouerait silencieusement avant que l'utilisateur n'ait pu
    // répondre (NSLocationWhenInUseUsageDescription, Info.plist).
    Geolocation.requestAuthorization();
    return true;
  }
  const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION, {
    title: t('Position'),
    message: t('{appName} utilise votre position pour centrer la carte et proposer votre point de départ.', { appName: APP_NAME }),
    buttonPositive: t('Autoriser'),
    buttonNegative: t('Refuser'),
  });
  if (granted === PermissionsAndroid.RESULTS.GRANTED) return true;
  // Refus définitif : Android ne montre plus sa fenêtre. Seul un geste du client (« Activer ») mène
  // aux réglages de l'app -- jamais l'ouverture de l'écran.
  if (granted === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN && userInitiated) {
    await Linking.openSettings().catch(() => undefined);
  }
  return false;
}

/**
 * Juste allumée, la localisation n'a pas encore de fournisseur prêt : le premier relevé échoue
 * (« position indisponible ») une à deux secondes. Vu sur l'émulateur le 10 décembre, et dans la
 * vidéo de référence (sa « Votre position » fraîchement allumée était ignorée). Quelques nouveaux
 * essais, seulement dans ce cas, dans la même enveloppe que le délai d'un relevé.
 */
const JUST_ENABLED_FIX_ATTEMPTS = 4;
const JUST_ENABLED_RETRY_DELAY_MS = 1_500;
const FIX_TIMEOUT_MS = 10_000;

type LocationState = 'on' | 'just-enabled' | 'off';

/**
 * La localisation du téléphone, allumée en un geste (10 décembre) : la fenêtre des services Google,
 * sans quitter l'app. Faute de fenêtre possible (pas de services Google, iOS), les réglages du
 * système -- seulement sur un geste du client.
 */
async function ensureLocationOn(userInitiated: boolean): Promise<LocationState> {
  const settings = locationSettings();
  if (!settings) return 'on'; // rien pour le savoir ici : le relevé le dira
  if (await settings.isLocationEnabled().catch(() => false)) return 'on';
  const outcome = await settings.requestEnable().catch((): EnableOutcome => 'unavailable');
  if (outcome === 'enabled') return 'just-enabled';
  if (outcome === 'denied') return 'off';
  const enabled = await settings.isLocationEnabled().catch(() => true);
  if (!enabled && userInitiated) {
    await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(() => undefined);
  }
  return enabled ? 'on' : 'off';
}

/**
 * Le relevé. Jusqu'au 13 décembre, la bibliothèque n'écoutait que les satellites (haute précision
 * = le seul GPS d'Android) : à l'intérieur, plusieurs minutes, et le client voyait « La
 * localisation prend du temps ». Désormais les services Google quand le téléphone les a ; la
 * bibliothèque sinon. Dans les deux cas, une position connue depuis moins de `LOCATION_MAX_AGE_MS`
 * est reprise sans attendre.
 */
function readPosition(): Promise<LocationResult> {
  const fused = fusedLocation();
  if (fused) {
    return fused.getCurrentPosition(LOCATION_MAX_AGE_MS, FIX_TIMEOUT_MS).then(
      (fix): LocationResult => ({ status: 'success', position: { latitude: fix.latitude, longitude: fix.longitude } }),
      (error: { code?: unknown } | undefined) => fusedFailureReason(error?.code)
    );
  }
  return new Promise((resolve) => {
    Geolocation.getCurrentPosition(
      (position) =>
        resolve({
          status: 'success',
          position: { latitude: position.coords.latitude, longitude: position.coords.longitude },
        }),
      (error) => resolve({ status: 'error', reason: mapGeolocationErrorCode(error?.code) }),
      { enableHighAccuracy: true, timeout: FIX_TIMEOUT_MS, maximumAge: LOCATION_MAX_AGE_MS }
    );
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function getCurrentPosition(options: LocationRequestOptions = {}): Promise<LocationResult> {
  const userInitiated = options.userInitiated ?? false;
  if (!(await ensurePermission(userInitiated))) return { status: 'error', reason: 'permission-denied' };
  const state = await ensureLocationOn(userInitiated);
  if (state === 'off') return { status: 'error', reason: 'location-disabled' };

  // Allumée par la fenêtre, ou juste avant hors de l'app (`justEnabled`, 11 décembre).
  const justEnabled = state === 'just-enabled' || options.justEnabled === true;
  let result = await readPosition();
  for (
    let attempt = 1;
    justEnabled &&
    attempt < JUST_ENABLED_FIX_ATTEMPTS &&
    result.status === 'error' &&
    result.reason === 'position-unavailable';
    attempt += 1
  ) {
    await wait(JUST_ENABLED_RETRY_DELAY_MS);
    result = await readPosition();
  }
  return result;
}

/**
 * La localisation du téléphone vient d'être allumée hors de l'app (11 décembre) -- réglages
 * rapides, réglages du système : prévenu sur-le-champ, au lieu d'afficher « coupée » jusqu'au
 * prochain geste. Android annonce un changement par fournisseur (GPS, réseau…) : seul le passage
 * de coupée à allumée appelle `listener`, une fois. Sans module natif : jamais.
 */
export function onLocationEnabled(listener: () => void): () => void {
  const native = locationSettings();
  if (!native) return () => undefined;
  let wasEnabled: boolean | null = null;
  native.isLocationEnabled().then(
    (enabled) => {
      if (wasEnabled === null) wasEnabled = enabled;
    },
    () => undefined
  );
  const subscription = new NativeEventEmitter(native).addListener(PROVIDERS_CHANGED_EVENT, () => {
    native.isLocationEnabled().then(
      (enabled) => {
        const turnedOn = enabled && wasEnabled !== true;
        wasEnabled = enabled;
        if (turnedOn) listener();
      },
      () => undefined
    );
  });
  return () => subscription.remove();
}
