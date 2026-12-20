import type Redis from 'ioredis';
import type { WebSocket } from 'ws';
import { realtime } from '@babana/contracts';
import type { Config } from '../config';
import type { ConnectionContext } from './auth';
import { ingestPosition, plausibilityConfigFrom, accumulationConfigFrom } from '../tracking/ingest';
import { setOnline, setOffline } from '../driver/availability';
import { isOnAdminHold } from '../driver/admin-hold';
import type { NearbyManager } from '../nearby/handler';
import type { ProposalLifecycle } from '../proposal/lifecycle';
import { proposalDeliveryMetrics } from '../proposal/delivery-metrics';
import type { TrackingManager } from '../tracking/broadcast';
import type { RideRouteRelay } from '../tracking/route';
import { handleSessionResync } from './resync';
import type { RideCheckRelay } from '../tracking/ride-check';

/**
 * Routage des messages entrants (C-02) vers leur gestionnaire, par `type`. Un seul point
 * d'entrée pour `ws/connection.ts`, qui n'a pas à connaître la forme de chaque message.
 *
 * Un message illisible ou hors du schéma `ClientToServerMessageSchema` est ignoré, jamais une
 * fermeture de connexion -- même principe qu'une position rejetée (L3-02) : le réseau mobile est
 * intermittent, un message tronqué ou en retard n'est pas une faute qui justifie de couper le
 * chauffeur.
 *
 * `default` ci-dessous ignore silencieusement tout `type` que ce switch ne connaîtrait pas
 * encore -- ce n'est pas une erreur, seulement une fonctionnalité que les tâches suivantes
 * ajoutent au fil de l'eau. Chaque type de `ClientToServerMessageSchema` a aujourd'hui un
 * `case`. `ride.start`/`ride.complete` en faisaient partie mais ont été retirés du contrat
 * (amoa/questions/REPONSES-2026-08-28.md §1) : le vrai chemin de démarrage/fin de course est
 * HTTP (`POST /rides/{id}/start`, `/complete`, `controllers/ride.py`), jamais un message WS.
 */
export type MessageDispatcher = (context: ConnectionContext, socket: WebSocket, raw: string) => Promise<void>;

export function createMessageDispatcher(
  config: Config,
  redis: Redis,
  nearby: NearbyManager,
  proposals: ProposalLifecycle,
  tracking: TrackingManager,
  routes?: RideRouteRelay,
  rideChecks?: RideCheckRelay
): MessageDispatcher {
  const plausibility = plausibilityConfigFrom(config);
  const accumulation = accumulationConfigFrom(config);

  return async function dispatch(context, socket, raw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    const result = realtime.ClientToServerMessageSchema.safeParse(parsed);
    if (!result.success) return;
    const message = result.data;

    switch (message.type) {
      case 'position.update': {
        const outcome = await ingestPosition(redis, context, message, plausibility, config.POSITION_TTL_SECONDS, Date.now(), accumulation);
        // 14 novembre : le client qui suit la course reçoit la position dès qu'elle est acceptée.
        if (outcome.accepted && context.driverId) {
          await tracking.onDriverPosition(context.driverId);
          // RIDE-CHECK (20 décembre) : filet, comme l'accumulation -- une panne ici ne doit jamais
          // faire tomber une position.
          await rideChecks?.onDriverPosition(context.driverId).catch(() => undefined);
        }
        return;
      }
      case 'availability.set':
        // L'identité vient du contexte de connexion (invariant L3-01) : un client ne peut jamais
        // basculer la disponibilité d'un chauffeur, même en forgeant ce message.
        if (context.role !== 'driver' || !context.driverId) return;
        if (message.payload.online) {
          await setOnline(redis, context.driverId);
        } else {
          await setOffline(redis, context.driverId);
        }
        return;
      case 'nearby.subscribe':
        // Émetteur : client (C-02) -- un chauffeur qui enverrait ce message est ignoré, même
        // garde-fou de rôle que availability.set ci-dessus.
        if (context.role !== 'client') return;
        await nearby.subscribe(context, socket, message.payload);
        return;
      case 'nearby.unsubscribe':
        if (context.role !== 'client') return;
        nearby.unsubscribe(context);
        return;
      case 'proposal.accept':
        // Émetteur : chauffeur (C-02). L'identité vient du contexte de connexion (L3-01) --
        // `rideId` du message n'est jamais une identité, seulement la donnée que la résolution
        // atomique fait correspondre à la proposition active de CE chauffeur (ride/state.lua).
        if (context.role !== 'driver' || !context.driverId) return;
        // Point de blocage (J33) pour un dossier non habilité à travailler -- suspendu ou
        // rejeté côté Odoo entre l'émission de la proposition et cette acceptation. Le pool l'a
        // déjà exclu (`holdDriver` -> `removeFromPool`), mais une proposition en vol n'y repasse
        // pas : sans ce contrôle elle resterait acceptable. Traité comme un refus explicite : la
        // proposition revient au client comme n'importe quel refus, sans rester bloquée.
        if (await isOnAdminHold(redis, context.driverId)) {
          await proposals.reject(context.driverId, message.payload.rideId, 'chauffeur non habilité (suspension/rejet, J33)');
          return;
        }
        await proposals.accept(context.driverId, message.payload.rideId);
        return;
      case 'proposal.reject':
        if (context.role !== 'driver' || !context.driverId) return;
        await proposals.reject(context.driverId, message.payload.rideId, message.payload.reason);
        return;
      case 'proposal.seen': {
        // Émetteur : chauffeur (C-02). Purement télémétrique (L7-04, critère 4) -- aucune réponse,
        // aucun effet sur l'état d'une course. `emittedAt` vient de la charge utile (émission
        // d'origine de la proposition), jamais de l'enveloppe de CE message qui date de
        // l'affichage. Un client qui forgerait ce message est ignoré (garde de rôle, L3-01).
        if (context.role !== 'driver') return;
        const emittedAtMs = Date.parse(message.payload.emittedAt);
        const expiresAtMs = Date.parse(message.payload.expiresAt);
        if (Number.isNaN(emittedAtMs) || Number.isNaN(expiresAtMs)) return;
        // Budget : le délai de CETTE proposition, fixé par Odoo (18 novembre) -- le service n'en a
        // plus d'autre.
        proposalDeliveryMetrics.record(Date.now() - emittedAtMs, expiresAtMs - emittedAtMs);
        return;
      }
      case 'route.share':
        // Émetteur : chauffeur (C-02). Le relais vérifie que ce chauffeur est bien celui de la
        // course (session de suivi) -- `rideId` n'est jamais une identité.
        if (context.role !== 'driver' || !context.driverId) return;
        await routes?.share(context, message.payload);
        return;
      case 'chat.typing':
        await routes?.chatTyping(context, message.payload);
        return;
      case 'chat.send':
        // Émetteur : chauffeur OU client (C-02) -- le relais vérifie la participation à la course
        // et la correspondance code/rôle ; pas de garde de rôle ici.
        await routes?.chat(context, message.payload);
        return;
      case 'ride.check.answer':
        // Émetteur : client (C-02). Identité de la connexion ; la course est vérifiée par le relais.
        if (context.role !== 'client') return;
        await rideChecks?.onClientAnswer(context.userId, message.payload.rideId);
        return;
      case 'ride.track':
        // Émetteur : client (C-02). L'identité vient du contexte de connexion (invariant L3-01) ;
        // rideId est une donnée métier, jamais une identité -- l'appartenance réelle est vérifiée
        // à chaque diffusion par tracking/session.ts, pas ici.
        if (context.role !== 'client') return;
        await tracking.subscribe(context, socket, message.payload);
        return;
      case 'session.resync':
        // Émetteur : client ou chauffeur (C-02) -- pas de garde-fou de rôle ici, les deux ont le
        // droit de resynchroniser leur propre session. `proposals` sert la relecture de
        // proposition active (L7-04), qui ne concerne qu'un chauffeur.
        await handleSessionResync(config, redis, proposals, context, socket, message.payload);
        return;
      default:
        return;
    }
  };
}
