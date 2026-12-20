// RIDE-CHECK (20 décembre) : « Tout va bien ? » -- contre un Redis réel, comme l'accumulation : tout
// l'état vit dans un HASH (restart-safe), ce qu'une imitation en mémoire ne prouverait pas.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { answerRideCheck, endRideCheck, evaluateRideCheck, rideCheckKey, startRideCheck } from '../src/tracking/ride-check';

const REDIS_URL = `${process.env.REDIS_URL ?? 'redis://localhost:6379'}/1`;
const OPTIONS = { stationaryRadiusMeters: 50, ttlSeconds: 3600 };
// Destination plein nord du départ : les distances du test se lisent en kilomètres de latitude.
const DEST = { latitude: 4.0921, longitude: 9.7679 };
const START = { latitude: 4.0511, longitude: 9.7679 };
// ~1,1 km vers le nord (vers la destination) puis vers le sud (en s'en éloignant).
const north = (p: { latitude: number; longitude: number }, km: number) => ({ latitude: p.latitude + km / 111.32, longitude: p.longitude });

let redis: Redis;
before(() => {
  redis = new Redis(REDIS_URL);
});
after(async () => {
  await redis.quit();
});

let driverId: string;
let rideId: string;
const CLIENT = 'client-user';
beforeEach(async () => {
  driverId = `drv-${randomUUID()}`;
  rideId = randomUUID();
});

async function start(settings: Partial<{ stopSeconds: number; detourMeters: number; answerSeconds: number }> = {}) {
  await startRideCheck(
    redis,
    driverId,
    {
      rideId,
      clientUserId: CLIENT,
      settings: { stopSeconds: 600, detourMeters: 2000, answerSeconds: 120, question: 'Tout va bien ?', destination: DEST, ...settings },
    },
    3600
  );
}

describe('arrêt prolongé', () => {
  test('la question part après la durée réglée sans bouger, une seule fois', async () => {
    await start({ stopSeconds: 600 });
    const t0 = 1_000_000;
    assert.equal(await evaluateRideCheck(redis, driverId, START, OPTIONS, t0), null);
    // Du bruit GPS dans le cercle d'immobilité ne remet pas l'horloge à zéro.
    assert.equal(await evaluateRideCheck(redis, driverId, north(START, 0.02), OPTIONS, t0 + 300_000), null);
    const ask = await evaluateRideCheck(redis, driverId, START, OPTIONS, t0 + 600_000);
    assert.deepEqual(ask, { type: 'ask', rideId, clientUserId: CLIENT, reason: 'long_stop', question: 'Tout va bien ?', answerWithinSeconds: 120 });
    // Répondu : plus jamais pour ce motif, même arrêté encore longtemps.
    assert.equal(await answerRideCheck(redis, driverId, { rideId, clientUserId: CLIENT }), true);
    assert.equal(await evaluateRideCheck(redis, driverId, START, OPTIONS, t0 + 1_800_000), null);
  });

  test('une moto qui roule ne déclenche rien', async () => {
    await start({ stopSeconds: 60 });
    let at = 0;
    let p = START;
    for (let i = 0; i < 20; i += 1) {
      p = north(p, 0.1);
      at += 30_000;
      // eslint-disable-next-line no-await-in-loop
      assert.equal(await evaluateRideCheck(redis, driverId, p, OPTIONS, at), null);
    }
  });

  test('zéro coupe le contrôle', async () => {
    await start({ stopSeconds: 0, detourMeters: 0 });
    await evaluateRideCheck(redis, driverId, START, OPTIONS, 0);
    assert.equal(await evaluateRideCheck(redis, driverId, START, OPTIONS, 10 * 3_600_000), null);
  });
});

describe('détour', () => {
  test('s’éloigner de la destination au-delà du plus près atteint déclenche la question', async () => {
    await start({ stopSeconds: 0, detourMeters: 1000 });
    const closest = north(START, 2); // 2 km plus près de la destination
    assert.equal(await evaluateRideCheck(redis, driverId, START, OPTIONS, 0), null);
    assert.equal(await evaluateRideCheck(redis, driverId, closest, OPTIONS, 60_000), null);
    // Repartir de 0,8 km en arrière : sous le seuil.
    assert.equal(await evaluateRideCheck(redis, driverId, north(closest, -0.8), OPTIONS, 120_000), null);
    const ask = await evaluateRideCheck(redis, driverId, north(closest, -1.2), OPTIONS, 180_000);
    assert.equal(ask?.type, 'ask');
    assert.equal(ask?.type === 'ask' && ask.reason, 'detour');
  });
});

describe('sans réponse', () => {
  test('l’échéance passée, l’agence est alertée une fois, à la position du moment', async () => {
    await start({ stopSeconds: 60, answerSeconds: 120 });
    await evaluateRideCheck(redis, driverId, START, OPTIONS, 0);
    assert.equal((await evaluateRideCheck(redis, driverId, START, OPTIONS, 60_000))?.type, 'ask');
    assert.equal(await evaluateRideCheck(redis, driverId, START, OPTIONS, 120_000), null);
    const escalate = await evaluateRideCheck(redis, driverId, START, OPTIONS, 180_000);
    assert.deepEqual(escalate, { type: 'escalate', rideId, reason: 'long_stop', latitude: START.latitude, longitude: START.longitude });
    assert.equal(await evaluateRideCheck(redis, driverId, START, OPTIONS, 240_000), null);
  });

  test('seul le client de la course lève la question', async () => {
    await start({ stopSeconds: 60 });
    await evaluateRideCheck(redis, driverId, START, OPTIONS, 0);
    await evaluateRideCheck(redis, driverId, START, OPTIONS, 60_000);
    assert.equal(await answerRideCheck(redis, driverId, { rideId, clientUserId: 'someone-else' }), false);
    assert.equal(await answerRideCheck(redis, driverId, { rideId: randomUUID(), clientUserId: CLIENT }), false);
    assert.equal((await evaluateRideCheck(redis, driverId, START, OPTIONS, 200_000))?.type, 'escalate');
  });
});

test('fin de course : plus rien n’est évalué', async () => {
  await start({ stopSeconds: 60 });
  await evaluateRideCheck(redis, driverId, START, OPTIONS, 0);
  await endRideCheck(redis, driverId);
  assert.equal(await redis.exists(rideCheckKey(driverId)), 0);
  assert.equal(await evaluateRideCheck(redis, driverId, START, OPTIONS, 600_000), null);
});
