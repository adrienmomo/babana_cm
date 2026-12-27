import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { asDriverId, asRideId } from '@babana/navigation';

let mockUnreadChat = 0;
jest.mock('../../components/RideChat', () => ({
  useRideChatUnread: () => mockUnreadChat,
  RideChat: (props: { rideId: string; onClose: () => void }) =>
    require('react').createElement(require('react-native').View, { testID: 'ride-chat', ...props }),
}));

// Capture les props de la carte : c'est ce qu'elle reçoit (tracé, repères) que ces tests vérifient.
const mockMapProps = jest.fn();
jest.mock('@babana/maps', () => {
  const { View } = jest.requireActual('react-native');
  return {
    // Même table que les autres tests d'écran : l'écran colore les étapes du trajet comme les épingles.
    MAP_MARKER_COLORS: { pickup: '#3E7BFA', dropoff: '#E5484D', stop: '#F59E0B', driver: '#078A8B', client: '#3E7BFA', reticle: '#6B7280' },
    MapView: (props: unknown) => {
      mockMapProps(props);
      return <View testID="mock-map" />;
    },
  };
});

const mockRequest = jest.fn();
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
}));

jest.mock('../../location', () => ({
  getCurrentPosition: jest.fn().mockResolvedValue({ status: 'success', position: { latitude: 4.05, longitude: 9.7 } }),
}));

jest.mock('../../incidentQueue', () => {
  const { PendingIncidentQueue, createInMemoryPendingIncidentQueue } = jest.requireActual('@babana/api-client');
  return { pendingIncidentQueue: new PendingIncidentQueue(createInMemoryPendingIncidentQueue()) };
});

let realtimeListener: ((message: unknown) => void) | null = null;
let connectionStateListener: ((state: string) => void) | null = null;
const mockSend = jest.fn();
const mockEnsureConnected = jest.fn();
let mockConnectionState: 'offline' | 'connecting' | 'connected' = 'connected';
jest.mock('../../realtime', () => ({
  ensureRealtimeConnected: () => mockEnsureConnected(),
  onRealtimeMessage: (listener: (message: unknown) => void) => {
    realtimeListener = listener;
    return () => {
      realtimeListener = null;
    };
  },
  onRealtimeConnectionStateChange: (listener: (state: string) => void) => {
    connectionStateListener = listener;
    return () => {
      connectionStateListener = null;
    };
  },
  realtimeClient: {
    send: (...args: unknown[]) => mockSend(...args),
    getState: () => mockConnectionState,
  },
}));

import { AppState, type AppStateStatus } from 'react-native';
import { TrackingScreen } from '../TrackingScreen';
import type { AssignedDriverInfo } from '../../navigation/types';

let appStateListener: ((state: AppStateStatus) => void) | null = null;
jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener: (state: AppStateStatus) => void) => {
  appStateListener = listener;
  return { remove: () => (appStateListener = null) } as ReturnType<typeof AppState.addEventListener>;
});

const RIDE_ID = asRideId('ride-1');
const DRIVER_ID = asDriverId('driver-1');
const ORIGIN = { position: { latitude: 4.05, longitude: 9.7 }, label: 'vers Akwa' };
const DESTINATION = { position: { latitude: 4.06, longitude: 9.71 }, label: 'vers Bonapriso' };
const DRIVER = {
  driverId: DRIVER_ID,
  firstName: 'Paul',
  photoUrl: null,
  motorcycleClass: 'standard' as const,
  licensePlate: 'LT-1234-AB',
  phoneNumber: '+237691234567',
};

function fakeNavigation() {
  return { navigate: jest.fn(), replace: jest.fn(), reset: jest.fn(), isFocused: () => true, addListener: jest.fn(() => jest.fn()) };
}

const renderedRoots: ReactTestRenderer[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of renderedRoots.splice(0)) root.unmount();
  });
  jest.useRealTimers();
});

async function renderTracking(
  overrides: { origin?: typeof ORIGIN; destination?: typeof DESTINATION; driver?: AssignedDriverInfo } = {},
  navigation = fakeNavigation()
): Promise<{ root: ReactTestRenderer; navigation: ReturnType<typeof fakeNavigation> }> {
  const route = {
    key: 'Tracking',
    name: 'Tracking' as const,
    params: {
      rideId: RIDE_ID,
      origin: overrides.origin ?? ORIGIN,
      destination: overrides.destination ?? DESTINATION,
      driver: overrides.driver ?? DRIVER,
    },
  };
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<TrackingScreen navigation={navigation} route={route} />);
  });
  renderedRoots.push(root);
  return { root, navigation };
}

function texts(root: ReactTestRenderer): string {
  return root.root
    .findAllByType(Text)
    .map((n) => JSON.stringify(n.props.children))
    .join(' ');
}

function emitTrackAck(broadcastIntervalMs = 10_000) {
  realtimeListener?.({
    type: 'ride.track.ack',
    id: 'ack-1',
    emittedAt: new Date().toISOString(),
    payload: { broadcastIntervalMs },
  });
}

function emitPosition(overrides: Partial<{ rideId: string; latitude: number; longitude: number; etaSeconds: number }> = {}) {
  realtimeListener?.({
    type: 'driver.position',
    id: 'm1',
    emittedAt: new Date().toISOString(),
    payload: {
      rideId: overrides.rideId ?? RIDE_ID,
      position: { latitude: overrides.latitude ?? 4.051, longitude: overrides.longitude ?? 9.701 },
      etaSeconds: overrides.etaSeconds ?? 300,
    },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  // Toute requête REST répond une promesse, comme le vrai client (L6-21 : les arrêts sont relus au
  // montage) ; un test qui attend une réponse précise la pose lui-même.
  mockRequest.mockResolvedValue(undefined);
  realtimeListener = null;
  connectionStateListener = null;
  mockConnectionState = 'connected';
});

const lastMapProps = () => mockMapProps.mock.calls[mockMapProps.mock.calls.length - 1]?.[0] as
  | { route?: { points: unknown[] }; center?: unknown; markers: Array<{ id: string; kind: string }> }
  | undefined;

function emitRoute(phase: 'approach' | 'transit', points: Array<{ latitude: number; longitude: number }>, rideId: string = RIDE_ID) {
  realtimeListener?.({
    type: 'ride.route',
    id: `route-${phase}`,
    emittedAt: new Date().toISOString(),
    payload: { rideId, phase, points, distanceMeters: 1800, durationSeconds: 420 },
  });
}

const APPROACH_POINTS = [
  { latitude: 4.049, longitude: 9.699 },
  { latitude: 4.0495, longitude: 9.6995 },
  { latitude: 4.05, longitude: 9.7 },
];
const TRANSIT_POINTS = [
  { latitude: 4.05, longitude: 9.7 },
  { latitude: 4.055, longitude: 9.705 },
  { latitude: 4.06, longitude: 9.71 },
];

describe('TrackingScreen (L6-09)', () => {
  it("s'abonne à ride.track au montage", async () => {
    await renderTracking();

    expect(mockEnsureConnected).toHaveBeenCalled();
    expect(mockSend).toHaveBeenCalledWith('ride.track', { rideId: RIDE_ID });
  });

  it('critère 1 : immatriculation et gamme sont visibles pendant l’approche', async () => {
    const { root } = await renderTracking();

    expect(texts(root)).toContain('LT-1234-AB');
    expect(texts(root)).toContain('Standard');
    expect(texts(root)).toContain('Paul');
  });

  it("l'ETA de driver.position est affiché pendant l'approche", async () => {
    const { root } = await renderTracking();

    await act(async () => {
      emitPosition({ etaSeconds: 300 });
    });

    expect(root.root.findByProps({ testID: 'tracking-eta' })).toBeTruthy();
    expect(texts(root)).toContain('≈ 5 min');
  });

  it("l'ETA disparaît une fois la course démarrée -- il ne cible que le point de prise en charge, jamais la destination", async () => {
    const { root } = await renderTracking();

    await act(async () => {
      emitPosition({ etaSeconds: 300 });
    });
    expect(root.root.findByProps({ testID: 'tracking-eta' })).toBeTruthy();

    await act(async () => {
      realtimeListener?.({ type: 'ride.started', id: 'm2', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
    });

    expect(root.root.findAllByProps({ testID: 'tracking-eta' })).toHaveLength(0);
    expect(texts(root)).toContain('Course en cours');
  });

  it('TRUSTED-CONTACTS (20 décembre) : avec des contacts de confiance, le partage les propose au lieu du sélecteur natif', async () => {
    const { Share } = jest.requireActual('react-native');
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'trustedContacts') return { contacts: [{ id: 1, name: 'Maman', phone: '+237699112233' }] };
      if (name === 'createRideShare') return { url: 'https://babana.dev/suivi/abc' };
      return undefined;
    });
    const { root } = await renderTracking();
    expect(root.root.findAll((n) => n.props.testID === 'trusted-share')).toHaveLength(0);
    await act(async () => root.root.findByProps({ testID: 'share-trip-button' }).props.onPress());
    expect(share).not.toHaveBeenCalled();
    expect(root.root.findAll((n) => n.props.testID === 'trusted-share-1-whatsapp').length).toBeGreaterThan(0);
    share.mockRestore();
  });

  describe('RIDE-CHECK (20 décembre) : « Tout va bien ? »', () => {
    const check = (reason: 'long_stop' | 'detour', rideId: string = RIDE_ID) =>
      act(async () => {
        realtimeListener?.({
          type: 'ride.check',
          id: 'm-c',
          emittedAt: new Date().toISOString(),
          payload: { rideId, reason, question: 'Tout va bien pendant votre course ?', answerWithinSeconds: 120 },
        });
      });
    const has = (root: ReactTestRenderer, id: string) => root.root.findAll((n) => n.props.testID === id).length > 0;

    // 27 décembre : feuille baissée, le contrôle la rouvre -- il n'arrive jamais sous le bord. La
    // feuille (`@gorhom/bottom-sheet`) est simulée : sa position est jouée par son rappel.
    it('la feuille baissée se rouvre à l’arrivée du contrôle', async () => {
      const BottomSheet = jest.requireMock('@gorhom/bottom-sheet').default;
      const snap = jest.spyOn(BottomSheet.prototype, 'snapToIndex');
      try {
        const { root } = await renderTracking();
        await act(async () => root.root.findByType(BottomSheet).props.onChange(0, 600));
        expect(root.root.findAll((n) => n.props.testID === 'tracking-phase').length).toBeGreaterThan(0);
        snap.mockClear();
        await check('long_stop');
        expect(snap).toHaveBeenLastCalledWith(1);
        expect(has(root, 'ride-check')).toBe(true);
      } finally {
        snap.mockRestore();
      }
    });

    it('la question du serveur et son motif ; « Tout va bien » répond au service et ferme', async () => {
      const { root } = await renderTracking();
      await check('long_stop', 'other-ride');
      expect(has(root, 'ride-check')).toBe(false);
      await check('long_stop');
      expect(texts(root)).toContain('Tout va bien pendant votre course ?');
      expect(texts(root)).toContain('La moto est arrêtée depuis un moment.');
      await act(async () => root.root.findByProps({ testID: 'ride-check-safe' }).props.onPress());
      expect(mockSend).toHaveBeenCalledWith('ride.check.answer', { rideId: RIDE_ID, safe: true });
      expect(has(root, 'ride-check')).toBe(false);
    });

    it('« J’ai besoin d’aide » répond au service et alerte l’agence comme le bouton Urgence', async () => {
      const { root } = await renderTracking();
      await check('detour');
      expect(texts(root)).toContain('Le trajet s’éloigne de votre destination.');
      mockRequest.mockClear();
      await act(async () => root.root.findByProps({ testID: 'ride-check-help' }).props.onPress());
      expect(mockSend).toHaveBeenCalledWith('ride.check.answer', { rideId: RIDE_ID, safe: false });
      expect(mockRequest).toHaveBeenCalledWith(
        'triggerIncident',
        expect.objectContaining({ pathParams: { id: RIDE_ID }, body: expect.objectContaining({ latitude: 4.05, longitude: 9.7 }) })
      );
      expect(texts(root)).toContain('L’agence est alertée');
    });
  });

  describe('HELMET (20 décembre) : le casque passager, demandé au départ', () => {
    const start = () =>
      act(async () => {
        realtimeListener?.({ type: 'ride.started', id: 'm-h', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
      });
    const has = (root: ReactTestRenderer, id: string) => root.root.findAll((n) => n.props.testID === id).length > 0;

    it('pas de question pendant l’approche ; « Oui » la ferme sans rien envoyer', async () => {
      const { root } = await renderTracking();
      expect(has(root, 'helmet-check')).toBe(false);
      await start();
      expect(texts(root)).toContain('Le chauffeur vous a-t-il remis un casque ?');
      mockRequest.mockClear();
      await act(async () => root.root.findByProps({ testID: 'helmet-yes' }).props.onPress());
      expect(has(root, 'helmet-check')).toBe(false);
      expect(mockRequest).not.toHaveBeenCalledWith('reportRideProblem', expect.anything());
    });

    it('« Non » prévient l’agence et rappelle de réclamer le casque', async () => {
      const { root } = await renderTracking();
      await start();
      await act(async () => root.root.findByProps({ testID: 'helmet-no' }).props.onPress());
      expect(mockRequest).toHaveBeenCalledWith('reportRideProblem', { pathParams: { id: RIDE_ID }, body: { kind: 'no_helmet' } });
      expect(texts(root)).toContain('L’agence est prévenue');
      await act(async () => root.root.findByProps({ testID: 'helmet-close' }).props.onPress());
      expect(has(root, 'helmet-reported')).toBe(false);
    });

    it('un envoi échoué se dit, et se relance', async () => {
      const { root } = await renderTracking();
      await start();
      mockRequest.mockImplementation(async (name: string) => {
        if (name === 'reportRideProblem') throw new TypeError('Network request failed');
        return undefined;
      });
      await act(async () => root.root.findByProps({ testID: 'helmet-no' }).props.onPress());
      expect(has(root, 'helmet-failed')).toBe(true);
      mockRequest.mockResolvedValue(undefined);
      await act(async () => root.root.findByProps({ testID: 'helmet-no' }).props.onPress());
      expect(has(root, 'helmet-reported')).toBe(true);
    });
  });

  it('L6-21 : les arrêts restants de la course sont dessinés, relus du serveur', async () => {
    mockRequest.mockImplementation(async (name: string) =>
      name === 'rideStops'
        ? {
            stops: [
              { id: 's1', sequence: 1, position: { latitude: 4.055, longitude: 9.765 }, label: 'Marché', kind: 'planned', addedDuringRide: false, reached: true, left: true },
              { id: 's2', sequence: 2, position: { latitude: 4.058, longitude: 9.772 }, label: 'Pharmacie', kind: 'planned', addedDuringRide: true, reached: false, left: false },
            ],
          }
        : undefined
    );
    const { root } = await renderTracking();
    // La carte n'apparaît qu'avec une position du chauffeur.
    await act(async () => {
      emitPosition({ etaSeconds: 300 });
    });

    expect(mockRequest).toHaveBeenCalledWith('rideStops', { pathParams: { id: RIDE_ID } });
    expect(root).toBeTruthy();
    const markers = (lastMapProps() as unknown as { markers: Array<{ id: string; kind: string }> }).markers;
    expect(markers.filter((m) => m.kind === 'stop').map((m) => m.id)).toEqual(['stop-s2']);
  });

  it('L6-21 : pendant la course, « Ajouter un arrêt » ouvre l’écran d’ajout ; pas avant', async () => {
    const { root, navigation } = await renderTracking();
    expect(root.root.findAllByProps({ testID: 'tracking-add-stop' })).toHaveLength(0);

    await act(async () => {
      realtimeListener?.({ type: 'ride.started', id: 'm-s', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
    });
    await act(async () => {
      root.root.findByProps({ testID: 'tracking-add-stop' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('AddStop', expect.objectContaining({ rideId: RIDE_ID }));
  });

  it("L4-16 : au démarrage, l'avis d'enregistrement du trajet envoyé par le serveur est affiché tel quel", async () => {
    const { root } = await renderTracking();
    expect(root.root.findAllByProps({ testID: 'tracking-security-notice' })).toHaveLength(0);

    await act(async () => {
      realtimeListener?.({
        type: 'ride.started',
        id: 'm-notice',
        emittedAt: new Date().toISOString(),
        payload: { rideId: RIDE_ID, securityNotice: 'Votre trajet est enregistré pour votre sécurité.' },
      });
    });

    expect(root.root.findByProps({ testID: 'tracking-security-notice' })).toBeTruthy();
    expect(texts(root)).toContain('Votre trajet est enregistré pour votre sécurité.');
  });

  it('L4-16 : un avis vide (serveur antérieur) ne laisse aucune ligne vide', async () => {
    const { root } = await renderTracking();
    await act(async () => {
      realtimeListener?.({ type: 'ride.started', id: 'm-empty', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
    });
    expect(root.root.findAllByProps({ testID: 'tracking-security-notice' })).toHaveLength(0);
  });

  // 24 octobre : une fois la course commencée, l'épingle de prise en charge recouvrait le
  // chauffeur (il est exactement là). Elle n'a plus de sens : elle disparaît.
  it('une fois la course commencée, l’épingle de prise en charge n’est plus dessinée -- elle masquait le chauffeur', async () => {
    await renderTracking();
    await act(async () => {
      emitPosition({ etaSeconds: 0 });
    });
    expect(lastMapProps()!.markers.map((m) => m.id)).toContain('pickup');

    await act(async () => {
      realtimeListener?.({ type: 'ride.started', id: 'm2', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
    });

    const ids = lastMapProps()!.markers.map((m) => m.id);
    expect(ids).not.toContain('pickup');
    expect(ids).toEqual(expect.arrayContaining(['dropoff', 'driver']));
  });

  it('ride.completed remplace la pile vers le résumé, avec exactement ce que le serveur a écrit', async () => {
    const { navigation } = await renderTracking();

    const breakdown = {
      baseFare: 200,
      approachFare: 0,
      distanceFare: 1000,
      surgeAmount: 0,
      stopFare: 0,
      waitFare: 0,
      discountAmount: 0,
      floorAmount: 0,
      roundingAmount: 0,
      minimumFareApplied: false,
    };
    await act(async () => {
      realtimeListener?.({
        type: 'ride.completed',
        id: 'm3',
        emittedAt: new Date().toISOString(),
        payload: { rideId: RIDE_ID, distanceMeters: 4200, durationSeconds: 780, measured: true, amount: 1200, breakdown },
      });
    });

    expect(navigation.replace).toHaveBeenCalledWith('RideSummary', {
      rideId: RIDE_ID,
      distanceMeters: 4200,
      durationSeconds: 780,
      amount: 1200,
      breakdown,
    });
  });

  it('ride.completed non mesurée (J24) : distance et durée à null sont transmises telles quelles au résumé', async () => {
    const { navigation } = await renderTracking();
    const breakdown = {
      baseFare: 200,
      approachFare: 0,
      distanceFare: 1000,
      surgeAmount: 0,
      stopFare: 0,
      waitFare: 0,
      discountAmount: 0,
      floorAmount: 0,
      roundingAmount: 0,
      minimumFareApplied: false,
    };
    await act(async () => {
      realtimeListener?.({
        type: 'ride.completed',
        id: 'm3-null',
        emittedAt: new Date().toISOString(),
        payload: { rideId: RIDE_ID, distanceMeters: null, durationSeconds: null, measured: false, amount: 1200, breakdown },
      });
    });

    expect(navigation.replace).toHaveBeenCalledWith('RideSummary', {
      rideId: RIDE_ID,
      distanceMeters: null,
      durationSeconds: null,
      amount: 1200,
      breakdown,
    });
  });

  it('un message pour une autre course est ignoré', async () => {
    const { root, navigation } = await renderTracking();

    await act(async () => {
      emitPosition({ rideId: 'another-ride' });
    });

    expect(root.root.findByProps({ testID: 'tracking-map' })).toBeTruthy();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it('critère 3 : la perte de connexion est signalée explicitement, jamais une position figée qu’on croirait à jour', async () => {
    const { root } = await renderTracking();

    await act(async () => {
      emitPosition();
    });
    expect(root.root.findAllByProps({ testID: 'tracking-connection-banner' })).toHaveLength(0);

    await act(async () => {
      connectionStateListener?.('offline');
    });

    expect(root.root.findByProps({ testID: 'tracking-connection-banner' })).toBeTruthy();
    expect(texts(root)).toContain('Connexion perdue');
  });

  // L3-20 (30 août) -- le risque explicitement nommé par l'écart : `connectionState` reste
  // `connected` pendant qu'un flux applicatif (ici driver.position) s'est tu, sans fermeture ni
  // erreur. Distinct du test "critère 3" ci-dessus, qui couvre la connexion réellement tombée.
  it('L3-20 -- un silence prolongé de driver.position sur une connexion par ailleurs vivante est signalé distinctement, et déclenche un réabonnement', async () => {
    jest.useFakeTimers();
    const { root } = await renderTracking();
    await act(async () => {
      // D50 : la surveillance ne démarre qu'à l'accusé, qui porte la cadence (10 s ici).
      emitTrackAck(10_000);
      emitPosition();
    });
    expect(root.root.findAllByProps({ testID: 'tracking-connection-banner' })).toHaveLength(0);
    mockSend.mockClear();

    // Silence au-delà du seuil (3 x la cadence annoncée = 30 s) -- connectionStateListener ne
    // bouge jamais dans ce test : la connexion reste `connected` tout du long, exactement le
    // scénario du 30 août.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });

    // Jamais le bandeau "Connexion perdue" -- la connexion, elle, va bien.
    expect(root.root.findAllByProps({ testID: 'tracking-connection-banner' })).toHaveLength(0);
    expect(root.root.findByProps({ testID: 'tracking-stale-banner' })).toBeTruthy();
    expect(texts(root)).toMatch(/non mise à jour depuis/);
    // Réabonnement automatique, sur la connexion existante -- pas une reconnexion.
    expect(mockSend).toHaveBeenCalledWith('ride.track', { rideId: RIDE_ID });
  });

  it('L3-20 -- la reprise de driver.position efface le bandeau de silence', async () => {
    jest.useFakeTimers();
    const { root } = await renderTracking();
    await act(async () => {
      emitTrackAck(10_000);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(root.root.findByProps({ testID: 'tracking-stale-banner' })).toBeTruthy();

    await act(async () => {
      emitPosition();
    });

    expect(root.root.findAllByProps({ testID: 'tracking-stale-banner' })).toHaveLength(0);
  });

  it('silence, réabonnement, nouvel accusé, puis reprise : le bandeau disparaît (resté affiché sur émulateur, 31 octobre)', async () => {
    // Le réabonnement fait renvoyer ride.track.ack, qui remplaçait la surveillance sans jamais
    // lever le silence affiché : la reprise suivante ne l'effaçait plus.
    jest.useFakeTimers();
    const { root } = await renderTracking();
    await act(async () => {
      emitTrackAck(10_000);
      emitPosition();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(root.root.findByProps({ testID: 'tracking-stale-banner' })).toBeTruthy();

    await act(async () => {
      emitTrackAck(10_000); // réponse au réabonnement
      emitPosition();
    });

    expect(root.root.findAllByProps({ testID: 'tracking-stale-banner' })).toHaveLength(0);
  });

  it('l’âge affiché ne dépend pas de l’horloge du téléphone (téléphone en avance comme en retard)', async () => {
    jest.useFakeTimers();
    const { root } = await renderTracking();
    const SIXTEEN_HOURS = 16 * 3600 * 1000;
    // Téléphone en avance : le serveur date ses messages 16 h « dans le passé ».
    await act(async () => {
      emitTrackAck(10_000);
      realtimeListener?.({
        type: 'driver.position',
        id: 'skew-1',
        emittedAt: new Date(Date.now() - SIXTEEN_HOURS).toISOString(),
        payload: { rideId: RIDE_ID, position: { latitude: 4.051, longitude: 9.701 }, etaSeconds: 300 },
      });
    });
    // I18N-EN : le texte est désormais une seule chaîne traduite -- l'âge attendu reste 0 s.
    expect(root.root.findByProps({ testID: 'tracking-freshness' }).props.children).toBe('Position mise à jour il y a 0 s');

    // Téléphone en retard : messages datés 16 h « dans le futur » -- le silence se compte quand même.
    await act(async () => {
      realtimeListener?.({
        type: 'driver.position',
        id: 'skew-2',
        emittedAt: new Date(Date.now() + SIXTEEN_HOURS).toISOString(),
        payload: { rideId: RIDE_ID, position: { latitude: 4.051, longitude: 9.701 }, etaSeconds: 300 },
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(31_000);
    });
    expect(texts(root)).toContain('Position non mise à jour depuis 31 s');
  });

  it('D50 -- le seuil de silence suit la cadence annoncée par ride.track.ack, pas une constante locale', async () => {
    jest.useFakeTimers();
    const { root } = await renderTracking();
    await act(async () => {
      // Le serveur annonce 4 s -> silence anormal au-delà de 12 s (et non 30 s).
      emitTrackAck(4000);
      emitPosition();
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(root.root.findAllByProps({ testID: 'tracking-stale-banner' })).toHaveLength(0);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(4_000);
    });
    expect(root.root.findByProps({ testID: 'tracking-stale-banner' })).toBeTruthy();
  });

  it('une reconnexion réémet ride.track', async () => {
    await renderTracking();
    mockSend.mockClear();

    await act(async () => {
      connectionStateListener?.('connected');
    });

    expect(mockSend).toHaveBeenCalledWith('ride.track', { rideId: RIDE_ID });
  });

  // L8-03/L8-04 (24 août) : partage de trajet et bouton d'urgence, tous deux atteignables en un
  // geste depuis cet écran -- ni l'un ni l'autre n'est plus absent (précédent commentaire).
  it('le partage de trajet et le bouton d’urgence sont tous deux atteignables depuis l’écran de suivi', async () => {
    const { root } = await renderTracking();

    expect(root.root.findAllByProps({ testID: 'share-trip-button' }).length).toBeGreaterThan(0);
    expect(root.root.findAllByProps({ testID: 'emergency-button' }).length).toBeGreaterThan(0);
  });

  it('le bouton d’urgence reste atteignable pendant l’approche comme pendant la course', async () => {
    const { root } = await renderTracking();
    expect(root.root.findAllByProps({ testID: 'emergency-button' }).length).toBeGreaterThan(0);

    await act(async () => {
      realtimeListener?.({ type: 'ride.started', id: 'm2', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
    });

    expect(root.root.findAllByProps({ testID: 'emergency-button' }).length).toBeGreaterThan(0);
  });
});

describe('itinéraire du chauffeur et « Sur place » (déroulé sur la carte du chauffeur, miroir chez le client)', () => {
  it("le tracé calculé par le chauffeur s'affiche à l'identique sur la carte, avant même la première position", async () => {
    const { root } = await renderTracking();
    expect(lastMapProps()?.route).toBeUndefined();

    await act(async () => {
      emitRoute('approach', APPROACH_POINTS);
    });

    expect(root.root.findAllByProps({ testID: 'mock-map' }).length).toBeGreaterThan(0);
    expect(lastMapProps()?.route).toEqual({ points: APPROACH_POINTS });
  });

  it('un tracé pour une autre course est ignoré', async () => {
    await renderTracking();
    await act(async () => {
      emitRoute('approach', APPROACH_POINTS, 'autre-course');
    });
    expect(lastMapProps()?.route).toBeUndefined();
  });

  it('le démarrage de la course remplace le tracé de l’approche par celui du trajet', async () => {
    await renderTracking();
    await act(async () => {
      emitRoute('approach', APPROACH_POINTS);
      emitPosition();
    });
    expect(lastMapProps()?.route).toEqual({ points: APPROACH_POINTS });

    await act(async () => {
      realtimeListener?.({ type: 'ride.started', id: 'm2', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
    });
    // Le chemin vers le client n'a plus rien à faire sur la carte du trajet.
    expect(lastMapProps()?.route).toBeUndefined();

    await act(async () => {
      emitRoute('transit', TRANSIT_POINTS);
    });
    expect(lastMapProps()?.route).toEqual({ points: TRANSIT_POINTS });
  });

  it('un tracé du trajet arrivé avant ride.started n’est pas effacé par lui (les deux messages ne sont pas ordonnés)', async () => {
    await renderTracking();
    await act(async () => {
      emitPosition();
      emitRoute('transit', TRANSIT_POINTS);
      realtimeListener?.({ type: 'ride.started', id: 'm2', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
    });
    expect(lastMapProps()?.route).toEqual({ points: TRANSIT_POINTS });
  });

  it('un tracé rejoué à la reconnexion remplace le précédent sans doublon', async () => {
    await renderTracking();
    await act(async () => {
      emitRoute('approach', APPROACH_POINTS);
      emitRoute('approach', APPROACH_POINTS.slice(1));
    });
    expect(lastMapProps()?.route).toEqual({ points: APPROACH_POINTS.slice(1) });
  });

  it('15 novembre -- « Sur place » : la carte passe au trajet (tracé du trajet, départ et arrivée), et ne suit plus la moto', async () => {
    await renderTracking();
    const arrived = () =>
      realtimeListener?.({ type: 'driver.arrived', id: 'm3', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, arrivedAt: new Date().toISOString(), noShowGraceSeconds: 300 } });
    await act(async () => {
      emitRoute('approach', APPROACH_POINTS);
      emitPosition({ latitude: 4.0503, longitude: 9.7 });
    });
    expect(lastMapProps()?.route).toEqual({ points: APPROACH_POINTS });

    // Le chemin d'approche disparaît dès l'arrivée, même avant que le tracé du trajet n'arrive.
    await act(async () => {
      arrived();
    });
    expect(lastMapProps()?.route).toBeUndefined();

    await act(async () => {
      emitRoute('transit', TRANSIT_POINTS);
      emitPosition({ latitude: 4.0504, longitude: 9.7001 });
    });
    const props = lastMapProps()!;
    expect(props.route).toEqual({ points: TRANSIT_POINTS });
    expect(props.center).toEqual(ORIGIN.position);
    expect(props.markers.map((m) => m.kind)).toEqual(['pickup', 'dropoff', 'driver']);
  });

  it('« Sur place » : le client est prévenu que son chauffeur est arrivé', async () => {
    const { root } = await renderTracking();
    expect(root.root.findAllByProps({ testID: 'tracking-arrived' })).toHaveLength(0);
    expect(texts(root)).toContain('Votre chauffeur arrive');

    await act(async () => {
      realtimeListener?.({ type: 'driver.arrived', id: 'm3', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, arrivedAt: new Date().toISOString(), noShowGraceSeconds: 300 } });
    });

    expect(root.root.findByProps({ testID: 'tracking-arrived' })).toBeTruthy();
    expect(texts(root)).toContain('Votre chauffeur est arrivé');
    expect(texts(root)).not.toContain('Votre chauffeur arrive"');
  });

  it("« Sur place » : l'ETA disparaît -- le chauffeur est là, « ≈ 1 min » mentirait", async () => {
    const { root } = await renderTracking();
    await act(async () => {
      emitPosition({ etaSeconds: 60 });
    });
    expect(root.root.findAllByProps({ testID: 'tracking-eta' }).length).toBeGreaterThan(0);

    await act(async () => {
      realtimeListener?.({ type: 'driver.arrived', id: 'm3', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, arrivedAt: new Date().toISOString(), noShowGraceSeconds: 300 } });
      emitPosition({ etaSeconds: 60 });
    });

    expect(root.root.findAllByProps({ testID: 'tracking-eta' })).toHaveLength(0);
  });

  it('« Sur place » pour une autre course est ignoré, et disparaît quand la course démarre', async () => {
    const { root } = await renderTracking();
    await act(async () => {
      realtimeListener?.({ type: 'driver.arrived', id: 'm3', emittedAt: new Date().toISOString(), payload: { rideId: 'autre', arrivedAt: new Date().toISOString(), noShowGraceSeconds: 300 } });
    });
    expect(root.root.findAllByProps({ testID: 'tracking-arrived' })).toHaveLength(0);

    await act(async () => {
      realtimeListener?.({ type: 'driver.arrived', id: 'm4', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, arrivedAt: new Date().toISOString(), noShowGraceSeconds: 300 } });
      realtimeListener?.({ type: 'ride.started', id: 'm5', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID } });
    });
    expect(root.root.findAllByProps({ testID: 'tracking-arrived' })).toHaveLength(0);
    expect(texts(root)).toContain('Course en cours');
  });
});

describe('messages rapides avec le chauffeur', () => {
  const has = (root: ReactTestRenderer, testID: string) => root.root.findAllByProps({ testID }).length > 0;

  it('affiche le badge Messages entre Appeler et Partager', async () => {
    mockUnreadChat = 2;
    try {
      const { root } = await renderTracking();
      const row = root.root.findAllByProps({ testID: 'tracking-actions' })[0]!;
      const buttons = row.findAll((node) =>
        ['call-button', 'tracking-chat', 'share-trip-button', 'emergency-button'].includes(node.props.testID)
        && (typeof node.props.onPress === 'function' || typeof node.props.onLongPress === 'function'));
      const order = [...new Set(buttons.map((node) => node.props.testID))];
      expect(order).toEqual(['call-button', 'tracking-chat', 'share-trip-button', 'emergency-button']);
      expect(row.findAllByProps({ testID: 'chat-unread-badge' })).not.toHaveLength(0);
      expect(texts(root)).toContain('2');
    } finally {
      mockUnreadChat = 0;
    }
  });

  it('ouvre et ferme la conversation de la course suivie', async () => {
    const { root } = await renderTracking();
    const row = root.root.findAllByProps({ testID: 'tracking-actions' })[0]!;
    const icon = row.findAllByProps({ testID: 'tracking-chat' }).find((node) => node.props.onPress)!;
    expect(icon.props.accessibilityLabel).toBe('Messages');
    await act(async () => { icon.props.onPress(); });
    expect(root.root.findByProps({ testID: 'ride-chat' }).props.rideId).toBe(RIDE_ID);
    await act(async () => { root.root.findByProps({ testID: 'ride-chat' }).props.onClose(); });
    expect(has(root, 'ride-chat')).toBe(false);
  });

  it('un message du chauffeur s’affiche en bulle, jusqu’à ce que le client la ferme', async () => {
    const { root } = await renderTracking();
    await act(async () => {
      realtimeListener?.({ type: 'chat.message', id: 'c1', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, code: 'driver_outside', from: 'driver' } });
    });
    expect(has(root, 'tracking-incoming-message')).toBe(true);
    expect(texts(root)).toContain('Je suis devant');

    await act(async () => {
      root.root.findByProps({ testID: 'tracking-incoming-message-dismiss' }).props.onPress();
    });
    expect(has(root, 'tracking-incoming-message')).toBe(false);
  });

  it('un message pour une autre course, ou venant du client lui-même, est ignoré', async () => {
    const { root } = await renderTracking();
    await act(async () => {
      realtimeListener?.({ type: 'chat.message', id: 'c2', emittedAt: new Date().toISOString(), payload: { rideId: 'autre', code: 'driver_outside', from: 'driver' } });
      realtimeListener?.({ type: 'chat.message', id: 'c3', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, code: 'client_coming', from: 'client' } });
    });
    expect(has(root, 'tracking-incoming-message')).toBe(false);
  });

  it('la conversation reste accessible une fois la course commencée', async () => {
    const { root } = await renderTracking();
    await act(async () => {
      realtimeListener?.({ type: 'ride.started', id: 'm9', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID } });
    });
    expect(has(root, 'tracking-chat')).toBe(true);
  });
});

describe('attente : le client voit depuis quand son chauffeur l’attend', () => {
  function emitArrived(arrivedAt = new Date().toISOString(), noShowGraceSeconds = 300) {
    realtimeListener?.({ type: 'driver.arrived', id: 'a1', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, arrivedAt, noShowGraceSeconds } });
  }

  it('compteur depuis l’heure d’arrivée d’Odoo, et le temps restant avant que le chauffeur puisse annuler', async () => {
    jest.useFakeTimers();
    try {
      const { root } = await renderTracking();
      await act(async () => {
        emitArrived();
      });
      expect(texts(root)).toContain('0:00');
      expect(texts(root)).toContain('5:00');

      await act(async () => {
        jest.advanceTimersByTime(65_000);
      });
      expect(texts(root)).toContain('1:05');
      expect(texts(root)).toContain('3:55');
    } finally {
      jest.useRealTimers();
    }
  });

  it('horloge du téléphone décalée : l’attente se mesure entre deux heures du serveur', async () => {
    // Horloge figée : aucune milliseconde ne s'écoule entre le message et l'affichage.
    jest.useFakeTimers();
    try {
      const { root } = await renderTracking();
      const serverArrival = Date.parse('2030-01-01T10:00:00Z');
      await act(async () => {
        realtimeListener?.({
          type: 'driver.arrived',
          id: 'late',
          emittedAt: new Date(serverArrival + 30_000).toISOString(),
          payload: { rideId: RIDE_ID, arrivedAt: new Date(serverArrival).toISOString(), noShowGraceSeconds: 300 },
        });
      });
      expect(texts(root)).toContain('0:30');
      expect(texts(root)).toContain('4:30');
    } finally {
      jest.useRealTimers();
    }
  });

  it('délai écoulé : le client est prévenu que le chauffeur peut annuler', async () => {
    const { root } = await renderTracking();
    const serverArrival = Date.parse('2030-01-01T10:00:00Z');
    await act(async () => {
      realtimeListener?.({
        type: 'driver.arrived',
        id: 'late2',
        emittedAt: new Date(serverArrival + 301_000).toISOString(),
        payload: { rideId: RIDE_ID, arrivedAt: new Date(serverArrival).toISOString(), noShowGraceSeconds: 300 },
      });
    });
    expect(root.root.findByProps({ testID: 'tracking-no-show-warning' })).toBeTruthy();
  });
});

describe('6 novembre : annuler avec un motif, et apprendre celui du chauffeur', () => {
  it('chauffeur en route : « Annuler la course » ouvre les motifs, puis annule et revient à l’accueil', async () => {
    mockRequest.mockResolvedValue({ id: RIDE_ID, state: 'cancelled' });
    const { root, navigation } = await renderTracking();
    await act(async () => {
      root.root.findByProps({ testID: 'tracking-cancel' }).props.onPress();
    });
    await act(async () => {
      root.root.findAllByProps({ testID: 'cancel-sheet-reason' }).filter((n) => n.props.onPress)[0]!.props.onPress();
    });
    await act(async () => {
      root.root.findAll((n) => n.props.testID === 'cancel-sheet-confirm' && n.props.onPress)[0]!.props.onPress();
    });
    expect(mockRequest).toHaveBeenCalledWith('cancelRide', {
      pathParams: { id: RIDE_ID },
      body: { reason: 'Le chauffeur met trop de temps' },
    });
    expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Home' }] });
  });

  it('en course : pas d’annulation côté client (C-03) -- l’urgence reste le recours', async () => {
    const { root } = await renderTracking();
    await act(async () => {
      realtimeListener?.({ type: 'ride.started', id: 'm2', emittedAt: new Date().toISOString(), payload: { rideId: RIDE_ID, securityNotice: '' } });
    });
    expect(root.root.findAll((n) => n.props.testID === 'tracking-cancel')).toHaveLength(0);
  });

  it('le chauffeur annule : le client le voit, avec le motif, et peut commander une autre course', async () => {
    const { root, navigation } = await renderTracking();
    await act(async () => {
      realtimeListener?.({
        type: 'ride.cancelled',
        id: 'm-c',
        emittedAt: new Date().toISOString(),
        payload: { rideId: RIDE_ID, cancelledBy: 'driver', reason: 'Panne de moto' },
      });
    });
    expect(texts(root)).toContain('Votre chauffeur a annulé la course.');
    expect(texts(root)).toContain('Panne de moto');
    await act(async () => {
      root.root.findByProps({ testID: 'tracking-cancelled-home' }).props.onPress();
    });
    expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Home' }] });
  });
});

describe('15 novembre : le client revenu sur son suivi apprend que la course est finie', () => {
  const BREAKDOWN = {
    baseFare: 200,
    approachFare: 0,
    distanceFare: 1000,
    surgeAmount: 0,
    stopFare: 0,
    waitFare: 0,
    discountAmount: 0,
    floorAmount: 0,
    roundingAmount: 0,
    minimumFareApplied: false,
  };

  beforeEach(() => {
    mockRequest.mockReset();
    mockRequest.mockResolvedValue(undefined);
  });

  it('app remise au premier plan, course terminée pendant l’arrière-plan : le résumé s’ouvre', async () => {
    mockRequest.mockResolvedValue({
      outcome: 'completed',
      rideId: RIDE_ID,
      distanceMeters: 4200,
      durationSeconds: 780,
      measured: true,
      amount: 1200,
      breakdown: BREAKDOWN,
    });
    const { navigation } = await renderTracking();

    await act(async () => {
      appStateListener?.('active');
    });

    expect(mockRequest).toHaveBeenCalledWith('rideOutcome', { pathParams: { id: RIDE_ID } });
    expect(navigation.replace).toHaveBeenCalledWith('RideSummary', {
      rideId: RIDE_ID,
      distanceMeters: 4200,
      durationSeconds: 780,
      amount: 1200,
      breakdown: BREAKDOWN,
    });
  });

  it('connexion rétablie, le serveur ne compte plus cette course : l’issue est relue', async () => {
    mockRequest.mockResolvedValue({ outcome: 'cancelled', rideId: RIDE_ID, cancelledBy: 'driver', reason: 'Panne de moto' });
    const { root } = await renderTracking();

    await act(async () => {
      realtimeListener?.({
        type: 'session.synced',
        id: 's1',
        emittedAt: new Date().toISOString(),
        payload: { activeRideId: null, activeRideState: null, activeProposal: null, rideStateKnown: true, driverOnline: null, serverTime: new Date().toISOString() },
      });
    });

    expect(texts(root)).toContain('Votre chauffeur a annulé la course.');
    expect(texts(root)).toContain('Panne de moto');
  });

  it('course toujours en cours : rien ne change', async () => {
    mockRequest.mockResolvedValue({ outcome: 'ongoing', rideId: RIDE_ID, state: 'in_progress' });
    const { navigation } = await renderTracking();
    await act(async () => {
      appStateListener?.('active');
    });
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it('le message de fin et la relecture arrivent tous deux : un seul résumé', async () => {
    mockRequest.mockResolvedValue({
      outcome: 'completed',
      rideId: RIDE_ID,
      distanceMeters: null,
      durationSeconds: null,
      measured: false,
      amount: 1200,
      breakdown: BREAKDOWN,
    });
    const { navigation } = await renderTracking();
    await act(async () => {
      realtimeListener?.({
        type: 'ride.completed',
        id: 'm3',
        emittedAt: new Date().toISOString(),
        payload: { rideId: RIDE_ID, distanceMeters: null, durationSeconds: null, measured: false, amount: 1200, breakdown: BREAKDOWN },
      });
      appStateListener?.('active');
    });
    expect(navigation.replace).toHaveBeenCalledTimes(1);
  });

  it('retour au premier plan et reconnexion ensemble : une seule relecture', async () => {
    mockRequest.mockResolvedValue({ outcome: 'ongoing', rideId: RIDE_ID, state: 'in_progress' });
    await renderTracking();
    await act(async () => {
      appStateListener?.('active');
      realtimeListener?.({
        type: 'session.synced',
        id: 's2',
        emittedAt: new Date().toISOString(),
        payload: { activeRideId: null, activeRideState: null, activeProposal: null, rideStateKnown: true, driverOnline: null, serverTime: new Date().toISOString() },
      });
    });
    // La relecture de l'issue, seule -- la lecture des arrêts au montage (L6-21) est une autre requête.
    expect(mockRequest.mock.calls.filter(([name]) => name === 'rideOutcome')).toHaveLength(1);
  });

  it('hors connexion : la relecture échoue sans bruit, le suivi reste affiché', async () => {
    mockRequest.mockRejectedValue(new Error('network'));
    const { navigation, root } = await renderTracking();
    await act(async () => {
      appStateListener?.('active');
    });
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(texts(root)).not.toContain('Votre chauffeur a annulé la course.');
  });
});

describe('15 novembre : la fiche du chauffeur', () => {
  it('prénom et nom, et sa photo validée', async () => {
    const { root } = await renderTracking({ driver: { ...DRIVER, lastName: 'Ndoumbè', photoUrl: 'https://storage.example/photo.jpg?X-Amz-Expires=3600' } });
    expect(root.root.findByProps({ testID: 'tracking-driver-name' }).props.children).toBe('Paul Ndoumbè');
    const avatar = root.root.findByProps({ testID: 'tracking-driver-avatar' });
    expect(avatar.props.photoUrl).toBe('https://storage.example/photo.jpg?X-Amz-Expires=3600');
  });

  it('sans photo validée : ses initiales ; sans nom connu : « Votre chauffeur »', async () => {
    const { root } = await renderTracking({ driver: { ...DRIVER, firstName: null } });
    expect(root.root.findByProps({ testID: 'tracking-driver-name' }).props.children).toBe('Votre chauffeur');
    expect(root.root.findByProps({ testID: 'tracking-driver-avatar' }).props.photoUrl).toBeNull();
  });
});
