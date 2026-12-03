import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import type { WebSocket } from 'ws';
import { realtime, http } from '@babana/contracts';
import type { Config } from '../config';
import type { ConnectionContext } from '../ws/auth';
import type { ConnectionRegistry } from '../ws/auth';
import { getRideSession } from './session';
import { getPosition } from '../redis/positions';
import { haversineDistanceMeters } from './validation';
import type { RideRouteRelay } from './route';

interface Subscription {
  rideId: string;
  /** Chauffeur de la course au moment de l'abonnement -- `null` si la course n'est pas celle de
   * ce client : aucune position reçue ne lui sera alors poussée. */
  driverId: string | null;
  timer: NodeJS.Timeout;
  push: () => Promise<void>;
}

/**
 * Abonnements `ride.track` (L3-09) : le client voit la position de son chauffeur, pendant
 * l'approche puis pendant la course. Même patron que `nearby/handler.ts` (un seul abonnement
 * actif par client, indexé par `userId`) -- un client ne suit jamais deux courses à la fois, un
 * nouvel abonnement remplace le précédent plutôt que d'empiler des minuteurs.
 *
 * **Vérifié à chaque diffusion, pas seulement à l'abonnement** (spécification, critère 2) : la
 * session de course (`tracking/session.ts`) est relue à chaque tick, jamais mise en cache dans
 * l'abonnement lui-même. Une course qui se termine entre deux diffusions fait donc taire le
 * suivi au tick suivant, sans action explicite du client -- c'est cette relecture qui matérialise
 * le critère 4 ("le suivi cesse à la fin de la course").
 *
 * **Chaque position acceptée part aussitôt** (14 novembre, `onDriverPosition`) : le client reçoit
 * la position dès que le serveur la reçoit, chaque seconde en course (3 décembre, 3 s avant), au lieu d'une sur cinq au rythme
 * du minuteur. Le minuteur reste le filet -- un chauffeur dont la position ne change plus continue
 * d'être diffusé, et c'est sa cadence qu'annonce `ride.track.ack` (D50, surveillance du silence).
 * Dépasse le critère 5 de L3-09 (« fréquence de diffusion indépendante de l'ingestion »).
 */
export class TrackingManager {
  private readonly subscriptions = new Map<string, Subscription>();
  // Même garde-fou de fraîcheur que NearbyManager (L3-20, nearby/handler.ts) : posé avant tout
  // `await` pour que l'ordre d'APPEL, pas l'ordre de résolution de push(), décide quel
  // abonnement l'emporte -- sinon deux `ride.track` reçus presque simultanément pour le même
  // client peuvent laisser un minuteur orphelin que plus personne ne peut arrêter.
  private readonly latestRequestSequence = new Map<string, number>();
  private sequenceCounter = 0;

  constructor(
    private readonly config: Config,
    private readonly redis: Redis,
    // Rejoue le dernier tracé / « sur place » à l'abonné tardif (`tracking/route.ts`).
    private readonly routes?: RideRouteRelay
  ) {}

  async subscribe(context: ConnectionContext, socket: WebSocket, payload: realtime.RideTrackMessage['payload']): Promise<void> {
    const mySequence = ++this.sequenceCounter;
    this.latestRequestSequence.set(context.userId, mySequence);

    this.clearSubscription(context.userId);

    // D50 (31 août) : accusé de réception portant la cadence réelle de la diffusion à venir --
    // même rôle que `nearby.subscribe.ack` (nearby/handler.ts). Émis à chaque `ride.track`,
    // y compris un réabonnement après reconnexion : l'app relit la cadence courante plutôt que
    // d'en garder une copie locale (`TRACKING_BROADCAST_INTERVAL_SECONDS`).
    socket.send(JSON.stringify(buildRideTrackAckMessage(Math.round(this.config.TRACKING_BROADCAST_INTERVAL_SECONDS * 1000))));

    const push = async (): Promise<void> => {
      if (socket.readyState !== socket.OPEN) {
        this.clearSubscription(context.userId);
        return;
      }

      // Relu à CHAQUE diffusion (critère 2) : un client qui n'est plus affecté à cette course
      // (terminée, annulée, ou jamais la sienne) ne reçoit rien -- silencieusement, pas une
      // erreur, et l'abonnement s'arrête de lui-même plutôt que de continuer à interroger Redis
      // en vain pour une course qui n'existe plus.
      const session = await getRideSession(this.redis, payload.rideId);
      if (!session || session.clientUserId !== context.userId) {
        this.clearSubscription(context.userId);
        return;
      }

      // Une position pas encore connue (chauffeur qui vient d'accepter, pas encore émis) ou
      // périmée (coupure réseau côté chauffeur, L3-02) ne produit aucune diffusion cette
      // fois-ci -- jamais une position inventée. Le suivi reprendra à la prochaine position
      // fraîche, sans que le client n'ait rien à refaire.
      const position = await getPosition(this.redis, session.driverId);
      if (!position) return;

      const distanceMeters = haversineDistanceMeters(position, session.origin);
      const etaSeconds = Math.round(distanceMeters / this.config.TRACKING_AVERAGE_SPEED_MPS);

      socket.send(
        JSON.stringify(
          buildDriverPositionMessage(payload.rideId, { latitude: position.latitude, longitude: position.longitude }, etaSeconds)
        )
      );
    };

    await push();

    // Après le contrôle de propriété de `push()` : `push` s'arrête de lui-même pour une course qui
    // n'est pas la sienne, mais ne le dit pas -- on relit donc la session ici avant de rejouer.
    const owned = await getRideSession(this.redis, payload.rideId);
    if (this.routes && owned && owned.clientUserId === context.userId) {
      await this.routes.replay(socket, payload.rideId);
    }

    if (this.latestRequestSequence.get(context.userId) !== mySequence) {
      // Réponse obsolète (L3-20, même raisonnement que nearby/handler.ts) -- n'installe jamais
      // son propre minuteur, il resterait orphelin.
      return;
    }

    const timer = setInterval(() => {
      push().catch(() => {
        // Filet défensif, même politique que le reste du service (ws/connection.ts,
        // nearby/handler.ts) : une panne Redis passagère ne doit jamais fermer la connexion.
      });
    }, this.config.TRACKING_BROADCAST_INTERVAL_SECONDS * 1000);
    timer.unref();
    this.subscriptions.set(context.userId, { rideId: payload.rideId, driverId: owned?.driverId ?? null, timer, push });
  }

  /**
   * Une position de ce chauffeur vient d'être acceptée (`ws/dispatch.ts`, après `ingestPosition`) :
   * diffusée tout de suite au client qui suit sa course, par la même `push()` que le minuteur --
   * donc avec la même relecture de la session à chaque envoi (critère 2 et 4). Parcours de tous les
   * abonnements : un par client qui suit une course, quelques dizaines au pilote.
   */
  async onDriverPosition(driverId: string): Promise<void> {
    const pushes = [...this.subscriptions.values()]
      .filter((subscription) => subscription.driverId === driverId)
      .map((subscription) =>
        subscription.push().catch(() => {
          // Même filet que le minuteur : une panne Redis passagère ne ferme rien.
        })
      );
    await Promise.all(pushes);
  }

  unsubscribe(context: ConnectionContext): void {
    this.latestRequestSequence.set(context.userId, ++this.sequenceCounter);
    this.clearSubscription(context.userId);
  }

  private clearSubscription(userId: string): void {
    const existing = this.subscriptions.get(userId);
    if (existing) {
      clearInterval(existing.timer);
      this.subscriptions.delete(userId);
    }
  }
}

function buildDriverPositionMessage(
  rideId: string,
  position: { latitude: number; longitude: number },
  etaSeconds: number
): realtime.DriverPositionMessage {
  return {
    type: 'driver.position',
    id: randomUUID(),
    emittedAt: new Date().toISOString(),
    payload: { rideId, position, etaSeconds },
  };
}

function buildRideTrackAckMessage(broadcastIntervalMs: number): realtime.RideTrackAckMessage {
  return {
    type: 'ride.track.ack',
    id: randomUUID(),
    emittedAt: new Date().toISOString(),
    payload: { broadcastIntervalMs },
  };
}

/**
 * Émetteur du cycle de vie de course (L3-19), sens Odoo -> temps réel : `http/internal.ts`
 * reçoit `/internal/rides/started|completed` déclenché au COMMIT (D32) par
 * `action_start`/`action_complete` (babana_ride_state.py), et pousse ici -- même patron d'envoi
 * que `proposal/lifecycle.ts::send` (registre ciblé par identité de connexion, jamais par une
 * relecture de session), à DEUX destinataires : le client suivi ET le chauffeur, « le même
 * message poussé à deux abonnés différents » (spécification L3-19). Odoo fournit `clientUserId`/
 * `driverId` directement (il les connaît déjà, `babana.ride.client_id`/`driver_id`) -- pas de
 * lecture de `tracking/session.ts` ici, qui introduirait une dépendance d'ordre avec
 * `handleClearEngagement` (fin de course, même requête) sans rien apporter : notifie, ne
 * transitionne rien (D31).
 */
export function broadcastRideStarted(
  registry: ConnectionRegistry,
  params: { rideId: string; clientUserId: string | null; driverId: string; securityNotice: string }
): void {
  sendToRideParticipants(
    registry,
    params.clientUserId,
    params.driverId,
    buildRideStartedMessage(params.rideId, params.securityNotice)
  );
}

/**
 * Annulation (L4-12, sens Odoo -> temps réel) : pousse `ride.cancelled` (C-02) au SEUL
 * destinataire qu'Odoo désigne -- contrairement à `broadcastRideStarted`/`broadcastRideCompleted`
 * ci-dessus (toujours les deux participants), le destinataire dépend ici de l'acteur (D31 :
 * `action_cancel`, babana_ride_state.py, calcule qui prévenir -- jamais celui qui vient de
 * décider, qui le sait déjà). `notifyClientUserId`/`notifyDriverId` sont donc chacun optionnels
 * et indépendants : `null` ou absent ne pousse simplement rien vers ce rôle, plutôt que de faire
 * porter cette décision au service temps réel lui-même.
 */
export function broadcastRideCancelled(
  registry: ConnectionRegistry,
  params: {
    rideId: string;
    cancelledBy: realtime.RideCancelledMessage['payload']['cancelledBy'];
    reason?: string;
    notifyClientUserId?: string | null;
    notifyDriverId?: string | null;
  }
): void {
  const message = buildRideCancelledMessage(params);
  const payload = JSON.stringify(message);
  if (params.notifyClientUserId) {
    for (const socket of registry.getByUserId(params.notifyClientUserId)) {
      if (socket.readyState === socket.OPEN) socket.send(payload);
    }
  }
  if (params.notifyDriverId) {
    for (const socket of registry.getByDriverId(params.notifyDriverId)) {
      if (socket.readyState === socket.OPEN) socket.send(payload);
    }
  }
}

function buildRideCancelledMessage(params: {
  rideId: string;
  cancelledBy: realtime.RideCancelledMessage['payload']['cancelledBy'];
  reason?: string;
}): realtime.RideCancelledMessage {
  return {
    type: 'ride.cancelled',
    id: randomUUID(),
    emittedAt: new Date().toISOString(),
    payload: { rideId: params.rideId, cancelledBy: params.cancelledBy, reason: params.reason },
  };
}

export function broadcastRideCompleted(
  registry: ConnectionRegistry,
  params: {
    rideId: string;
    clientUserId: string;
    driverId: string;
    measured: boolean;
    distanceMeters: number | null;
    durationSeconds: number | null;
    amount: number;
    breakdown: http.FareBreakdown;
  }
): void {
  sendToRideParticipants(
    registry,
    params.clientUserId,
    params.driverId,
    buildRideCompletedMessage(params)
  );
}

/**
 * Arrêt ajouté par le client en cours de course (L4-14) : `ride.stop.added` au SEUL chauffeur,
 * au commit de `action_confirm_added_stop` (D32). Le client vient de confirmer : il le sait.
 */
export function broadcastStopAdded(
  registry: ConnectionRegistry,
  params: { rideId: string; driverId: string; stops: http.RideStop[] }
): void {
  const message: realtime.RideStopAddedMessage = {
    type: 'ride.stop.added',
    id: randomUUID(),
    emittedAt: new Date().toISOString(),
    payload: { rideId: params.rideId, stops: params.stops },
  };
  const payload = JSON.stringify(message);
  for (const socket of registry.getByDriverId(params.driverId)) {
    if (socket.readyState === socket.OPEN) socket.send(payload);
  }
}

function sendToRideParticipants(
  registry: ConnectionRegistry,
  clientUserId: string | null,
  driverId: string,
  message: realtime.ServerToClientMessage
): void {
  const payload = JSON.stringify(message);
  // `null` : course directe (27 novembre), personne côté client.
  for (const socket of clientUserId ? registry.getByUserId(clientUserId) : []) {
    if (socket.readyState === socket.OPEN) socket.send(payload);
  }
  for (const socket of registry.getByDriverId(driverId)) {
    if (socket.readyState === socket.OPEN) socket.send(payload);
  }
}

function buildRideStartedMessage(rideId: string, securityNotice: string): realtime.RideStartedMessage {
  return {
    type: 'ride.started',
    id: randomUUID(),
    emittedAt: new Date().toISOString(),
    payload: { rideId, securityNotice },
  };
}

function buildRideCompletedMessage(params: {
  rideId: string;
  measured: boolean;
  distanceMeters: number | null;
  durationSeconds: number | null;
  amount: number;
  breakdown: http.FareBreakdown;
}): realtime.RideCompletedMessage {
  return {
    type: 'ride.completed',
    id: randomUUID(),
    emittedAt: new Date().toISOString(),
    payload: {
      rideId: params.rideId,
      distanceMeters: params.distanceMeters,
      durationSeconds: params.durationSeconds,
      measured: params.measured,
      amount: params.amount,
      breakdown: params.breakdown,
    },
  };
}

/** Plus aucun chauffeur à solliciter pour cette course (au COMMIT d'Odoo, D32) : au client seul. */
export function broadcastRideUnmatched(registry: ConnectionRegistry, params: { rideId: string; clientUserId: string }): void {
  const message: realtime.RideUnmatchedMessage = {
    type: 'ride.unmatched',
    id: randomUUID(),
    emittedAt: new Date().toISOString(),
    payload: { rideId: params.rideId },
  };
  const payload = JSON.stringify(message);
  for (const socket of registry.getByUserId(params.clientUserId)) {
    if (socket.readyState === socket.OPEN) socket.send(payload);
  }
}
