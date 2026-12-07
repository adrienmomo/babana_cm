import type { realtime } from '@babana/contracts';
import { asDriverId, asRideId } from '@babana/navigation';
import type { ClientParamList, RidePoint } from './navigation/types';
import { onRealtimeMessage } from './realtime';

/**
 * Reprise du suivi après une relance de l'app (14 novembre) : le client dont la course est
 * affectée ou en cours revenait à l'accueil, et ne voyait plus sa moto. `session.synced` porte
 * désormais sa course (`clientRide`, envoyé à chaque connexion) : ce module, indépendant des
 * écrans comme dans l'app Chauffeur (`proposalWatch.ts`), rouvre le suivi par-dessus l'accueil.
 *
 * Et l'attente (7 décembre, version 3 publiée) : fermée pendant la recherche, l'app rouvrait
 * l'accueil -- la course y restait invisible, impossible à annuler, et chaque nouvelle commande
 * était refusée (une course active par client). `clientPendingRide` rouvre l'attente.
 *
 * Rien n'est deviné ici (invariant 3) : l'état vient du serveur, les points et le chauffeur aussi.
 */

export type TrackingParams = ClientParamList['Tracking'];
export type WaitingParams = ClientParamList['Waiting'];

const UNNAMED_POINT = 'Point choisi sur la carte';

function point(raw: { latitude: number; longitude: number; label: string | null }): RidePoint {
  return { position: { latitude: raw.latitude, longitude: raw.longitude }, label: raw.label ?? UNNAMED_POINT };
}

/** Le suivi à rouvrir, ou `null` : pas de course à suivre, ou course pas encore affectée. */
export function trackingParamsFrom(message: realtime.ServerToClientMessage): TrackingParams | null {
  if (message.type !== 'session.synced') return null;
  const { activeRideId, activeRideState, clientRide } = message.payload;
  if (!activeRideId || !clientRide) return null;
  if (activeRideState !== 'assigned' && activeRideState !== 'in_progress') return null;
  return {
    rideId: asRideId(activeRideId),
    origin: point(clientRide.origin),
    destination: point(clientRide.destination),
    driver: { ...clientRide.driver, driverId: asDriverId(clientRide.driver.driverId) },
  };
}

/** L'attente à rouvrir, ou `null` : pas de course qui cherche encore un chauffeur. */
export function waitingParamsFrom(message: realtime.ServerToClientMessage): WaitingParams | null {
  if (message.type !== 'session.synced') return null;
  const { activeRideId, activeRideState, clientPendingRide } = message.payload;
  if (!activeRideId || !clientPendingRide) return null;
  if (activeRideState !== 'requested' && activeRideState !== 'proposed' && activeRideState !== 'rejected') return null;
  return {
    rideId: asRideId(activeRideId),
    origin: point(clientPendingRide.origin),
    destination: point(clientPendingRide.destination),
    stops: clientPendingRide.stops.map(point),
    amount: clientPendingRide.amount,
    requestedAt: Date.parse(clientPendingRide.requestedAt),
    resumedState: activeRideState,
  };
}

export interface ResumeNavigation {
  isReady(): boolean;
  /** L'écran affiché et ses paramètres, pour ne pas rouvrir un suivi déjà à l'écran. */
  currentRoute(): { name: string; params?: unknown } | undefined;
  openTracking(params: TrackingParams): void;
  openWaiting(params: WaitingParams): void;
}

type ResumeTarget = { screen: 'Tracking'; params: TrackingParams } | { screen: 'Waiting'; params: WaitingParams };

let pending: ResumeTarget | null = null;

/** Décision : ouvrir l'écran de la course, ou le garder pour quand la navigation sera prête. */
function resume(target: ResumeTarget, navigation: ResumeNavigation): void {
  if (!navigation.isReady()) {
    pending = target;
    return;
  }
  const route = navigation.currentRoute();
  const shown =
    route?.name === target.screen && (route.params as { rideId?: string } | undefined)?.rideId === target.params.rideId;
  if (shown) return; // simple reconnexion : l'écran de cette course sait déjà où il en est
  if (target.screen === 'Tracking') navigation.openTracking(target.params);
  else navigation.openWaiting(target.params);
}

export function resumeTracking(params: TrackingParams, navigation: ResumeNavigation): void {
  resume({ screen: 'Tracking', params }, navigation);
}

export function resumeWaiting(params: WaitingParams, navigation: ResumeNavigation): void {
  resume({ screen: 'Waiting', params }, navigation);
}

/** À appeler quand la navigation devient prête (`NavigationContainer.onReady`). */
export function flushPendingResume(navigation: ResumeNavigation): void {
  const target = pending;
  pending = null;
  if (target) resume(target, navigation);
}

let started = false;

/** Point d'accroche unique (`navigation/index.tsx`). Idempotent. */
export function startRideResume(navigation: ResumeNavigation): void {
  if (started) return;
  started = true;
  onRealtimeMessage((message) => {
    const tracking = trackingParamsFrom(message);
    if (tracking) {
      resumeTracking(tracking, navigation);
      return;
    }
    const waiting = waitingParamsFrom(message);
    if (waiting) resumeWaiting(waiting, navigation);
  });
}
