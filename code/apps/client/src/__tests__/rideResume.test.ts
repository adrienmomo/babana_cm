import type { realtime } from '@babana/contracts';
import {
  flushPendingResume,
  resumeTracking,
  resumeWaiting,
  trackingParamsFrom,
  waitingParamsFrom,
  type ResumeNavigation,
  type TrackingParams,
  type WaitingParams,
} from '../rideResume';

// 14 novembre : l'app Client relancée en pleine course revenait à l'accueil -- le client ne voyait
// plus sa moto. `session.synced` porte sa course ; le suivi se rouvre.

const RIDE_ID = '11111111-1111-4111-8111-111111111111';
const DRIVER = {
  driverId: '22222222-2222-4222-8222-222222222222',
  firstName: 'Emmanuel',
  photoUrl: null,
  motorcycleClass: 'standard' as const,
  licensePlate: 'LT 4821 AC',
  phoneNumber: '+237690110201',
};

function synced(over: Partial<realtime.SessionSyncedMessage['payload']> = {}): realtime.SessionSyncedMessage {
  return {
    type: 'session.synced',
    id: 'm',
    emittedAt: '2026-11-14T15:00:00Z',
    payload: {
      activeRideId: RIDE_ID,
      activeRideState: 'in_progress',
      clientRide: {
        origin: { latitude: 4.05, longitude: 9.7, label: 'Carrefour Ndokoti' },
        destination: { latitude: 4.06, longitude: 9.71, label: null },
        driver: DRIVER,
      },
      activeProposal: null,
      rideStateKnown: true,
      driverOnline: null,
      serverTime: '2026-11-14T15:00:00Z',
      ...over,
    },
  };
}

function fakeNavigation(ready: boolean, current?: { name: string; params?: unknown }) {
  const opened: TrackingParams[] = [];
  const openedWaiting: WaitingParams[] = [];
  const navigation: ResumeNavigation & { ready: boolean } = {
    ready,
    isReady: () => navigation.ready,
    currentRoute: () => current,
    openTracking: (params) => opened.push(params),
    openWaiting: (params) => openedWaiting.push(params),
  };
  return { navigation, opened, openedWaiting };
}

test('course en cours : le suivi se rouvre avec ses deux points et la carte du chauffeur', () => {
  const params = trackingParamsFrom(synced());
  expect(params).toEqual({
    rideId: RIDE_ID,
    origin: { position: { latitude: 4.05, longitude: 9.7 }, label: 'Carrefour Ndokoti' },
    destination: { position: { latitude: 4.06, longitude: 9.71 }, label: 'Point choisi sur la carte' },
    driver: DRIVER,
  });
});

test('affectée (le chauffeur arrive) : le suivi se rouvre aussi', () => {
  expect(trackingParamsFrom(synced({ activeRideState: 'assigned' }))).not.toBeNull();
});

test('rien à rouvrir : pas de course, course non affectée, ou terminée', () => {
  expect(trackingParamsFrom(synced({ activeRideId: null, activeRideState: null, clientRide: undefined }))).toBeNull();
  expect(trackingParamsFrom(synced({ activeRideState: 'requested', clientRide: undefined }))).toBeNull();
  expect(trackingParamsFrom(synced({ activeRideState: 'completed' }))).toBeNull();
});

test('accueil à l’écran : le suivi s’ouvre', () => {
  const { navigation, opened } = fakeNavigation(true, { name: 'Home' });
  resumeTracking(trackingParamsFrom(synced())!, navigation);
  expect(opened).toHaveLength(1);
});

test('suivi de cette course déjà à l’écran (simple reconnexion) : rien ne bouge', () => {
  const { navigation, opened } = fakeNavigation(true, { name: 'Tracking', params: { rideId: RIDE_ID } });
  resumeTracking(trackingParamsFrom(synced())!, navigation);
  expect(opened).toHaveLength(0);
});

test('navigation pas encore prête : le suivi s’ouvre dès qu’elle l’est', () => {
  const { navigation, opened } = fakeNavigation(false);
  resumeTracking(trackingParamsFrom(synced())!, navigation);
  expect(opened).toHaveLength(0);
  navigation.ready = true;
  flushPendingResume(navigation);
  expect(opened).toHaveLength(1);
  flushPendingResume(navigation);
  expect(opened).toHaveLength(1);
});

// 7 décembre (version 3 publiée) : l'app fermée pendant la recherche rouvrait l'accueil -- la course
// y restait invisible, impossible à annuler, et chaque nouvelle commande était refusée. L'attente
// se rouvre, avec ce que le serveur dit de la course.

const PENDING = {
  origin: { latitude: 4.05, longitude: 9.7, label: 'Carrefour Ndokoti' },
  destination: { latitude: 4.06, longitude: 9.71, label: null },
  stops: [{ latitude: 4.055, longitude: 9.705, label: null }],
  amount: 525,
  requestedAt: '2026-12-07T11:12:52Z',
};

function searching(state: 'requested' | 'proposed' | 'rejected') {
  return synced({ activeRideState: state, clientRide: undefined, clientPendingRide: PENDING });
}

test('course qui cherche encore : l’attente se rouvre avec ses points, ses arrêts, son prix et son heure', () => {
  expect(waitingParamsFrom(searching('requested'))).toEqual({
    rideId: RIDE_ID,
    origin: { position: { latitude: 4.05, longitude: 9.7 }, label: 'Carrefour Ndokoti' },
    destination: { position: { latitude: 4.06, longitude: 9.71 }, label: 'Point choisi sur la carte' },
    stops: [{ position: { latitude: 4.055, longitude: 9.705 }, label: 'Point choisi sur la carte' }],
    amount: 525,
    requestedAt: Date.parse('2026-12-07T11:12:52Z'),
    resumedState: 'requested',
  });
  expect(waitingParamsFrom(searching('proposed'))?.resumedState).toBe('proposed');
  expect(waitingParamsFrom(searching('rejected'))?.resumedState).toBe('rejected');
});

test('pas d’attente à rouvrir : affectée, en cours, sans détails, ou sans course', () => {
  expect(waitingParamsFrom(synced())).toBeNull();
  expect(waitingParamsFrom(synced({ activeRideState: 'assigned', clientPendingRide: PENDING }))).toBeNull();
  expect(waitingParamsFrom(synced({ activeRideState: 'requested', clientRide: undefined }))).toBeNull();
  expect(waitingParamsFrom(synced({ activeRideId: null, activeRideState: null, clientRide: undefined }))).toBeNull();
});

test('accueil ou estimation à l’écran : l’attente s’ouvre', () => {
  for (const name of ['Home', 'Quote']) {
    const { navigation, openedWaiting, opened } = fakeNavigation(true, { name });
    resumeWaiting(waitingParamsFrom(searching('requested'))!, navigation);
    expect(openedWaiting).toHaveLength(1);
    expect(opened).toHaveLength(0);
  }
});

test('attente de cette course déjà à l’écran (simple reconnexion) : rien ne bouge', () => {
  const { navigation, openedWaiting } = fakeNavigation(true, { name: 'Waiting', params: { rideId: RIDE_ID } });
  resumeWaiting(waitingParamsFrom(searching('proposed'))!, navigation);
  expect(openedWaiting).toHaveLength(0);
});

test('attente à l’écran, course affectée entre-temps (message manqué) : le suivi s’ouvre', () => {
  const { navigation, opened } = fakeNavigation(true, { name: 'Waiting', params: { rideId: RIDE_ID } });
  resumeTracking(trackingParamsFrom(synced({ activeRideState: 'assigned' }))!, navigation);
  expect(opened).toHaveLength(1);
});

test('navigation pas encore prête : l’attente s’ouvre dès qu’elle l’est', () => {
  const { navigation, openedWaiting } = fakeNavigation(false);
  resumeWaiting(waitingParamsFrom(searching('requested'))!, navigation);
  expect(openedWaiting).toHaveLength(0);
  navigation.ready = true;
  flushPendingResume(navigation);
  expect(openedWaiting).toHaveLength(1);
});
