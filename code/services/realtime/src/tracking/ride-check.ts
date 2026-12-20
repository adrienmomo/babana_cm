import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import type { realtime } from '@babana/contracts';
import type { Config } from '../config';
import type { ConnectionRegistry } from '../ws/auth';
import { getPosition } from '../redis/positions';
import { getEngagedSession } from '../ride/state';
import { attemptOutboxEntry, enqueueOutboxEntry } from '../odoo/outbox';
import { haversineDistanceMeters } from './validation';

/**
 * « Tout va bien ? » (RIDE-CHECK, 20 décembre) : pendant une course, deux signaux qu'un passager
 * pourrait être en difficulté, lus sur les positions du chauffeur -- un **arrêt prolongé**
 * (`long_stop` : la moto ne quitte pas un petit cercle pendant `stopSeconds`) et un **détour**
 * (`detour` : la moto s'est éloignée de la destination de `detourMeters` au-delà du plus près
 * qu'elle en ait été). Le client reçoit la question ; sans réponse dans `answerSeconds`, l'agence
 * reçoit une alerte (`escalate` ci-dessous, une entrée de la file sortante vers Odoo).
 *
 * **Invariant 1** : rien n'est écrit dans Odoo par position. Tout l'état vit dans un HASH Redis par
 * chauffeur (restart-safe, comme l'accumulation, L3-14) ; une seule écriture Odoo possible par motif
 * et par course -- au plus deux par course, quelle qu'en soit la durée --, et seulement quand le
 * client n'a pas répondu. Les seuils viennent d'Odoo (`ride.started`, invariant 5) ; zéro coupe un
 * signal. Le rayon d'immobilité, lui, est une tolérance du GPS (variable d'environnement).
 */

export type RideCheckReason = 'long_stop' | 'detour';

export interface RideCheckSettings {
  stopSeconds: number;
  detourMeters: number;
  answerSeconds: number;
  /** Texte du serveur, relayé tel quel. */
  question: string;
  destination: { latitude: number; longitude: number };
}

export type RideCheckAction =
  | { type: 'ask'; rideId: string; clientUserId: string; reason: RideCheckReason; question: string; answerWithinSeconds: number }
  | { type: 'escalate'; rideId: string; reason: RideCheckReason; latitude: number; longitude: number };

const KEY_PREFIX = 'babana:ride:check:';

export function rideCheckKey(driverId: string): string {
  return `${KEY_PREFIX}${driverId}`;
}

/** Au démarrage d'une course avec client (`/internal/rides/started`). Écrase un reliquat. */
export async function startRideCheck(
  redis: Redis,
  driverId: string,
  params: { rideId: string; clientUserId: string; settings: RideCheckSettings },
  ttlSeconds: number
): Promise<void> {
  const key = rideCheckKey(driverId);
  const { settings } = params;
  const pipeline = redis.multi();
  pipeline.del(key);
  pipeline.hset(key, {
    rideId: params.rideId,
    clientUserId: params.clientUserId,
    stopSeconds: settings.stopSeconds,
    detourMeters: settings.detourMeters,
    answerSeconds: settings.answerSeconds,
    question: settings.question,
    destLat: settings.destination.latitude,
    destLng: settings.destination.longitude,
    fired: '',
  });
  pipeline.expire(key, ttlSeconds);
  await pipeline.exec();
}

/** Fin de course ou annulation (même signal que la fin d'accumulation). Idempotent. */
export async function endRideCheck(redis: Redis, driverId: string): Promise<void> {
  await redis.del(rideCheckKey(driverId));
}

/**
 * Une position acceptée du chauffeur. Renvoie ce qu'il faut faire -- poser la question, ou
 * alerter l'agence -- ou `null`. N'envoie rien lui-même : l'appelant a la connexion et la file.
 */
export async function evaluateRideCheck(
  redis: Redis,
  driverId: string,
  position: { latitude: number; longitude: number },
  options: { stationaryRadiusMeters: number; ttlSeconds: number },
  nowMs: number = Date.now()
): Promise<RideCheckAction | null> {
  const key = rideCheckKey(driverId);
  const raw = await redis.hgetall(key);
  if (!raw || !raw.rideId || !raw.clientUserId) return null;
  await redis.expire(key, options.ttlSeconds);

  // Une question en attente : l'échéance passée sans réponse, l'agence est alertée (une fois).
  if (raw.pendingReason) {
    if (nowMs < Number(raw.pendingDeadlineMs)) return null;
    await redis.hdel(key, 'pendingReason', 'pendingDeadlineMs');
    return {
      type: 'escalate',
      rideId: raw.rideId,
      reason: raw.pendingReason as RideCheckReason,
      latitude: position.latitude,
      longitude: position.longitude,
    };
  }

  const fired = new Set((raw.fired ?? '').split(',').filter(Boolean));
  const updates: Record<string, string | number> = {};
  let reason: RideCheckReason | null = null;

  // Arrêt prolongé : l'ancre se déplace dès que la moto sort du cercle d'immobilité.
  const anchor = raw.anchorAtMs !== undefined ? { latitude: Number(raw.anchorLat), longitude: Number(raw.anchorLng) } : null;
  if (!anchor || haversineDistanceMeters(position, anchor) > options.stationaryRadiusMeters) {
    updates.anchorLat = position.latitude;
    updates.anchorLng = position.longitude;
    updates.anchorAtMs = nowMs;
  } else {
    const stopSeconds = Number(raw.stopSeconds);
    if (stopSeconds > 0 && !fired.has('long_stop') && nowMs - Number(raw.anchorAtMs) >= stopSeconds * 1000) reason = 'long_stop';
  }

  // Détour : l'éloignement se mesure depuis le point le plus proche de la destination déjà atteint.
  const detourMeters = Number(raw.detourMeters);
  if (detourMeters > 0) {
    const distance = haversineDistanceMeters(position, { latitude: Number(raw.destLat), longitude: Number(raw.destLng) });
    const closest = raw.closestMeters !== undefined ? Math.min(Number(raw.closestMeters), distance) : distance;
    updates.closestMeters = closest;
    if (!reason && !fired.has('detour') && distance - closest >= detourMeters) reason = 'detour';
  }

  if (reason) {
    fired.add(reason);
    updates.fired = [...fired].join(',');
    updates.pendingReason = reason;
    updates.pendingDeadlineMs = nowMs + Number(raw.answerSeconds) * 1000;
  }
  if (Object.keys(updates).length > 0) await redis.hset(key, updates);

  return reason
    ? {
        type: 'ask',
        rideId: raw.rideId,
        clientUserId: raw.clientUserId,
        reason,
        question: raw.question ?? '',
        answerWithinSeconds: Number(raw.answerSeconds),
      }
    : null;
}

/**
 * Réponse du client (`ride.check.answer`) : la question en attente est levée -- l'alerte prévue
 * n'aura pas lieu. Seul le client de cette course est écouté (identité de la connexion, jamais du
 * message). Renvoie vrai si une question en attente a été levée.
 */
export async function answerRideCheck(
  redis: Redis,
  driverId: string,
  params: { rideId: string; clientUserId: string }
): Promise<boolean> {
  const key = rideCheckKey(driverId);
  const raw = await redis.hgetall(key);
  if (!raw || raw.rideId !== params.rideId || raw.clientUserId !== params.clientUserId || !raw.pendingReason) return false;
  await redis.hdel(key, 'pendingReason', 'pendingDeadlineMs');
  return true;
}

/**
 * Le relais côté connexions : évalue chaque position acceptée, pose la question au client de la
 * course, confie l'alerte à la file sortante (`ride-check`, rejouée sans double effet : un
 * identifiant par course et par motif), et écoute la réponse du client.
 */
export class RideCheckRelay {
  constructor(
    private readonly config: Config,
    private readonly redis: Redis,
    private readonly registry: ConnectionRegistry
  ) {}

  async onDriverPosition(driverId: string, nowMs: number = Date.now()): Promise<void> {
    const position = await getPosition(this.redis, driverId);
    if (!position) return;
    const action = await evaluateRideCheck(
      this.redis,
      driverId,
      position,
      { stationaryRadiusMeters: this.config.RIDE_CHECK_STATIONARY_RADIUS_METERS, ttlSeconds: this.config.ACCUMULATION_TTL_SECONDS },
      nowMs
    );
    if (!action) return;
    if (action.type === 'ask') {
      const message: realtime.RideCheckMessage = {
        type: 'ride.check',
        id: randomUUID(),
        emittedAt: new Date(nowMs).toISOString(),
        payload: { rideId: action.rideId, reason: action.reason, question: action.question, answerWithinSeconds: action.answerWithinSeconds },
      };
      const payload = JSON.stringify(message);
      for (const socket of this.registry.getByUserId(action.clientUserId)) {
        if (socket.readyState === socket.OPEN) socket.send(payload);
      }
      return;
    }
    const path = `/api/internal/rides/${encodeURIComponent(action.rideId)}/ride-check-alert`;
    const body = { reason: action.reason, latitude: action.latitude, longitude: action.longitude };
    enqueueOutboxEntry(this.redis, 'ride-check', path, body, { id: `ride-check:${action.rideId}:${action.reason}` })
      .then((entry) => attemptOutboxEntry(this.config, this.redis, entry))
      .catch((err: unknown) => {
        console.error(`[RIDE-CHECK] échec inattendu de mise en file (${path}) :`, err);
      });
  }

  /** `ride.check.answer` : la course est retrouvée par son identifiant, le client par sa connexion. */
  async onClientAnswer(clientUserId: string, rideId: string): Promise<boolean> {
    const session = await getEngagedSession(this.redis, rideId);
    if (!session) return false;
    return answerRideCheck(this.redis, session.driverId, { rideId, clientUserId });
  }
}
