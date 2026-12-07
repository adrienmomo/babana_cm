// Contre un faux serveur Odoo local, comme reconcile.test.ts -- ce module (ws/resync.ts) ne
// connaît d'Odoo que la réponse JSON de /api/internal/session/active-ride (invariant 3, il ne
// décide de rien, il reflète). Le socket est un faux, même patron que nearby.test.ts : ce
// gestionnaire n'a besoin que de `readyState`/`OPEN`/`send`. `ProposalLifecycle` est un faux
// aussi -- resync ne lui demande que `peekActiveProposal` (L7-04).
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import type { WebSocket } from 'ws';
import { realtime } from '@babana/contracts';
import { handleSessionResync } from '../src/ws/resync';
import type { ProposalLifecycle } from '../src/proposal/lifecycle';
import { parseConfig, type Config } from '../src/config';
import type { ConnectionContext } from '../src/ws/auth';
import { setOffline, setOnline } from '../src/driver/availability';
import { setDriverProfile } from '../src/redis/driver-profiles';
import { TEST_REDIS_URL } from './helpers/redis';

let odooServer: http.Server;
let odooRequests: unknown[] = [];
let odooResponse: { rideId: string | null; state: string | null; ride?: unknown; clientRide?: unknown; clientPendingRide?: unknown } | 'error' = { rideId: null, state: null };
let config: Config;
let redis: Redis;

before(async () => {
  redis = new Redis(TEST_REDIS_URL);
  odooServer = http.createServer((req, res) => {
    if (req.url === '/api/internal/session/active-ride') {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk));
      req.on('end', () => {
        odooRequests.push(JSON.parse(raw || '{}'));
        if (odooResponse === 'error') {
          res.writeHead(500);
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(odooResponse));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => odooServer.listen(0, resolve));
  const address = odooServer.address();
  if (address === null || typeof address === 'string') throw new Error('port de test introuvable');
  config = parseConfig({
    REDIS_URL: 'redis://localhost:6379',
    ODOO_INTERNAL_URL: `http://127.0.0.1:${address.port}`,
    REALTIME_SHARED_SECRET: 'secret',
    JWT_SECRET: 'secret',
  });
});

beforeEach(() => {
  odooRequests = [];
  odooResponse = { rideId: null, state: null };
});

after(() => {
  odooServer.close();
  redis.disconnect();
});

function clientContext(): ConnectionContext {
  return Object.freeze({ userId: 'user-1', role: 'client', driverId: null, sessionId: null });
}

function driverContext(): ConnectionContext {
  return Object.freeze({ userId: 'user-2', role: 'driver', driverId: 'driver-1', sessionId: null });
}

/**
 * Faux `ProposalLifecycle` : ne compte que `peekActiveProposal`. `calls` enregistre les driverId
 * demandés, pour vérifier qu'un contexte client ne le consulte jamais.
 */
function fakeProposals(activeProposal: realtime.ActiveProposal | null = null) {
  const calls: string[] = [];
  const proposals = {
    peekActiveProposal: async (driverId: string) => {
      calls.push(driverId);
      return activeProposal;
    },
  } as unknown as ProposalLifecycle;
  return { proposals, calls };
}

function anActiveProposal(overrides: Partial<realtime.ActiveProposal> = {}): realtime.ActiveProposal {
  return {
    rideId: '11111111-1111-4111-8111-111111111111',
    origin: { latitude: 4.05, longitude: 9.7 },
    destination: { latitude: 4.06, longitude: 9.71 },
    amount: 1500,
    distanceMeters: 2200,
    pickupNote: null,
    distanceToOriginMeters: 800,
    expiresAt: new Date(Date.now() + 5000).toISOString(),
    emittedAt: new Date(Date.now() - 25000).toISOString(),
    ...overrides,
  };
}

function fakeSocket() {
  const messages: unknown[] = [];
  const socket = {
    readyState: 1,
    OPEN: 1,
    send: (data: string) => messages.push(JSON.parse(data)),
  };
  return { socket: socket as unknown as WebSocket, messages: messages as { type: string; payload: unknown }[] };
}

describe('handleSessionResync (L3-11)', () => {
  test('critère 2 : la resynchronisation renvoie un état complet, une seule fois -- pas un différentiel', async () => {
    odooResponse = { rideId: 'ride-42', state: 'in_progress' };
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), socket, { lastKnownRideId: null });

    assert.equal(messages.length, 1);
    assert.equal(messages[0]!.type, 'session.synced');
    const payload = messages[0]!.payload as {
      activeRideId: string;
      activeRideState: string;
      rideStateKnown: boolean;
      serverTime: string;
    };
    assert.equal(payload.activeRideId, 'ride-42');
    assert.equal(payload.activeRideState, 'in_progress');
    assert.equal(payload.rideStateKnown, true);
    assert.ok(payload.serverTime);
  });

  test("6 novembre : le chauffeur engagé reçoit sa course de quoi la rouvrir (activeRide), validée par le contrat", async () => {
    const ride = {
      origin: { latitude: 4.05, longitude: 9.7 },
      destination: { latitude: 4.06, longitude: 9.71 },
      amount: 675,
      distanceMeters: 2900,
      clientPhoneNumber: '+237699450102',
      pickupNote: 'Devant la pharmacie',
      arrivedAt: '2026-11-06T13:47:00Z',
      noShowGraceSeconds: 300,
    };
    odooResponse = { rideId: '11111111-1111-4111-8111-111111111111', state: 'assigned', ride };
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, driverContext(), socket, { lastKnownRideId: null });

    const parsed = realtime.SessionSyncedMessageSchema.parse(messages[0]);
    // Course de l'app : jamais de nom de client pour le chauffeur (D80) -- `null` quand Odoo n'en
    // envoie pas (course directe, 27 novembre).
    assert.deepEqual(parsed.payload.activeRide, { ...ride, directClientName: null });
  });

  test('27 novembre : une course directe rouverte garde le nom que le chauffeur a saisi', async () => {
    const ride = {
      origin: { latitude: 4.05, longitude: 9.7 },
      destination: { latitude: 4.06, longitude: 9.71 },
      amount: 1550,
      distanceMeters: 11300,
      clientPhoneNumber: null,
      pickupNote: null,
      arrivedAt: '2026-11-27T13:06:00Z',
      noShowGraceSeconds: 300,
      directClientName: 'Mama Rose',
    };
    odooResponse = { rideId: '22222222-2222-4222-8222-222222222222', state: 'assigned', ride };
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, driverContext(), socket, { lastKnownRideId: null });

    const parsed = realtime.SessionSyncedMessageSchema.parse(messages[0]);
    assert.deepEqual(parsed.payload.activeRide, ride);
  });

  test("14 novembre : le client relancé en pleine course reçoit de quoi rouvrir son suivi, carte du chauffeur comprise", async () => {
    const driverId = randomUUID();
    await setDriverProfile(redis, driverId, {
      firstName: 'Emmanuel',
      lastName: 'Ndoumbè',
      photoUrl: null,
      rating: null,
      motorcycleClass: 'standard',
      licensePlate: 'LT 4821 AC',
      phoneNumber: '+237690110201',
    });
    const origin = { latitude: 4.05, longitude: 9.7, label: 'Carrefour Ndokoti' };
    const destination = { latitude: 4.06, longitude: 9.71, label: null };
    odooResponse = { rideId: '11111111-1111-4111-8111-111111111111', state: 'in_progress', clientRide: { origin, destination, driverId } };
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), socket, { lastKnownRideId: null });

    const parsed = realtime.SessionSyncedMessageSchema.parse(messages[0]);
    assert.deepEqual(parsed.payload.clientRide, {
      origin,
      destination,
      driver: { driverId, firstName: 'Emmanuel', lastName: 'Ndoumbè', photoUrl: null, motorcycleClass: 'standard', licensePlate: 'LT 4821 AC', phoneNumber: '+237690110201' },
    });
    await redis.del(`babana:driver:profile:${driverId}`, `babana:driver:profile:fetched-at:${driverId}`);
  });

  test("7 décembre : le client relancé pendant la recherche reçoit de quoi rouvrir l'attente, tel qu'Odoo le donne", async () => {
    const clientPendingRide = {
      origin: { latitude: 4.05, longitude: 9.7, label: 'Carrefour Ndokoti' },
      destination: { latitude: 4.06, longitude: 9.71, label: null },
      stops: [{ latitude: 4.055, longitude: 9.705, label: null }],
      amount: 525,
      requestedAt: '2026-12-07T11:12:52Z',
    };
    odooResponse = { rideId: '11111111-1111-4111-8111-111111111111', state: 'requested', clientPendingRide };
    const client = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), client.socket, { lastKnownRideId: null });

    const parsed = realtime.SessionSyncedMessageSchema.parse(client.messages[0]);
    assert.deepEqual(parsed.payload.clientPendingRide, clientPendingRide);
    assert.equal(parsed.payload.clientRide, undefined);

    // Jamais à un chauffeur ; jamais une forme invalide, complétée ou non.
    const driver = fakeSocket();
    await handleSessionResync(config, redis, fakeProposals().proposals, driverContext(), driver.socket, { lastKnownRideId: null });
    assert.equal(realtime.SessionSyncedMessageSchema.parse(driver.messages[0]).payload.clientPendingRide, undefined);

    odooResponse = { rideId: '11111111-1111-4111-8111-111111111111', state: 'requested', clientPendingRide: { ...clientPendingRide, amount: undefined } };
    const malformed = fakeSocket();
    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), malformed.socket, { lastKnownRideId: null });
    assert.equal(realtime.SessionSyncedMessageSchema.parse(malformed.messages[0]).payload.clientPendingRide, undefined);
  });

  test("14 novembre : jamais la course d'un client à un chauffeur, ni une course client mal formée", async () => {
    odooResponse = { rideId: '11111111-1111-4111-8111-111111111111', state: 'assigned', clientRide: { origin: { latitude: 4.05 } } };
    const client = fakeSocket();
    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), client.socket, { lastKnownRideId: null });
    assert.equal(realtime.SessionSyncedMessageSchema.parse(client.messages[0]).payload.clientRide, undefined);

    odooResponse = {
      rideId: '11111111-1111-4111-8111-111111111111',
      state: 'assigned',
      clientRide: { origin: { latitude: 4.05, longitude: 9.7, label: null }, destination: { latitude: 4.06, longitude: 9.71, label: null }, driverId: randomUUID() },
    };
    const driver = fakeSocket();
    await handleSessionResync(config, redis, fakeProposals().proposals, driverContext(), driver.socket, { lastKnownRideId: null });
    assert.equal(realtime.SessionSyncedMessageSchema.parse(driver.messages[0]).payload.clientRide, undefined);
  });

  test("une course mal formée côté Odoo n'est jamais complétée : activeRide absent, l'état seul part", async () => {
    odooResponse = { rideId: '11111111-1111-4111-8111-111111111111', state: 'assigned', ride: { origin: { latitude: 4.05 } } };
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, driverContext(), socket, { lastKnownRideId: null });

    const parsed = realtime.SessionSyncedMessageSchema.parse(messages[0]);
    assert.equal(parsed.payload.activeRideState, 'assigned');
    assert.equal(parsed.payload.activeRide, undefined);
  });

  test("aucune course active : activeRideId et activeRideState sont null, pas une erreur", async () => {
    odooResponse = { rideId: null, state: null };
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), socket, { lastKnownRideId: null });

    const payload = messages[0]!.payload as { activeRideId: null; activeRideState: null };
    assert.equal(payload.activeRideId, null);
    assert.equal(payload.activeRideState, null);
  });

  test("l'identité vient du contexte de connexion, jamais d'un champ du message (même garde-fou que L3-01)", async () => {
    const { socket } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, driverContext(), socket, { lastKnownRideId: 'ride-99' });

    assert.equal(odooRequests.length, 1);
    assert.deepEqual(odooRequests[0], { userId: 'user-2', role: 'driver', lastKnownRideId: 'ride-99' });
  });

  test('lastKnownRideId est transmis à Odoo pour cibler la resynchronisation', async () => {
    const { socket } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), socket, { lastKnownRideId: 'ride-7' });

    assert.equal((odooRequests[0] as { lastKnownRideId: string }).lastKnownRideId, 'ride-7');
  });

  test('un socket déjà fermé pendant l’appel Odoo ne provoque pas d’écriture', async () => {
    odooResponse = { rideId: 'ride-42', state: 'assigned' };
    const { socket, messages } = fakeSocket();
    (socket as unknown as { readyState: number }).readyState = 3; // CLOSED

    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), socket, { lastKnownRideId: null });

    assert.equal(messages.length, 0);
  });

  test("Odoo injoignable : la réponse part quand même, rideStateKnown false, l'état de course n'est pas inféré", async () => {
    odooResponse = 'error';
    const { socket, messages } = fakeSocket();

    await assert.doesNotReject(
      handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), socket, { lastKnownRideId: null })
    );

    assert.equal(messages.length, 1);
    const payload = messages[0]!.payload as {
      activeRideId: unknown;
      activeRideState: unknown;
      rideStateKnown: boolean;
    };
    // `null` faute d'information, jamais parce qu'on a confirmé l'absence -- le drapeau le dit.
    assert.equal(payload.rideStateKnown, false);
    assert.equal(payload.activeRideId, null);
    assert.equal(payload.activeRideState, null);
  });

  test('Odoo injoignable : un chauffeur avec une proposition vivante la reçoit malgré tout (troisième voie L7-04)', async () => {
    odooResponse = 'error';
    const proposal = anActiveProposal();
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals(proposal).proposals, driverContext(), socket, {
      lastKnownRideId: null,
    });

    assert.equal(messages.length, 1);
    const payload = messages[0]!.payload as {
      activeProposal: realtime.ActiveProposal | null;
      rideStateKnown: boolean;
    };
    // Dire ce qu'on sait (la proposition, lue en Redis) ET ce qu'on ignore (l'état de course).
    assert.deepEqual(payload.activeProposal, proposal);
    assert.equal(payload.rideStateKnown, false);
  });

  // --- L7-04 : la proposition active retrouvée par resynchronisation -----------------------

  test('L7-04 : un chauffeur avec une proposition active la retrouve dans session.synced, avec sa véritable échéance', async () => {
    odooResponse = { rideId: null, state: null };
    const proposal = anActiveProposal();
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals(proposal).proposals, driverContext(), socket, {
      lastKnownRideId: null,
    });

    const payload = messages[0]!.payload as { activeProposal: realtime.ActiveProposal | null };
    assert.deepEqual(payload.activeProposal, proposal);
    // La véritable échéance, pas trente secondes fraîches : moins de dix secondes restantes ici.
    const remainingMs = Date.parse(payload.activeProposal!.expiresAt) - Date.now();
    assert.ok(remainingMs > 0 && remainingMs <= 10_000, `échéance restituée telle quelle (${remainingMs} ms)`);
  });

  test("L7-04 : un chauffeur sans proposition reçoit activeProposal null -- l'absence est dite, pas déduite d'un silence", async () => {
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals(null).proposals, driverContext(), socket, {
      lastKnownRideId: null,
    });

    const payload = messages[0]!.payload as { activeProposal: unknown };
    assert.equal(payload.activeProposal, null);
  });

  test('L7-04 : un contexte client ne consulte jamais la relecture de proposition et reçoit toujours activeProposal null', async () => {
    const { proposals, calls } = fakeProposals(anActiveProposal());
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, proposals, clientContext(), socket, { lastKnownRideId: null });

    assert.deepEqual(calls, []);
    const payload = messages[0]!.payload as { activeProposal: unknown };
    assert.equal(payload.activeProposal, null);
  });
});

describe('session.synced porte la disponibilité appliquée par le serveur (22 octobre)', () => {
  function driverWithId(driverId: string): ConnectionContext {
    return Object.freeze({ userId: `user-${driverId}`, role: 'driver', driverId, sessionId: null });
  }

  test('un chauffeur mis hors ligne par le serveur (période de grâce écoulée) l’apprend à la reconnexion', async () => {
    const driverId = `resync-offline-${randomUUID()}`;
    await setOnline(redis, driverId);
    await setOffline(redis, driverId); // ce que fait DisconnectGraceTimers à l'échéance
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, driverWithId(driverId), socket, { lastKnownRideId: null });

    assert.equal((messages[0]!.payload as { driverOnline: boolean | null }).driverOnline, false);
  });

  test('un chauffeur toujours en ligne côté serveur (reconnecté pendant la grâce) le reste', async () => {
    const driverId = `resync-online-${randomUUID()}`;
    await setOnline(redis, driverId);
    const { socket, messages } = fakeSocket();
    try {
      await handleSessionResync(config, redis, fakeProposals().proposals, driverWithId(driverId), socket, { lastKnownRideId: null });
    } finally {
      await setOffline(redis, driverId);
    }

    assert.equal((messages[0]!.payload as { driverOnline: boolean | null }).driverOnline, true);
  });

  test('Odoo injoignable : la disponibilité, lue en Redis, part quand même', async () => {
    odooResponse = 'error';
    const driverId = `resync-odoo-down-${randomUUID()}`;
    await setOnline(redis, driverId);
    const { socket, messages } = fakeSocket();
    try {
      await handleSessionResync(config, redis, fakeProposals().proposals, driverWithId(driverId), socket, { lastKnownRideId: null });
    } finally {
      await setOffline(redis, driverId);
    }

    const payload = messages[0]!.payload as { driverOnline: boolean | null; rideStateKnown: boolean };
    assert.equal(payload.rideStateKnown, false);
    assert.equal(payload.driverOnline, true);
  });

  test('un client reçoit null -- la disponibilité ne le concerne pas', async () => {
    const { socket, messages } = fakeSocket();

    await handleSessionResync(config, redis, fakeProposals().proposals, clientContext(), socket, { lastKnownRideId: null });

    assert.equal((messages[0]!.payload as { driverOnline: boolean | null }).driverOnline, null);
  });
});
