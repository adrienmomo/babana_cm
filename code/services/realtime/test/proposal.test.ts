// Contre un Redis réel, comme test/reservation.test.ts : propose()/accept()/reject() s'appuient
// sur reserveDriver (L3-06) et sur le script d'éligibilité du pool (L3-06R), tous deux prouvés
// contre Redis réel -- une imitation en mémoire ne prouverait rien de leur composition ici.
//
// Identifiants suffixés par un identifiant de run unique, même raison que reservation.test.ts.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import type { WebSocket } from 'ws';
import { ProposalLifecycle, type ProposalDetails } from '../src/proposal/lifecycle';
import { proposalRecordKey } from '../src/proposal/keys';
import type { ProposalNotifier, ProposalNotifyParams } from '../src/proposal/notify';
import { ConnectionRegistry, type ConnectionContext } from '../src/ws/auth';
import { isInPool, removeFromPool } from '../src/redis/geo-index';
import { isReserved } from '../src/reservation/reserve';
import { isEngaged, clearEngaged } from '../src/driver/engagement';
import { setOnline, setOffline } from '../src/driver/availability';
import { storePosition, positionKey } from '../src/redis/positions';
import { addEligibleToPool } from '../src/redis/pool-eligibility';
import { parseConfig, type Config } from '../src/config';
import { setDriverProfile, type DriverProfile } from '../src/redis/driver-profiles';
import { TEST_REDIS_URL } from './helpers/redis';

const REDIS_URL = TEST_REDIS_URL;
const RUN_ID = randomUUID().slice(0, 8);
const id = (label: string) => `${label}-${RUN_ID}`;

const SOMEWHERE = { latitude: 4.05, longitude: 9.7 };

const BASE_ENV = {
  REDIS_URL,
  ODOO_INTERNAL_URL: 'http://odoo:8069',
  REALTIME_SHARED_SECRET: 'shared-secret',
  JWT_SECRET: 'jwt-secret',
};

let redis: Redis;
const usedDriverIds = new Set<string>();

before(() => {
  redis = new Redis(REDIS_URL);
});

after(async () => {
  await Promise.all(
    [...usedDriverIds].flatMap((driverId) => [
      removeFromPool(redis, driverId),
      setOffline(redis, driverId),
      clearEngaged(redis, driverId), // efface aussi l'état de course unifié (L3-18, ride/state.ts)
      redis.del(`babana:driver:proposal:rideId:${driverId}`),
      redis.del(`babana:driver:proposal:record:${driverId}`),
      redis.del(`babana:driver:position:${driverId}`),
    ])
  );
  redis.disconnect();
});

function configWith(overrides: Partial<Record<string, string>> = {}): Config {
  return parseConfig({ ...BASE_ENV, ...overrides });
}

async function availableDriver(label: string): Promise<string> {
  const driverId = id(label);
  usedDriverIds.add(driverId);
  await setOnline(redis, driverId);
  await storePosition(
    redis,
    driverId,
    { ...SOMEWHERE, accuracyMeters: 10, speedMetersPerSecond: 0, headingDegrees: 0, capturedAtMs: Date.now() },
    60
  );
  await addEligibleToPool(redis, driverId, SOMEWHERE.latitude, SOMEWHERE.longitude);
  return driverId;
}

function driverContext(driverId: string): ConnectionContext {
  return Object.freeze({ userId: `user-${driverId}`, role: 'driver', driverId, sessionId: null });
}

function clientContext(userId: string): ConnectionContext {
  return Object.freeze({ userId, role: 'client', driverId: null, sessionId: null });
}

/** Faux WebSocket : ProposalLifecycle ne lit que `readyState`/`OPEN` et écrit via `send`, aucune
 * connexion réseau réelle nécessaire -- même choix que test/nearby.test.ts. */
function fakeSocket() {
  const messages: { type: string; payload: Record<string, unknown> }[] = [];
  const socket = {
    readyState: 1,
    OPEN: 1,
    send: (data: string) => messages.push(JSON.parse(data)),
  };
  return { socket: socket as unknown as WebSocket, messages };
}

/** Le délai d'acceptation vient d'Odoo avec chaque proposition (18 novembre : Odoo seule source,
 * `babana.proposal_window_seconds`) -- 15 s ici comme le défaut d'Odoo, sauf scénario contraire. */
function proposalDetails(rideId: string, clientUserId: string, acceptanceTimeoutSeconds = 15): ProposalDetails {
  return {
    rideId,
    clientUserId,
    origin: { latitude: 4.05, longitude: 9.7 },
    destination: { latitude: 4.06, longitude: 9.72 },
    amount: 1_200,
    distanceMeters: 3_400,
    clientPhoneNumber: '+237691234567',
    pickupNote: null,
    acceptanceTimeoutSeconds,
  };
}

describe('ProposalLifecycle (L3-07)', () => {
  test('tiers : seule la mention circule dans les propositions et leur confirmation', async () => {
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(configWith(), redis, registry);
    const driverId = await availableDriver('third-party');
    const rideId = randomUUID();
    const driver = fakeSocket();
    registry.add(driverContext(driverId), driver.socket);
    const details = { ...proposalDetails(rideId, id('booker')), thirdParty: true, clientPhoneNumber: null };
    await lifecycle.propose(driverId, details);
    assert.equal((driver.messages[0]!.payload as { thirdParty?: boolean }).thirdParty, true);
    assert.ok(!('clientPhoneNumber' in (driver.messages[0]!.payload as object)));
    assert.equal(await lifecycle.accept(driverId, rideId), true);
    assert.deepEqual(driver.messages[1]!.payload, { rideId, thirdParty: true, clientPhoneNumber: null });
  });

  test('critère 1 -- une acceptation dans le délai pose l\'engagement et notifie le client (ride.assigned)', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('accept-driver');
    const clientUserId = id('accept-client');
    const rideId = randomUUID();

    // D41 (amoa/questions/REPONSES-2026-08-25.md §2) : ride.assigned porte désormais de quoi
    // reconnaître la moto -- seedé directement dans le cache (setDriverProfile), même patron que
    // nearby.test.ts, pour ne pas dépendre d'un Odoo réellement joignable dans ce test unitaire.
    const profile: DriverProfile = {
      firstName: 'Paul',
      lastName: 'Ekwalla',
      photoUrl: 'https://storage.babana.cm/mock/drivers/paul.jpg',
      rating: 4.8,
      motorcycleClass: 'standard',
      licensePlate: 'LT-1234-BC',
      phoneNumber: '+237655000111',
    };
    await setDriverProfile(redis, driverId, profile);

    const driverSocket = fakeSocket();
    const clientSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);
    registry.add(clientContext(clientUserId), clientSocket.socket);

    const outcome = await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId));
    assert.equal(outcome.proposed, true);
    assert.equal(driverSocket.messages.length, 1);
    assert.equal(driverSocket.messages[0]!.type, 'proposal.new');
    assert.equal((driverSocket.messages[0]!.payload as { rideId: string }).rideId, rideId);

    const accepted = await lifecycle.accept(driverId, rideId);
    assert.equal(accepted, true);

    // D49 (31 août) : le chauffeur reçoit un accusé de réception dédié, symétrique de
    // `ride.assigned` -- plus aucun délai deviné côté ProposalScreen.
    assert.deepEqual(
      driverSocket.messages.map((m) => m.type),
      ['proposal.new', 'proposal.accepted']
    );
    // D42 (amoa/questions/REPONSES-2026-09-02.md §1) : le numéro du client voyage dans l'accusé
    // immédiat, pas dans un message séparé -- lu depuis proposalDetails() ci-dessus (posé par
    // propose(), déjà en Redis, jamais un appel Odoo).
    assert.deepEqual(driverSocket.messages[1]!.payload, { rideId, clientPhoneNumber: '+237691234567' });

    assert.equal(await isReserved(redis, driverId), false, 'la réservation doit avoir été remplacée');
    assert.equal(await isEngaged(redis, driverId), true, 'critère 1 -- engagement posé à l\'acceptation');
    assert.equal(await isInPool(redis, driverId), false, 'un chauffeur engagé ne doit jamais réapparaître dans le pool');

    assert.equal(clientSocket.messages.length, 1);
    assert.equal(clientSocket.messages[0]!.type, 'ride.assigned');
    assert.deepEqual(clientSocket.messages[0]!.payload, {
      rideId,
      driverId,
      firstName: profile.firstName,
      // 15 novembre : le nom complet du chauffeur, à l'affectation seulement.
      lastName: profile.lastName,
      photoUrl: profile.photoUrl,
      motorcycleClass: profile.motorcycleClass,
      licensePlate: profile.licensePlate,
      phoneNumber: profile.phoneNumber,
    });
  });

  test('critère 1 bis -- un profil pas encore synchronisé dégrade en null, ne bloque pas ride.assigned (D30/D41)', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('accept-driver-no-profile');
    const clientUserId = id('accept-client-no-profile');
    const rideId = randomUUID();

    const driverSocket = fakeSocket();
    const clientSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);
    registry.add(clientContext(clientUserId), clientSocket.socket);

    await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId));
    const accepted = await lifecycle.accept(driverId, rideId);
    assert.equal(accepted, true);

    assert.equal(clientSocket.messages.length, 1);
    assert.deepEqual(clientSocket.messages[0]!.payload, {
      rideId,
      driverId,
      firstName: null,
      lastName: null,
      photoUrl: null,
      motorcycleClass: null,
      licensePlate: null,
      phoneNumber: null,
    });
  });

  test('critère 2 -- le refus explicite libère le chauffeur et notifie le client (ride.rejected), sans proposal.expired', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('reject-driver');
    const clientUserId = id('reject-client');
    const rideId = randomUUID();

    const driverSocket = fakeSocket();
    const clientSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);
    registry.add(clientContext(clientUserId), clientSocket.socket);

    await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId));
    const rejected = await lifecycle.reject(driverId, rideId);
    assert.equal(rejected, true);

    assert.equal(await isReserved(redis, driverId), false);
    assert.equal(await isEngaged(redis, driverId), false, 'un refus ne pose jamais l\'engagement');
    assert.equal(await isInPool(redis, driverId), true, 'le chauffeur, toujours en ligne, doit réintégrer le pool');

    const clientMessageTypes = clientSocket.messages.map((m) => m.type);
    assert.deepEqual(clientMessageTypes, ['ride.rejected']);
    // L6-08 a besoin de savoir QUEL chauffeur a refusé (pour l'écarter de la liste actualisée)
    // et POURQUOI (refus explicite vs expiration -- ce ne sont pas la même chose pour le client,
    // spécification L6-08) : les deux champs manquaient à la charge utile avant cette nuit.
    assert.deepEqual(clientSocket.messages[0]!.payload, { rideId, driverId, reason: 'driver_rejected' });

    const driverMessageTypes = driverSocket.messages.map((m) => m.type);
    assert.deepEqual(driverMessageTypes, ['proposal.new'], 'aucun proposal.expired sur un refus explicite -- motif distinct de l\'expiration');
  });

  test('critère 3 -- l\'expiration libère le chauffeur et notifie client (ride.rejected) et chauffeur (proposal.expired)', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('expire-driver');
    const clientUserId = id('expire-client');
    const rideId = randomUUID();

    const driverSocket = fakeSocket();
    const clientSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);
    registry.add(clientContext(clientUserId), clientSocket.socket);

    await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId, 1));

    // Délai configuré à 1 s ci-dessus : laisser largement le temps au minuteur de se déclencher.
    await new Promise((resolve) => setTimeout(resolve, 1_500));

    assert.equal(await isReserved(redis, driverId), false);
    assert.equal(await isEngaged(redis, driverId), false);
    assert.equal(await isInPool(redis, driverId), true, 'le chauffeur doit être réintégré au pool, sans appel explicite');

    const clientMessageTypes = clientSocket.messages.map((m) => m.type);
    assert.deepEqual(clientMessageTypes, ['ride.rejected']);
    assert.deepEqual(clientSocket.messages[0]!.payload, { rideId, driverId, reason: 'driver_timeout' });

    const driverMessageTypes = driverSocket.messages.map((m) => m.type);
    assert.deepEqual(driverMessageTypes, ['proposal.new', 'proposal.expired']);
  });

  test("critère 4 -- une acceptation arrivant après l'expiration échoue proprement, sans engagement ni message supplémentaire", async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('late-accept-driver');
    const clientUserId = id('late-accept-client');
    const rideId = randomUUID();

    const driverSocket = fakeSocket();
    const clientSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);
    registry.add(clientContext(clientUserId), clientSocket.socket);

    await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId, 1));
    await new Promise((resolve) => setTimeout(resolve, 1_500));

    const messagesBeforeLateAccept = clientSocket.messages.length;
    const accepted = await lifecycle.accept(driverId, rideId);

    assert.equal(accepted, false, 'une acceptation tardive ne doit jamais réussir');
    assert.equal(await isEngaged(redis, driverId), false, 'ne doit jamais poser l\'engagement après expiration');
    assert.equal(
      clientSocket.messages.length,
      messagesBeforeLateAccept,
      'aucun message supplémentaire (pas de second ride.assigned après le ride.rejected de l\'expiration)'
    );
  });

  test('critère 5 -- une double acceptation ne produit qu\'une transition', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('double-accept-driver');
    const clientUserId = id('double-accept-client');
    const rideId = randomUUID();

    const driverSocket = fakeSocket();
    const clientSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);
    registry.add(clientContext(clientUserId), clientSocket.socket);

    await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId));

    const [first, second] = await Promise.all([
      lifecycle.accept(driverId, rideId),
      lifecycle.accept(driverId, rideId),
    ]);

    assert.equal([first, second].filter(Boolean).length, 1, 'exactement une des deux acceptations doit réussir');
    assert.equal(
      clientSocket.messages.filter((m) => m.type === 'ride.assigned').length,
      1,
      'une seule transition, un seul message ride.assigned'
    );
    assert.equal(
      driverSocket.messages.filter((m) => m.type === 'proposal.accepted').length,
      1,
      'D49 -- un seul accusé de réception, celui de l\'acceptation qui a gagné la résolution atomique'
    );
    assert.equal(
      driverSocket.messages.filter((m) => m.type === 'proposal.expired').length,
      0,
      'l’acceptation perdante ne contredit pas la gagnante'
    );
  });

  test("une acceptation d'une proposition déjà relâchée (course annulée par le client) reçoit proposal.expired, jamais le silence", async () => {
    // Vu le 31 octobre : la course annulée relâche la réservation (`cancel`) ; le chauffeur, qui
    // n'en savait rien, accepte -- et restait indéfiniment sur « Envoi de votre acceptation… ».
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);
    const driverId = await availableDriver('accept-released-driver');
    const rideId = randomUUID();
    const driverSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);
    await lifecycle.propose(driverId, proposalDetails(rideId, id('accept-released-client')));
    await lifecycle.cancel(driverId);

    const accepted = await lifecycle.accept(driverId, rideId);

    assert.equal(accepted, false);
    const expired = driverSocket.messages.filter((m) => m.type === 'proposal.expired');
    assert.equal(expired.length, 1);
    assert.equal(expired[0]!.payload.rideId, rideId);
    assert.equal(await isEngaged(redis, driverId), false);
  });

  test("une acceptation pour une autre course ne désarme pas l'échéance de la proposition en cours", async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);
    const driverId = await availableDriver('stale-accept-driver');
    const clientUserId = id('stale-accept-client');
    const rideId = randomUUID();
    const driverSocket = fakeSocket();
    const clientSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);
    registry.add(clientContext(clientUserId), clientSocket.socket);
    await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId, 1));

    assert.equal(await lifecycle.accept(driverId, randomUUID()), false);
    await new Promise((resolve) => setTimeout(resolve, 1_500));

    assert.ok(
      driverSocket.messages.some((m) => m.type === 'proposal.expired' && m.payload.rideId === rideId),
      'la proposition en cours expire toujours à son échéance'
    );
    assert.ok(clientSocket.messages.some((m) => m.type === 'ride.rejected'));
  });

  test('critère 6 -- le délai est celui que transmet Odoo avec la proposition, pas une valeur du service', async () => {
    // Même service, même configuration : seul le délai porté par chaque proposition diffère.
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(configWith(), redis, registry);

    const driverShort = await availableDriver('config-short-driver');
    await lifecycle.propose(driverShort, proposalDetails(randomUUID(), id('config-short-client'), 1));

    const driverLong = await availableDriver('config-long-driver');
    await lifecycle.propose(driverLong, proposalDetails(randomUUID(), id('config-long-client'), 20));

    await new Promise((resolve) => setTimeout(resolve, 1_500));

    assert.equal(await isReserved(redis, driverShort), false, 'expiré : le délai court doit avoir déclenché la libération');
    assert.equal(await isReserved(redis, driverLong), true, 'pas expiré : le délai long ne doit pas encore avoir déclenché');
  });

  test('la réservation dure le délai transmis plus la marge du service -- le filet Redis tombe toujours après le minuteur', async () => {
    const lifecycle = new ProposalLifecycle(configWith({ RESERVATION_TTL_MARGIN_SECONDS: '10' }), redis, new ConnectionRegistry());
    const driverId = await availableDriver('ttl-margin-driver');
    await lifecycle.propose(driverId, proposalDetails(randomUUID(), id('ttl-margin-client'), 5));

    for (const key of [proposalRecordKey(driverId), `babana:driver:proposal:rideId:${driverId}`]) {
      const ttl = await redis.ttl(key);
      assert.ok(ttl > 12 && ttl <= 15, `${key} : 5 s + 10 s de marge, obtenu ${ttl} s`);
    }
  });

  test('D51 -- proposal.new porte la distance à vide (Haversine) jusqu\'au point de prise en charge', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('d51-driver');
    // Repositionne le chauffeur à ~1,1 km à l'est de SOMEWHERE (0,01 deg de longitude).
    await storePosition(
      redis,
      driverId,
      { latitude: SOMEWHERE.latitude, longitude: SOMEWHERE.longitude + 0.01, accuracyMeters: 10, speedMetersPerSecond: 0, headingDegrees: 0, capturedAtMs: Date.now() },
      60
    );
    const clientUserId = id('d51-client');
    const rideId = randomUUID();
    const driverSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);

    // proposalDetails.origin == SOMEWHERE : la distance à vide est celle position -> origin.
    await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId));

    const proposalNew = driverSocket.messages.find((m) => m.type === 'proposal.new');
    assert.ok(proposalNew, 'proposal.new doit avoir été émis');
    const approach = (proposalNew!.payload as { distanceToOriginMeters: number }).distanceToOriginMeters;
    // ~1,1 km à cette latitude -- large fourchette, on vérifie l'ordre de grandeur, pas une valeur exacte.
    assert.ok(approach > 900 && approach < 1_300, `distance à vide plausible attendue, obtenu ${approach}`);
    assert.equal(Number.isInteger(approach), true, 'distance arrondie à l\'entier');
  });

  test('D51 -- distanceToOriginMeters vaut null si la position du chauffeur n\'est plus lisible', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('d51-noposition-driver');
    // La position expire (ou disparaît) entre la sélection et la réservation -- le pool et la
    // clé de position ont des durées de vie distinctes.
    await redis.del(positionKey(driverId));
    const driverSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);

    const outcome = await lifecycle.propose(driverId, proposalDetails(randomUUID(), id('d51-noposition-client')));
    assert.equal(outcome.proposed, true, 'la proposition part malgré la position manquante');
    const proposalNew = driverSocket.messages.find((m) => m.type === 'proposal.new');
    assert.equal((proposalNew!.payload as { distanceToOriginMeters: number | null }).distanceToOriginMeters, null);
  });

  test('échoue proprement (aucune réservation) si le chauffeur n\'est pas disponible', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = id('never-online-driver');
    usedDriverIds.add(driverId);

    const outcome = await lifecycle.propose(driverId, proposalDetails(randomUUID(), id('no-driver-client')));
    assert.deepEqual(outcome, { proposed: false });
  });
});

describe('ProposalLifecycle -- notification push et relecture (L7-04)', () => {
  function capturingNotifier() {
    const calls: ProposalNotifyParams[] = [];
    const notifier: ProposalNotifier = (_config, params) => {
      calls.push(params);
    };
    return { calls, notifier };
  }

  test('critère 1 -- la notification part EN PARALLÈLE du proposal.new, jamais à sa place (même chauffeur connecté)', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const { calls, notifier } = capturingNotifier();
    const lifecycle = new ProposalLifecycle(config, redis, registry, notifier);

    const driverId = await availableDriver('l704-parallel');
    const clientUserId = id('l704-parallel-client');
    const rideId = randomUUID();
    const driverSocket = fakeSocket();
    // Chauffeur bel et bien connecté : la notification part quand même (dédupliquée côté app).
    registry.add(driverContext(driverId), driverSocket.socket);

    const outcome = await lifecycle.propose(driverId, proposalDetails(rideId, clientUserId));
    assert.equal(outcome.proposed, true);

    assert.equal(driverSocket.messages[0]!.type, 'proposal.new');
    assert.equal(calls.length, 1, 'la notification push est déclenchée une fois');
    assert.equal(calls[0]!.driverId, driverId);
    assert.equal(calls[0]!.rideId, rideId);
    assert.equal(
      calls[0]!.expiresAt,
      (outcome as { proposed: true; expiresAt: string }).expiresAt,
      'la notification porte la véritable échéance'
    );
  });

  test("aligne les deux durées -- l'enregistrement stocke l'échéance d'acceptation, pas le TTL de réservation", async () => {
    // Délais volontairement écartés : acceptation 20 s, réservation 20 + 20 = 40 s. Prendre l'un
    // pour l'autre donnerait vingt secondes d'erreur sur le compte à rebours.
    const config = configWith({ RESERVATION_TTL_MARGIN_SECONDS: '20' });
    const registry = new ConnectionRegistry();
    const { notifier } = capturingNotifier();
    const lifecycle = new ProposalLifecycle(config, redis, registry, notifier);

    const driverId = await availableDriver('l704-durations');
    const rideId = randomUUID();
    const before = Date.now();
    await lifecycle.propose(driverId, proposalDetails(rideId, id('l704-durations-client'), 20));

    const raw = await redis.get(proposalRecordKey(driverId));
    assert.ok(raw, "l'enregistrement de proposition existe");
    const stored = JSON.parse(raw!) as { expiresAt: string; emittedAt: string };
    const remainingMs = Date.parse(stored.expiresAt) - before;
    assert.ok(
      remainingMs > 17_000 && remainingMs <= 21_000,
      `échéance ~20 s (acceptation), pas ~40 s (réservation) -- obtenu ${remainingMs} ms`
    );
    assert.ok(Math.abs(Date.parse(stored.emittedAt) - before) < 2_000, 'emittedAt = instant d’émission');
  });

  test('l’indication du client (pickupNote) part avec proposal.new et revient à la resynchronisation', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const lifecycle = new ProposalLifecycle(config, redis, registry);

    const driverId = await availableDriver('note-driver');
    const rideId = randomUUID();
    const driverSocket = fakeSocket();
    registry.add(driverContext(driverId), driverSocket.socket);

    await lifecycle.propose(driverId, { ...proposalDetails(rideId, id('note-client')), pickupNote: 'Devant la pharmacie du rond-point' });

    const proposalNew = driverSocket.messages.find((m) => m.type === 'proposal.new');
    assert.equal((proposalNew!.payload as { pickupNote: string | null }).pickupNote, 'Devant la pharmacie du rond-point');
    const peeked = await lifecycle.peekActiveProposal(driverId);
    assert.equal(peeked!.pickupNote, 'Devant la pharmacie du rond-point');
  });

  test('peekActiveProposal restitue la proposition vivante avec son échéance réelle -- pas trente secondes fraîches', async () => {
    // Délai posé ici (D76) : le scénario raisonne sur 30 s, quel que soit le défaut d'Odoo
    // (15 s depuis le 18 novembre). Réservation : 30 + 30 s de marge.
    const config = configWith();
    const registry = new ConnectionRegistry();
    const { notifier } = capturingNotifier();
    const lifecycle = new ProposalLifecycle(config, redis, registry, notifier);

    const driverId = await availableDriver('l704-peek-live');
    const rideId = randomUUID();
    await lifecycle.propose(driverId, proposalDetails(rideId, id('l704-peek-live-client'), 30));

    // 25 s après l'émission : il doit rester ~5 s, pas 30.
    const twentyFiveSecondsLater = Date.now() + 25_000;
    const peeked = await lifecycle.peekActiveProposal(driverId, twentyFiveSecondsLater);
    assert.ok(peeked, 'la proposition est toujours à prendre');
    assert.equal(peeked!.rideId, rideId);
    const remaining = Date.parse(peeked!.expiresAt) - twentyFiveSecondsLater;
    assert.ok(remaining > 0 && remaining <= 6_000, `~5 s restantes, pas 30 (${remaining} ms)`);
    assert.equal(typeof peeked!.emittedAt, 'string');
  });

  test('peekActiveProposal renvoie null pour une proposition déjà échue -- une notification ouverte trop tard n’affiche pas les boutons (critère 3)', async () => {
    // Délai posé ici (D76) : le scénario raisonne sur 30 s, quel que soit le défaut d'Odoo
    // (15 s depuis le 18 novembre). Réservation : 30 + 30 s de marge.
    const config = configWith();
    const registry = new ConnectionRegistry();
    const { notifier } = capturingNotifier();
    const lifecycle = new ProposalLifecycle(config, redis, registry, notifier);

    const driverId = await availableDriver('l704-peek-expired');
    const rideId = randomUUID();
    await lifecycle.propose(driverId, proposalDetails(rideId, id('l704-peek-expired-client'), 30));

    // Bien après l'échéance d'acceptation (30 s) mais avant l'expiration Redis (60 s) :
    // l'enregistrement est encore là, mais la proposition n'est plus à prendre.
    const wellAfterDeadline = Date.now() + 40_000;
    assert.equal(await lifecycle.peekActiveProposal(driverId, wellAfterDeadline), null);
  });

  test('peekActiveProposal renvoie null une fois la proposition résolue (acceptée)', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const { notifier } = capturingNotifier();
    const lifecycle = new ProposalLifecycle(config, redis, registry, notifier);

    const driverId = await availableDriver('l704-peek-accepted');
    const rideId = randomUUID();
    await lifecycle.propose(driverId, proposalDetails(rideId, id('l704-peek-accepted-client')));
    assert.equal(await lifecycle.accept(driverId, rideId), true);

    assert.equal(await lifecycle.peekActiveProposal(driverId), null, 'plus de proposition à relire après acceptation');
  });

  test('peekActiveProposal renvoie null quand il n’y a jamais eu de proposition -- l’absence est un fait, pas un silence', async () => {
    const config = configWith();
    const registry = new ConnectionRegistry();
    const { notifier } = capturingNotifier();
    const lifecycle = new ProposalLifecycle(config, redis, registry, notifier);

    const driverId = id('l704-peek-none');
    usedDriverIds.add(driverId);
    assert.equal(await lifecycle.peekActiveProposal(driverId), null);
  });
});
