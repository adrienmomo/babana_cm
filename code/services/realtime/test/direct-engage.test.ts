// Course directe (27 novembre) : le chauffeur prend lui-même un client dans la rue, et passe en un
// seul geste de libre à engagé (`ride/state.lua`, action `engage-direct`). Contre un Redis réel :
// la gate qui empêche une proposition de l'app et une course directe de prendre le même chauffeur
// est dans le script, une imitation en mémoire ne prouverait rien (invariant 4).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { reserveDriver, reserveNearestDriver, releaseDriver } from '../src/reservation/reserve';
import { isInPool, removeFromPool } from '../src/redis/geo-index';
import { addEligibleToPool } from '../src/redis/pool-eligibility';
import { storePosition, positionKey } from '../src/redis/positions';
import { setOnline, setOffline } from '../src/driver/availability';
import { engageDirect, getState, rideOwnerKey, rideStateKey } from '../src/ride/state';
import { TEST_REDIS_URL } from './helpers/redis';

const RUN_ID = randomUUID().slice(0, 8);
let redis: Redis;
const usedIds = new Set<string>();
const usedRides = new Set<string>();

before(() => {
  redis = new Redis(TEST_REDIS_URL);
});

after(async () => {
  await Promise.all([
    ...[...usedIds].flatMap((driverId) => [
      removeFromPool(redis, driverId),
      setOffline(redis, driverId),
      redis.del(rideStateKey(driverId)),
      redis.del(positionKey(driverId)),
    ]),
    ...[...usedRides].map((rideId) => redis.del(rideOwnerKey(rideId))),
  ]);
  redis.disconnect();
});

// Un point propre à ce fichier : d'autres tests laissent des chauffeurs au point commun (D73).
let spotIndex = 0;
function uniqueSpot(): { latitude: number; longitude: number } {
  spotIndex += 1;
  return { latitude: 3.7 + spotIndex * 0.02, longitude: 9.9 };
}

function rideId(): string {
  const value = randomUUID();
  usedRides.add(value);
  return value;
}

async function availableDriverAt(label: string, at: { latitude: number; longitude: number }): Promise<string> {
  const driverId = `${label}-${RUN_ID}`;
  usedIds.add(driverId);
  await setOnline(redis, driverId);
  await storePosition(
    redis,
    driverId,
    { ...at, accuracyMeters: 10, speedMetersPerSecond: 0, headingDegrees: 0, capturedAtMs: Date.now() },
    60
  );
  await addEligibleToPool(redis, driverId, at.latitude, at.longitude);
  return driverId;
}

describe('engageDirect -- libre -> engagé en un seul geste', () => {
  test('engage un chauffeur libre sur la course, le retire du vivier, pose l’index inverse', async () => {
    const driverId = await availableDriverAt('direct-free', uniqueSpot());
    const ride = rideId();

    assert.equal(await engageDirect(redis, driverId, ride), true);

    assert.equal(await getState(redis, driverId), 'engaged');
    assert.equal(await redis.hget(rideStateKey(driverId), 'rideId'), ride);
    assert.equal(await redis.get(rideOwnerKey(ride)), driverId);
    assert.equal(await isInPool(redis, driverId), false);
    assert.equal(await redis.ttl(rideStateKey(driverId)), -1, 'un engagement n’expire jamais tout seul (D26)');
  });

  test('un chauffeur hors du vivier (hors ligne, sans position) est engagé aussi', async () => {
    const driverId = `direct-offline-${RUN_ID}`;
    usedIds.add(driverId);
    assert.equal(await engageDirect(redis, driverId, rideId()), true);
    assert.equal(await getState(redis, driverId), 'engaged');
  });

  test('refusé si une proposition de l’app vient de le réserver', async () => {
    const driverId = await availableDriverAt('direct-reserved', uniqueSpot());
    assert.deepEqual(await reserveDriver(redis, driverId, 30), { reserved: true });

    assert.equal(await engageDirect(redis, driverId, rideId()), false);
    assert.equal(await getState(redis, driverId), 'reserved', 'la proposition garde le chauffeur');
  });

  test('refusé s’il est déjà engagé sur une autre course', async () => {
    const driverId = await availableDriverAt('direct-busy', uniqueSpot());
    const first = rideId();
    await engageDirect(redis, driverId, first);

    assert.equal(await engageDirect(redis, driverId, rideId()), false);
    assert.equal(await redis.hget(rideStateKey(driverId), 'rideId'), first);
  });

  test('rejoué pour la même course, il réussit sans rien changer', async () => {
    const driverId = await availableDriverAt('direct-replay', uniqueSpot());
    const ride = rideId();
    await engageDirect(redis, driverId, ride);
    assert.equal(await engageDirect(redis, driverId, ride), true);
  });

  test('un chauffeur engagé en direct n’est plus jamais choisi par une recherche', async () => {
    const spot = uniqueSpot();
    const driverId = await availableDriverAt('direct-hidden', spot);
    await engageDirect(redis, driverId, rideId());

    const chosen = await reserveNearestDriver(redis, { origin: spot, radiusMeters: 300, ttlSeconds: 30, preferredDriverIds: [driverId] });
    assert.equal(chosen, null);
  });

  test('relâché (compensation d’Odoo), il retrouve le vivier', async () => {
    const spot = uniqueSpot();
    const driverId = await availableDriverAt('direct-release', spot);
    await engageDirect(redis, driverId, rideId());

    await releaseDriver(redis, driverId);

    assert.equal(await getState(redis, driverId), null);
    assert.equal(await isInPool(redis, driverId), true);
  });
});

describe('engageDirect contre reserve-nearest, en même temps -- un seul gagne (invariant 4)', () => {
  // Deux connexions, et l'ordre d'envoi alterné d'un tour à l'autre : sur une seule connexion, les
  // deux scripts passeraient toujours dans le même ordre, et le cas « la proposition réserve
  // d'abord » ne serait jamais exercé -- vérifié : sans la gate du script, ce test-là passait.
  test('sur 30 courses simultanées, jamais les deux à la fois', async () => {
    const other = new Redis(TEST_REDIS_URL);
    try {
      for (let round = 0; round < 30; round += 1) {
        const spot = uniqueSpot();
        // eslint-disable-next-line no-await-in-loop -- chaque tour pose son propre chauffeur.
        const driverId = await availableDriverAt(`direct-race-${round}`, spot);
        const ride = rideId();
        const direct = () => engageDirect(redis, driverId, ride);
        const nearest = () => reserveNearestDriver(other, { origin: spot, radiusMeters: 300, ttlSeconds: 30 });
        // eslint-disable-next-line no-await-in-loop -- les deux gestes partent ensemble, tour par tour.
        const [engaged, chosen] =
          round % 2 === 0
            ? await Promise.all([direct(), nearest()])
            : await Promise.all([nearest(), direct()]).then(([c, e]) => [e, c] as const);
        assert.equal(Number(engaged) + Number(chosen === driverId), 1, `tour ${round}`);
      }
    } finally {
      other.disconnect();
    }
  });
});
