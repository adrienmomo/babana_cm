import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  ClientToServerMessageSchema,
  PositionUpdateMessageSchema,
  AvailabilitySetMessageSchema,
  ProposalAcceptMessageSchema,
  ProposalRejectMessageSchema,
  ProposalSeenMessageSchema,
  NearbySubscribeMessageSchema,
  NearbyUnsubscribeMessageSchema,
  RideTrackMessageSchema,
  SessionResyncMessageSchema,
  RouteShareMessageSchema,
  ChatSendMessageSchema,
} from '../src/realtime/client-to-server';
import {
  ProposalNewMessageSchema,
  ProposalExpiredMessageSchema,
  ProposalAcceptedMessageSchema,
  RideCancelledMessageSchema,
  NearbyDriversMessageSchema,
  NearbySubscribeAckMessageSchema,
  RideTrackAckMessageSchema,
  RideProposedMessageSchema,
  RideAssignedMessageSchema,
  RideRejectedMessageSchema,
  DriverPositionMessageSchema,
  RideStartedMessageSchema,
  RideCompletedMessageSchema,
  SessionSyncedMessageSchema,
  RideRouteMessageSchema,
  DriverArrivedMessageSchema,
  ChatMessageMessageSchema,
  RideUnmatchedMessageSchema,
  ServerToClientMessageSchema,
} from '../src/realtime/server-to-client';
import { NEARBY_POSITION_PRECISION_DECIMALS, roundToNearbyPrecision } from '../src/http/common';

const rideId = randomUUID();
const driverId = randomUUID();
const now = '2026-08-10T07:00:00+01:00';

describe('critère 1 — chaque message a un nom, un schéma, et un émetteur unique', () => {
  test('aucun nom de message ne figure à la fois dans ClientToServer et ServerToClient', () => {
    const clientToServerTypes: string[] = ClientToServerMessageSchema.options.map((s) => s.shape.type.value);
    const serverToClientTypes: string[] = ServerToClientMessageSchema.options.map((s) => s.shape.type.value);
    const overlap = clientToServerTypes.filter((t) => serverToClientTypes.includes(t));
    assert.deepEqual(overlap, []);
  });

  test('aucun nom de message n\'est dupliqué au sein d\'une même direction', () => {
    for (const schema of [ClientToServerMessageSchema, ServerToClientMessageSchema]) {
      const types = schema.options.map((s) => s.shape.type.value);
      assert.deepEqual(types.length, new Set(types).size);
    }
  });
});

describe('exemples valides — chauffeur vers serveur', () => {
  test('position.update', () => {
    const msg = PositionUpdateMessageSchema.parse({
      type: 'position.update',
      id: randomUUID(),
      emittedAt: now,
      payload: { latitude: 4.05, longitude: 9.76, accuracyMeters: 8, speedMetersPerSecond: 6.2, headingDegrees: 180 },
    });
    assert.equal(msg.type, 'position.update');
    // Forme additive (L6-05) : un message à un seul point (aucun `precedingSamples` fourni) reste
    // valide, avec un tableau vide par défaut -- compatible avec tout appelant antérieur à L6-05.
    assert.deepEqual(msg.payload.precedingSamples, []);
  });

  test('position.update -- agrégation (L6-05) : plusieurs relevés accumulés dans un seul message', () => {
    const msg = PositionUpdateMessageSchema.parse({
      type: 'position.update',
      id: randomUUID(),
      emittedAt: now,
      payload: {
        latitude: 4.05,
        longitude: 9.76,
        accuracyMeters: 8,
        speedMetersPerSecond: 6.2,
        headingDegrees: 180,
        precedingSamples: [
          { latitude: 4.049, longitude: 9.759, accuracyMeters: 10, speedMetersPerSecond: 5.8, headingDegrees: 178, capturedAt: now },
          { latitude: 4.0495, longitude: 9.7595, accuracyMeters: 9, speedMetersPerSecond: 6.0, headingDegrees: 179, capturedAt: now },
        ],
      },
    });
    assert.equal(msg.payload.precedingSamples.length, 2);
  });

  test('availability.set', () => {
    assert.doesNotThrow(() =>
      AvailabilitySetMessageSchema.parse({
        type: 'availability.set',
        id: randomUUID(),
        emittedAt: now,
        payload: { online: true },
      })
    );
  });

  test('proposal.accept / proposal.reject', () => {
    assert.doesNotThrow(() =>
      ProposalAcceptMessageSchema.parse({ type: 'proposal.accept', id: randomUUID(), emittedAt: now, payload: { rideId } })
    );
    assert.doesNotThrow(() =>
      ProposalRejectMessageSchema.parse({ type: 'proposal.reject', id: randomUUID(), emittedAt: now, payload: { rideId } })
    );
  });

  test('proposal.seen (L7-04) -- porte l\'emittedAt d\'origine de la proposition', () => {
    assert.doesNotThrow(() =>
      ProposalSeenMessageSchema.parse({
        type: 'proposal.seen',
        id: randomUUID(),
        emittedAt: now,
        payload: { rideId, emittedAt: now, expiresAt: now },
      })
    );
    // `emittedAt` de la charge utile est requis : sans lui, aucun délai à mesurer.
    assert.throws(() =>
      ProposalSeenMessageSchema.parse({ type: 'proposal.seen', id: randomUUID(), emittedAt: now, payload: { rideId, expiresAt: now } })
    );
    // `expiresAt` aussi (18 novembre) : c'est le délai de la proposition, que le service n'a plus.
    assert.throws(() =>
      ProposalSeenMessageSchema.parse({ type: 'proposal.seen', id: randomUUID(), emittedAt: now, payload: { rideId, emittedAt: now } })
    );
  });
});

describe('exemples valides — client vers serveur', () => {
  test('nearby.subscribe / nearby.unsubscribe / ride.track', () => {
    assert.doesNotThrow(() =>
      NearbySubscribeMessageSchema.parse({
        type: 'nearby.subscribe',
        id: randomUUID(),
        emittedAt: now,
        payload: { position: { latitude: 4.05, longitude: 9.76 }, radiusMeters: 2000 },
      })
    );
    assert.doesNotThrow(() =>
      NearbyUnsubscribeMessageSchema.parse({ type: 'nearby.unsubscribe', id: randomUUID(), emittedAt: now, payload: {} })
    );
    assert.doesNotThrow(() =>
      RideTrackMessageSchema.parse({ type: 'ride.track', id: randomUUID(), emittedAt: now, payload: { rideId } })
    );
  });

  test('session.resync', () => {
    assert.doesNotThrow(() =>
      SessionResyncMessageSchema.parse({
        type: 'session.resync',
        id: randomUUID(),
        emittedAt: now,
        payload: { lastKnownRideId: rideId },
      })
    );
  });
});

describe('exemples valides — serveur vers chauffeur', () => {
  test('proposal.new / proposal.expired / ride.cancelled', () => {
    assert.doesNotThrow(() =>
      ProposalNewMessageSchema.parse({
        type: 'proposal.new',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          rideId,
          origin: { latitude: 4.05, longitude: 9.76 },
          destination: { latitude: 4.06, longitude: 9.78 },
          amount: 1200,
          distanceMeters: 4200,
          distanceToOriginMeters: 850,
          expiresAt: now,
        },
      })
    );
    // D51 : la distance à vide peut être null (position du chauffeur non lisible au moment de la
    // réservation), mais le champ lui-même n'est jamais absent.
    assert.doesNotThrow(() =>
      ProposalNewMessageSchema.parse({
        type: 'proposal.new',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          rideId,
          origin: { latitude: 4.05, longitude: 9.76 },
          destination: { latitude: 4.06, longitude: 9.78 },
          amount: 1200,
          distanceMeters: 4200,
          distanceToOriginMeters: null,
          expiresAt: now,
        },
      })
    );
    assert.throws(() =>
      ProposalNewMessageSchema.parse({
        type: 'proposal.new',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          rideId,
          origin: { latitude: 4.05, longitude: 9.76 },
          destination: { latitude: 4.06, longitude: 9.78 },
          amount: 1200,
          distanceMeters: 4200,
          expiresAt: now,
        },
      })
    );
    assert.doesNotThrow(() =>
      ProposalExpiredMessageSchema.parse({ type: 'proposal.expired', id: randomUUID(), emittedAt: now, payload: { rideId } })
    );
    assert.doesNotThrow(() =>
      ProposalAcceptedMessageSchema.parse({
        type: 'proposal.accepted',
        id: randomUUID(),
        emittedAt: now,
        payload: { rideId, clientPhoneNumber: '+237691234567' },
      })
    );
    // D42 : nullable (pas absent) -- même filet que le reste de ride.assigned (D30), mais le champ
    // lui-même est requis.
    assert.doesNotThrow(() =>
      ProposalAcceptedMessageSchema.parse({
        type: 'proposal.accepted',
        id: randomUUID(),
        emittedAt: now,
        payload: { rideId, clientPhoneNumber: null },
      })
    );
    assert.throws(() =>
      ProposalAcceptedMessageSchema.parse({ type: 'proposal.accepted', id: randomUUID(), emittedAt: now, payload: { rideId } })
    );
    assert.doesNotThrow(() =>
      RideCancelledMessageSchema.parse({
        type: 'ride.cancelled',
        id: randomUUID(),
        emittedAt: now,
        payload: { rideId, cancelledBy: 'client' },
      })
    );
  });

  test('ride.cancelled exige cancelledBy (L4-12) -- le destinataire doit savoir lequel des deux cas s\'est produit', () => {
    assert.throws(() =>
      RideCancelledMessageSchema.parse({ type: 'ride.cancelled', id: randomUUID(), emittedAt: now, payload: { rideId } })
    );
  });
});

describe('exemples valides — serveur vers client', () => {
  test('nearby.drivers / ride.proposed / ride.assigned / ride.rejected / driver.position / ride.started / ride.completed', () => {
    assert.doesNotThrow(() =>
      NearbyDriversMessageSchema.parse({
        type: 'nearby.drivers',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          drivers: [{ position: { latitude: 4.0509, longitude: 9.7683 }, distanceMeters: 350 }],
        },
      })
    );
    assert.doesNotThrow(() =>
      RideProposedMessageSchema.parse({
        type: 'ride.proposed',
        id: randomUUID(),
        emittedAt: now,
        payload: { rideId, driverId, proposalExpiresAt: now },
      })
    );
    assert.doesNotThrow(() =>
      RideAssignedMessageSchema.parse({
        type: 'ride.assigned',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          rideId,
          driverId,
          firstName: 'Paul',
          photoUrl: null,
          motorcycleClass: 'standard',
          licensePlate: 'LT-1234-BC',
          phoneNumber: '+237691234567',
        },
      })
    );
    // D42 : requis mais nullable -- absent doit échouer, null doit passer (même filet que les
    // quatre autres champs de ride.assigned, D30).
    assert.throws(() =>
      RideAssignedMessageSchema.parse({
        type: 'ride.assigned',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          rideId,
          driverId,
          firstName: 'Paul',
          photoUrl: null,
          motorcycleClass: 'standard',
          licensePlate: 'LT-1234-BC',
        },
      })
    );
    assert.doesNotThrow(() =>
      RideRejectedMessageSchema.parse({
        type: 'ride.rejected',
        id: randomUUID(),
        emittedAt: now,
        payload: { rideId, driverId, reason: 'driver_rejected' },
      })
    );
    assert.doesNotThrow(() =>
      DriverPositionMessageSchema.parse({
        type: 'driver.position',
        id: randomUUID(),
        emittedAt: now,
        payload: { rideId, position: { latitude: 4.051, longitude: 9.768 }, etaSeconds: 180 },
      })
    );
    assert.doesNotThrow(() =>
      RideStartedMessageSchema.parse({ type: 'ride.started', id: randomUUID(), emittedAt: now, payload: { rideId, securityNotice: '' } })
    );
    const completedBreakdown = {
      baseFare: 200,
      approachFare: 0,
      distanceFare: 900,
      surgeAmount: 0,
      stopFare: 0,
      waitFare: 0,
      discountAmount: 0,
      floorAmount: 0,
      roundingAmount: 100,
      minimumFareApplied: false,
    };
    assert.doesNotThrow(() =>
      RideCompletedMessageSchema.parse({
        type: 'ride.completed',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          rideId,
          distanceMeters: 4300,
          durationSeconds: 800,
          measured: true,
          amount: 1200,
          breakdown: completedBreakdown,
        },
      })
    );
    // J24 (amoa/questions/L6-13.md) : course terminée sans accumulation temps réel -- distance
    // et durée à `null`, `measured: false`. Une absence assumée, jamais un chiffre plausible.
    assert.doesNotThrow(() =>
      RideCompletedMessageSchema.parse({
        type: 'ride.completed',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          rideId,
          distanceMeters: null,
          durationSeconds: null,
          measured: false,
          amount: 1200,
          breakdown: completedBreakdown,
        },
      })
    );
    assert.throws(() =>
      RideCompletedMessageSchema.parse({
        type: 'ride.completed',
        id: randomUUID(),
        emittedAt: now,
        payload: { rideId, distanceMeters: 4300, durationSeconds: 800, amount: 1200, breakdown: completedBreakdown },
      })
    );
  });

  test('session.synced', () => {
    assert.doesNotThrow(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          activeRideId: rideId,
          activeRideState: 'in_progress',
          activeProposal: null,
          rideStateKnown: true,
          driverOnline: true,
          serverTime: now,
        },
      })
    );
    // 6 novembre (L3-11, état complet) : le chauffeur engagé reçoit de quoi rouvrir sa course.
    const resumed = SessionSyncedMessageSchema.parse({
      type: 'session.synced',
      id: randomUUID(),
      emittedAt: now,
      payload: {
        activeRideId: rideId,
        activeRideState: 'assigned',
        activeRide: {
          origin: { latitude: 4.05, longitude: 9.7 },
          destination: { latitude: 4.06, longitude: 9.71 },
          amount: 1500,
          distanceMeters: 2400,
          clientPhoneNumber: '+237699450102',
          pickupNote: 'Devant la pharmacie',
          arrivedAt: now,
          noShowGraceSeconds: 300,
        },
        activeProposal: null,
        rideStateKnown: true,
        driverOnline: true,
        serverTime: now,
      },
    });
    assert.equal(resumed.payload.activeRide?.pickupNote, 'Devant la pharmacie');
    // 14 novembre : le client relancé en pleine course reçoit de quoi rouvrir son suivi.
    const clientResumed = SessionSyncedMessageSchema.parse({
      type: 'session.synced',
      id: randomUUID(),
      emittedAt: now,
      payload: {
        activeRideId: rideId,
        activeRideState: 'in_progress',
        clientRide: {
          origin: { latitude: 4.05, longitude: 9.7, label: 'Carrefour Ndokoti' },
          destination: { latitude: 4.06, longitude: 9.71, label: null },
          driver: {
            driverId: randomUUID(),
            firstName: 'Emmanuel',
            photoUrl: null,
            motorcycleClass: 'standard',
            licensePlate: 'LT 4821 AC',
            phoneNumber: null,
          },
        },
        activeProposal: null,
        rideStateKnown: true,
        driverOnline: null,
        serverTime: now,
      },
    });
    assert.equal(clientResumed.payload.clientRide?.driver.licensePlate, 'LT 4821 AC');
    // 7 décembre : le client relancé pendant la recherche reçoit de quoi rouvrir l'attente --
    // points, arrêts, montant annoncé et heure de commande ; jamais de chauffeur, il n'y en a pas.
    const pendingResumed = SessionSyncedMessageSchema.parse({
      type: 'session.synced',
      id: randomUUID(),
      emittedAt: now,
      payload: {
        activeRideId: rideId,
        activeRideState: 'requested',
        clientPendingRide: {
          origin: { latitude: 4.05, longitude: 9.7, label: 'Carrefour Ndokoti' },
          destination: { latitude: 4.06, longitude: 9.71, label: null },
          stops: [{ latitude: 4.055, longitude: 9.705, label: 'Pharmacie du Rond-Point' }],
          amount: 525,
          requestedAt: now,
        },
        activeProposal: null,
        rideStateKnown: true,
        driverOnline: null,
        serverTime: now,
      },
    });
    assert.equal(pendingResumed.payload.clientPendingRide?.amount, 525);
    assert.equal(pendingResumed.payload.clientPendingRide?.stops.length, 1);
    assert.throws(() =>
      SessionSyncedMessageSchema.parse({
        ...pendingResumed,
        payload: { ...pendingResumed.payload, clientPendingRide: { ...pendingResumed.payload.clientPendingRide, driverId: randomUUID() } },
      })
    );
    // La carte du chauffeur suit `ride.assigned` champ par champ : un champ en trop ou manquant est refusé.
    assert.throws(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          activeRideId: rideId,
          activeRideState: 'in_progress',
          clientRide: { origin: { latitude: 4.05, longitude: 9.7, label: null }, destination: { latitude: 4.06, longitude: 9.71, label: null } },
          activeProposal: null,
          rideStateKnown: true,
          driverOnline: null,
          serverTime: now,
        },
      })
    );
    // Incomplet : refusé, jamais complété par des valeurs inventées.
    assert.throws(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          activeRideId: rideId,
          activeRideState: 'assigned',
          activeRide: { origin: { latitude: 4.05, longitude: 9.7 } },
          activeProposal: null,
          rideStateKnown: true,
          driverOnline: true,
          serverTime: now,
        },
      })
    );
    // L7-04 : une proposition active retrouvée par resynchronisation -- même forme que
    // proposal.new, plus emittedAt (l'échéance portée est la véritable, pas trente secondes).
    assert.doesNotThrow(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          activeRideId: null,
          activeRideState: null,
          activeProposal: {
            rideId,
            origin: { latitude: 4.05, longitude: 9.7 },
            destination: { latitude: 4.06, longitude: 9.71 },
            amount: 1500,
            distanceMeters: 2400,
            distanceToOriginMeters: 800,
            expiresAt: now,
            emittedAt: now,
          },
          rideStateKnown: true,
          driverOnline: true,
          serverTime: now,
        },
      })
    );
    // L7-04 (6 septembre) : Odoo injoignable -- la réponse part quand même, elle porte la
    // proposition connue localement et dit que l'état de course est indéterminé.
    assert.doesNotThrow(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: {
          activeRideId: null,
          activeRideState: null,
          activeProposal: null,
          rideStateKnown: false,
          driverOnline: false,
          serverTime: now,
        },
      })
    );
    // Destinataire client : la disponibilité ne le concerne pas, `null` explicite.
    assert.doesNotThrow(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: { activeRideId: null, activeRideState: null, activeProposal: null, rideStateKnown: true, driverOnline: null, serverTime: now },
      })
    );
    // `driverOnline` est requis : un chauffeur que le serveur a mis hors ligne pendant sa
    // déconnexion doit l'apprendre à la reconnexion, jamais le déduire d'un champ absent.
    assert.throws(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: { activeRideId: null, activeRideState: null, activeProposal: null, rideStateKnown: true, serverTime: now },
      })
    );
    // `activeProposal` est requis (jamais implicite) : l'absence se dit avec `null`.
    assert.throws(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: { activeRideId: rideId, activeRideState: 'in_progress', rideStateKnown: true, driverOnline: true, serverTime: now },
      })
    );
    // `rideStateKnown` est requis lui aussi : dire explicitement si l'état est connu.
    assert.throws(() =>
      SessionSyncedMessageSchema.parse({
        type: 'session.synced',
        id: randomUUID(),
        emittedAt: now,
        payload: { activeRideId: rideId, activeRideState: 'in_progress', activeProposal: null, driverOnline: true, serverTime: now },
      })
    );
  });

  test('nearby.subscribe.ack -- accepté (avec la cadence, D50), ou refusé avec un délai avant nouvelle tentative', () => {
    assert.doesNotThrow(() =>
      NearbySubscribeAckMessageSchema.parse({
        type: 'nearby.subscribe.ack',
        id: randomUUID(),
        emittedAt: now,
        payload: { accepted: true, broadcastIntervalMs: 5000 },
      })
    );
    // D50 : un accusé accepté sans cadence est inexploitable pour la surveillance de silence (L3-20).
    assert.throws(() =>
      NearbySubscribeAckMessageSchema.parse({
        type: 'nearby.subscribe.ack',
        id: randomUUID(),
        emittedAt: now,
        payload: { accepted: true },
      })
    );
    assert.doesNotThrow(() =>
      NearbySubscribeAckMessageSchema.parse({
        type: 'nearby.subscribe.ack',
        id: randomUUID(),
        emittedAt: now,
        payload: { accepted: false, retryAfterMs: 5000 },
      })
    );
    // Un refus sans délai serait inexploitable côté client (spécification L6-06).
    assert.throws(() =>
      NearbySubscribeAckMessageSchema.parse({
        type: 'nearby.subscribe.ack',
        id: randomUUID(),
        emittedAt: now,
        payload: { accepted: false },
      })
    );
  });

  test('ride.track.ack -- porte la cadence réelle de driver.position (D50)', () => {
    assert.doesNotThrow(() =>
      RideTrackAckMessageSchema.parse({
        type: 'ride.track.ack',
        id: randomUUID(),
        emittedAt: now,
        payload: { broadcastIntervalMs: 10_000 },
      })
    );
    assert.throws(() =>
      RideTrackAckMessageSchema.parse({
        type: 'ride.track.ack',
        id: randomUUID(),
        emittedAt: now,
        payload: {},
      })
    );
  });
});

describe('critère 3 — nearby.drivers ne dépasse jamais le minimum de données personnelles', () => {
  // Le client ne voit un chauffeur qu'une fois la course affectée (ride.assigned) : avant, les
  // chauffeurs proches ne sont que des points anonymes -- ni identifiant, ni prénom, ni photo,
  // ni note, ni gamme de moto (22 octobre, le serveur choisit le chauffeur).
  for (const [field, value] of [
    ['driverId', driverId],
    ['firstName', 'Paul'],
    ['photoUrl', 'https://storage.babana.cm/p.jpg'],
    ['rating', 4.8],
    ['motorcycleClass', 'standard'],
  ] as const) {
    test(`rejette ${field} -- aucune donnée du chauffeur avant l'affectation`, () => {
      assert.throws(() =>
        NearbyDriversMessageSchema.parse({
          type: 'nearby.drivers',
          id: randomUUID(),
          emittedAt: now,
          payload: { drivers: [{ position: { latitude: 4.05, longitude: 9.76 }, distanceMeters: 300, [field]: value }] },
        })
      );
    });
  }

  test('plafonne à 5 chauffeurs (C2b)', () => {
    const drivers = Array.from({ length: 6 }, () => ({ position: { latitude: 4.05, longitude: 9.76 }, distanceMeters: 100 }));
    assert.throws(() =>
      NearbyDriversMessageSchema.parse({ type: 'nearby.drivers', id: randomUUID(), emittedAt: now, payload: { drivers } })
    );
  });
});

describe('idempotence — l\'identifiant d\'enveloppe est stable pour un message rejoué', () => {
  test('deux parse() du même message conservent le même id', () => {
    const id = randomUUID();
    const raw = { type: 'proposal.accept' as const, id, emittedAt: now, payload: { rideId } };
    const first = ProposalAcceptMessageSchema.parse(raw);
    const second = ProposalAcceptMessageSchema.parse(raw);
    assert.equal(first.id, second.id);
  });
});

describe('précision des positions diffusées (C2b)', () => {
  test('roundToNearbyPrecision arrondit à NEARBY_POSITION_PRECISION_DECIMALS décimales', () => {
    assert.equal(roundToNearbyPrecision(4.051234567), Number(4.051234567.toFixed(NEARBY_POSITION_PRECISION_DECIMALS)));
    assert.equal(NEARBY_POSITION_PRECISION_DECIMALS, 4);
  });

  test('la précision est assez grossière pour ne pas identifier un point au mètre près', () => {
    const rounded = roundToNearbyPrecision(4.05123456);
    const decimals = rounded.toString().split('.')[1]?.length ?? 0;
    assert.ok(decimals <= NEARBY_POSITION_PRECISION_DECIMALS);
  });
});

describe('tracé partagé et « Sur place » (chauffeur -> serveur -> client)', () => {
  const envelope = { id: randomUUID(), emittedAt: now };
  const points = [
    { latitude: 4.05, longitude: 9.76 },
    { latitude: 4.06, longitude: 9.77 },
  ];
  const route = { rideId, phase: 'approach', points, distanceMeters: 1500, durationSeconds: 240 };

  test('route.share est un message chauffeur -> serveur, ride.route le même tracé vers le client', () => {
    const up = { ...envelope, type: 'route.share', payload: route };
    assert.ok(RouteShareMessageSchema.safeParse(up).success);
    assert.ok(ClientToServerMessageSchema.safeParse(up).success);
    const down = { ...envelope, type: 'ride.route', payload: route };
    assert.ok(RideRouteMessageSchema.safeParse(down).success);
    assert.ok(ServerToClientMessageSchema.safeParse(down).success);
  });

  test('un tracé a deux points au moins, une phase connue, et un plafond de points', () => {
    const bad = (payload: unknown) => RouteShareMessageSchema.safeParse({ ...envelope, type: 'route.share', payload }).success;
    assert.equal(bad({ ...route, points: [points[0]] }), false);
    assert.equal(bad({ ...route, phase: 'flying' }), false);
    assert.equal(bad({ ...route, points: Array.from({ length: 1001 }, () => points[0]) }), false);
    assert.equal(bad({ ...route, distanceMeters: null, durationSeconds: null }), true);
  });

  test('driver.arrived porte l’heure d’arrivée d’Odoo et le délai de grâce', () => {
    const payload = { rideId, arrivedAt: now, noShowGraceSeconds: 300 };
    assert.ok(DriverArrivedMessageSchema.safeParse({ ...envelope, type: 'driver.arrived', payload }).success);
    assert.equal(DriverArrivedMessageSchema.safeParse({ ...envelope, type: 'driver.arrived', payload: { rideId } }).success, false);
  });

  test('« Sur place » ne passe plus par le WebSocket : ride.arrived n’existe plus (HTTP /arrived)', () => {
    assert.equal(ClientToServerMessageSchema.safeParse({ ...envelope, type: 'ride.arrived', payload: { rideId } }).success, false);
  });
});

describe('messages rapides (codes prédéfinis, jamais de texte libre)', () => {
  const envelope = { id: randomUUID(), emittedAt: now };
  test('chat.send porte un code connu, chat.message ajoute son émetteur', () => {
    assert.ok(ChatSendMessageSchema.safeParse({ ...envelope, type: 'chat.send', payload: { rideId, code: 'driver_outside' } }).success);
    assert.ok(ClientToServerMessageSchema.safeParse({ ...envelope, type: 'chat.send', payload: { rideId, code: 'client_coming' } }).success);
    assert.ok(
      ChatMessageMessageSchema.safeParse({ ...envelope, type: 'chat.message', payload: { rideId, code: 'client_coming', from: 'client' } }).success
    );
  });

  test('du texte libre ou un code inconnu est refusé', () => {
    assert.equal(ChatSendMessageSchema.safeParse({ ...envelope, type: 'chat.send', payload: { rideId, code: 'Bonjour !' } }).success, false);
    assert.equal(
      ChatSendMessageSchema.safeParse({ ...envelope, type: 'chat.send', payload: { rideId, code: 'driver_outside', text: 'x' } }).success,
      true,
      'un champ en trop est ignoré par zod, jamais relayé (le relais reconstruit le message)'
    );
  });
});

describe('proposal.new porte l’indication du client (pickupNote)', () => {
  const base = {
    id: randomUUID(),
    emittedAt: now,
    type: 'proposal.new',
    payload: {
      rideId,
      origin: { latitude: 4.05, longitude: 9.76 },
      destination: { latitude: 4.06, longitude: 9.77 },
      amount: 650,
      distanceMeters: 3100,
      distanceToOriginMeters: 600,
      expiresAt: now,
    },
  };
  test('absente : vaut null (forme additive, un émetteur antérieur reste valide)', () => {
    const parsed = ProposalNewMessageSchema.parse(base);
    assert.equal(parsed.payload.pickupNote, null);
  });
  test('présente : transmise telle quelle', () => {
    const parsed = ProposalNewMessageSchema.parse({ ...base, payload: { ...base.payload, pickupNote: 'Devant la pharmacie' } });
    assert.equal(parsed.payload.pickupNote, 'Devant la pharmacie');
  });
});

describe('ride.unmatched -- aucun chauffeur après les tentatives automatiques', () => {
  test('porte la course seulement, et fait partie des messages serveur', () => {
    const message = {
      type: 'ride.unmatched',
      id: randomUUID(),
      emittedAt: new Date().toISOString(),
      payload: { rideId: randomUUID() },
    };
    assert.doesNotThrow(() => RideUnmatchedMessageSchema.parse(message));
    assert.doesNotThrow(() => ServerToClientMessageSchema.parse(message));
  });
});
