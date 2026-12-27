import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { asDriverId, asRideId } from '@babana/navigation';

const mockMapProps = jest.fn();
jest.mock('@babana/maps', () => {
  const { View } = jest.requireActual('react-native');
  return {
    MAP_MARKER_COLORS: { pickup: '#1A9E5C', dropoff: '#E5484D', driver: '#1A9E5C' },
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

let realtimeListener: ((message: unknown) => void) | null = null;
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
  realtimeClient: { getState: () => mockConnectionState },
}));

const mockReportMetric = jest.fn();
jest.mock('@babana/api-client', () => ({
  ...jest.requireActual('@babana/api-client'),
  reportMetric: (...args: unknown[]) => mockReportMetric(...args),
}));

import { ApiError } from '@babana/api-client';
import { WaitingScreen } from '../WaitingScreen';

const RIDE_ID = asRideId('ride-1');
const DRIVER_ID = asDriverId('driver-1');
const ORIGIN = { position: { latitude: 4.05, longitude: 9.7 }, label: 'vers Akwa' };
const DESTINATION = { position: { latitude: 4.06, longitude: 9.71 }, label: 'vers Bonapriso' };

const PROPOSED = {
  id: RIDE_ID,
  state: 'proposed',
  amount: 1200,
  currency: 'XAF',
  assignedDriverId: DRIVER_ID,
  proposalExpiresAt: new Date(Date.now() + 30_000).toISOString(),
  searching: false,
};

// 202 : personne dans le premier cercle, un cercle plus large sera essayé après le délai.
const WIDENING = { ...PROPOSED, state: 'requested', assignedDriverId: null, proposalExpiresAt: null, searching: true };

function fakeNavigation() {
  return { navigate: jest.fn(), replace: jest.fn(), reset: jest.fn(), isFocused: () => true, addListener: jest.fn(() => jest.fn()) };
}

const renderedRoots: ReactTestRenderer[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of renderedRoots.splice(0)) root.unmount();
  });
});

async function renderWaiting(navigation = fakeNavigation(), extraParams: { resumedState?: 'requested' | 'proposed' | 'rejected' } = {}) {
  const route = {
    key: 'Waiting',
    name: 'Waiting' as const,
    params: { rideId: RIDE_ID, amount: 1200, origin: ORIGIN, destination: DESTINATION, requestedAt: Date.now(), ...extraParams },
  };
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<WaitingScreen navigation={navigation} route={route} />);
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

function shown(root: ReactTestRenderer, testID: string): boolean {
  return root.root.findAll((node) => node.props.testID === testID).length > 0;
}

function emit(type: string, payload: Record<string, unknown>) {
  realtimeListener?.({ type, id: 'm1', emittedAt: new Date().toISOString(), payload });
}

function dispatchCalls() {
  return mockRequest.mock.calls.filter(([name]) => name === 'dispatchRide');
}

beforeEach(() => {
  jest.clearAllMocks();
  realtimeListener = null;
  mockConnectionState = 'connected';
  mockRequest.mockImplementation(async (name: string) => {
    if (name === 'dispatchRide') return PROPOSED;
    if (name === 'cancelRide') return { id: RIDE_ID, state: 'cancelled' };
    throw new Error(`unexpected call: ${name}`);
  });
});

describe('WaitingScreen -- la course part au chauffeur le plus proche, choisi par le serveur', () => {
  it('lance la recherche dès l’ouverture, une seule fois, sans désigner de chauffeur', async () => {
    await renderWaiting();

    expect(mockEnsureConnected).toHaveBeenCalled();
    expect(dispatchCalls()).toHaveLength(1);
    expect(mockRequest).toHaveBeenCalledWith('dispatchRide', { pathParams: { id: RIDE_ID }, body: {} });
  });

  it('une fois la demande transmise, le dit sans nommer le chauffeur', async () => {
    const { root } = await renderWaiting();

    expect(texts(root)).toContain('Un chauffeur proche a reçu votre demande');
    expect(texts(root)).not.toContain('driver-1');
  });

  it('ride.assigned remplace la pile vers le suivi de course, avec le cliché du chauffeur affecté', async () => {
    const { navigation } = await renderWaiting();

    await act(async () => {
      emit('ride.assigned', {
        rideId: RIDE_ID,
        driverId: DRIVER_ID,
        firstName: 'Paul',
        lastName: 'Ekwalla',
        photoUrl: null,
        motorcycleClass: 'standard',
        licensePlate: 'LT-1234-AB',
        phoneNumber: '+237691234567',
      });
    });

    expect(navigation.replace).toHaveBeenCalledWith('Tracking', {
      rideId: RIDE_ID,
      origin: ORIGIN,
      destination: DESTINATION,
      driver: {
        driverId: DRIVER_ID,
        firstName: 'Paul',
        // 15 novembre : le nom complet du chauffeur suit jusqu'au suivi.
        lastName: 'Ekwalla',
        photoUrl: null,
        motorcycleClass: 'standard',
        licensePlate: 'LT-1234-AB',
        phoneNumber: '+237691234567',
      },
    });
  });

  it('un refus ne renvoie pas le client choisir : le serveur sollicite le suivant, l’écran le dit', async () => {
    const { root, navigation } = await renderWaiting();

    await act(async () => {
      emit('ride.rejected', { rideId: RIDE_ID, driverId: DRIVER_ID, reason: 'driver_rejected' });
    });

    expect(navigation.replace).not.toHaveBeenCalled();
    expect(texts(root)).toContain("Ce chauffeur n'est pas disponible");
    expect(texts(root)).toContain("Recherche d'un autre chauffeur");
    expect(dispatchCalls()).toHaveLength(1);
  });

  it('une absence de réponse est dite autrement qu’un refus', async () => {
    const { root } = await renderWaiting();

    await act(async () => {
      emit('ride.rejected', { rideId: RIDE_ID, driverId: DRIVER_ID, reason: 'driver_timeout' });
    });

    expect(texts(root)).toContain("Ce chauffeur n'a pas répondu");
  });

  it('les messages d’une autre course sont ignorés', async () => {
    const { root, navigation } = await renderWaiting();

    await act(async () => {
      emit('ride.rejected', { rideId: 'another-ride', driverId: DRIVER_ID, reason: 'driver_rejected' });
      emit('ride.unmatched', { rideId: 'another-ride' });
    });

    expect(navigation.replace).not.toHaveBeenCalled();
    expect(shown(root, 'retry-dispatch')).toBe(false);
  });

  describe('recherche élargie (personne dans le premier cercle, 31 octobre)', () => {
    function dispatchAnswersWidening() {
      mockRequest.mockImplementation(async (name: string) => {
        if (name === 'dispatchRide') return WIDENING;
        throw new Error(`unexpected call: ${name}`);
      });
    }

    it('le client continue d’attendre : la recherche s’élargit, sans « aucun chauffeur » ni Réessayer', async () => {
      dispatchAnswersWidening();
      const { root } = await renderWaiting();

      expect(texts(root)).toContain('Personne tout près : la recherche s’élargit…');
      expect(texts(root)).not.toContain("Aucun chauffeur n'est disponible");
      expect(shown(root, 'retry-dispatch')).toBe(false);
      expect(shown(root, 'waiting-spinner')).toBe(true);
    });

    it('un chauffeur trouvé plus loin arrive comme les autres, par ride.assigned', async () => {
      dispatchAnswersWidening();
      const { navigation } = await renderWaiting();

      await act(async () => {
        emit('ride.assigned', {
          rideId: RIDE_ID,
          driverId: DRIVER_ID,
          firstName: 'Paul',
          photoUrl: null,
          motorcycleClass: 'standard',
          licensePlate: 'LT 1234 AB',
          phoneNumber: null,
        });
      });

      expect(navigation.replace).toHaveBeenCalledWith('Tracking', expect.objectContaining({ rideId: RIDE_ID }));
    });

    it('les cercles épuisés, ride.unmatched propose Réessayer et Annuler', async () => {
      dispatchAnswersWidening();
      const { root } = await renderWaiting();

      await act(async () => {
        emit('ride.unmatched', { rideId: RIDE_ID });
      });

      expect(texts(root)).toContain("Aucun chauffeur n'est disponible pour le moment.");
      expect(shown(root, 'retry-dispatch')).toBe(true);
    });
  });

  describe('aucun chauffeur disponible', () => {
    it('personne à proximité dès la commande : le dire, proposer Réessayer et Annuler', async () => {
      mockRequest.mockImplementation(async (name: string) => {
        if (name === 'dispatchRide') throw new ApiError('NO_DRIVER_AVAILABLE', 'x', 404);
        throw new Error(`unexpected call: ${name}`);
      });
      const { root } = await renderWaiting();

      expect(texts(root)).toContain("Aucun chauffeur n'est disponible pour le moment.");
      expect(shown(root, 'retry-dispatch')).toBe(true);
      expect(shown(root, 'cancel-waiting')).toBe(true);
    });

    it('après les tentatives automatiques (ride.unmatched) : même choix', async () => {
      const { root } = await renderWaiting();

      await act(async () => {
        emit('ride.unmatched', { rideId: RIDE_ID });
      });

      expect(texts(root)).toContain("Aucun chauffeur n'est disponible pour le moment.");
      expect(shown(root, 'retry-dispatch')).toBe(true);
    });

    it('« Réessayer » relance la recherche sur la même course', async () => {
      const { root } = await renderWaiting();
      await act(async () => {
        emit('ride.unmatched', { rideId: RIDE_ID });
      });

      await act(async () => {
        root.root.findByProps({ testID: 'retry-dispatch' }).props.onPress();
      });

      expect(dispatchCalls()).toHaveLength(2);
      expect(texts(root)).toContain('Un chauffeur proche a reçu votre demande');
      expect(shown(root, 'retry-dispatch')).toBe(false);
    });

    it('une reconnexion qui trouve la course « rejected » montre aussi le choix -- le message a pu être manqué', async () => {
      const { root } = await renderWaiting();

      await act(async () => {
        emit('session.synced', {
          activeRideId: RIDE_ID,
          activeRideState: 'rejected',
          rideStateKnown: true,
          activeProposal: null,
          serverTime: new Date().toISOString(),
        });
      });

      expect(shown(root, 'retry-dispatch')).toBe(true);
    });
  });

  it('une recherche déjà en cours (écran rouvert) n’est pas une erreur', async () => {
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'dispatchRide') throw new ApiError('RIDE_INVALID_TRANSITION', 'x', 409);
      throw new Error(`unexpected call: ${name}`);
    });
    const { root } = await renderWaiting();

    expect(texts(root)).toContain('Un chauffeur proche a reçu votre demande');
    expect(shown(root, 'retry-dispatch')).toBe(false);
  });

  it('hors connexion, la recherche échoue avec une explication et se relance à la main', async () => {
    mockConnectionState = 'offline';
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'dispatchRide') throw new TypeError('Network request failed');
      throw new Error(`unexpected call: ${name}`);
    });
    const { root } = await renderWaiting();

    expect(texts(root)).toContain('Hors connexion');
    expect(shown(root, 'retry-dispatch')).toBe(true);
  });

  // 6 novembre : « Annuler » passe par la feuille des motifs (facultatif pour le client).
  // Aucun chauffeur n'a encore accepté : arrêter la recherche ne demande aucun motif
  // (16 novembre) -- une confirmation, et rien d'autre.
  async function cancelThroughSheet(root: ReactTestRenderer) {
    await act(async () => {
      root.root.findByProps({ testID: 'cancel-waiting' }).props.onPress();
    });
    await act(async () => {
      root.root.findAll((n) => n.props.testID === 'cancel-sheet-confirm' && n.props.onPress)[0]!.props.onPress();
    });
  }

  it('« Annuler » demande une confirmation, sans motif, et annule sans motif', async () => {
    const { root } = await renderWaiting();
    await act(async () => {
      root.root.findByProps({ testID: 'cancel-waiting' }).props.onPress();
    });
    expect(mockRequest).not.toHaveBeenCalledWith('cancelRide', expect.anything());
    expect(root.root.findAll((n) => n.props.testID === 'cancel-sheet-reason')).toHaveLength(0);
    expect(root.root.findAll((n) => n.props.testID === 'cancel-sheet-other')).toHaveLength(0);
    expect(texts(root)).not.toContain('Pourquoi ? (facultatif)');
    await act(async () => {
      root.root.findAll((n) => n.props.testID === 'cancel-sheet-confirm' && n.props.onPress)[0]!.props.onPress();
    });
    expect(mockRequest).toHaveBeenCalledWith('cancelRide', { pathParams: { id: RIDE_ID }, body: {} });
  });

  it('« Annuler » annule la course, instrumente l’abandon avec le nombre de refus, et revient à l’accueil sans garder l’attente dans la pile', async () => {
    const { root, navigation } = await renderWaiting();
    await act(async () => {
      emit('ride.rejected', { rideId: RIDE_ID, driverId: DRIVER_ID, reason: 'driver_rejected' });
    });

    await cancelThroughSheet(root);

    expect(mockRequest).toHaveBeenCalledWith('cancelRide', expect.objectContaining({ pathParams: { id: RIDE_ID } }));
    expect(mockReportMetric).toHaveBeenCalledWith('client.ride_abandoned', expect.objectContaining({ rejectionStreak: 1 }));
    // Remise à zéro, pas navigate : l'attente est seule dans la pile (reset depuis l'estimation) ;
    // navigate('Home') empilait l'accueil PAR-DESSUS, et un retour Android ramenait à l'attente
    // d'une course annulée, « Annuler » grisé (vu le 31 octobre).
    expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Home' }] });
    expect(navigation.navigate).not.toHaveBeenCalledWith('Home');
  });

  it("un échec de l'annulation affiche un message, sans quitter l'écran", async () => {
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'dispatchRide') return PROPOSED;
      throw new ApiError('RIDE_NOT_FOUND', "Cette course n'existe pas ou n'est plus disponible.", 404);
    });
    const { root, navigation } = await renderWaiting();

    await cancelThroughSheet(root);

    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(root.root.findByProps({ testID: 'cancel-waiting' }).props.disabled).toBe(false);
    expect(texts(root)).toContain("Cette course n'existe pas ou n'est plus disponible.");
  });
});

describe('WaitingScreen -- l’attente se voit', () => {
  it('la carte montre le départ et l’arrivée, centrée sur le départ, avec le trajet et le prix', async () => {
    const { root } = await renderWaiting();

    const props = mockMapProps.mock.calls.at(-1)?.[0] as { center: unknown; markers: Array<{ kind: string; position: unknown }> };
    expect(props.center).toEqual(ORIGIN.position);
    expect(props.markers.map((marker) => marker.kind)).toEqual(['pickup', 'dropoff']);
    expect(texts(root)).toContain(ORIGIN.label);
    expect(texts(root)).toContain('Paiement en espèces au chauffeur');
  });

  // 27 décembre : baissée, la feuille garde l'état de la recherche, et se rouvre quand il change --
  // « Réessayer » n'arrive jamais sous le bord. La feuille (`@gorhom/bottom-sheet`) est simulée :
  // sa position est jouée par son rappel `onChange`.
  it('la feuille baissée garde l’état, et se rouvre quand personne n’est trouvé', async () => {
    const BottomSheet = jest.requireMock('@gorhom/bottom-sheet').default;
    const snap = jest.spyOn(BottomSheet.prototype, 'snapToIndex');
    try {
      const { root } = await renderWaiting();
      await act(async () => root.root.findByType(BottomSheet).props.onChange(0, 600));
      const body = root.root.find((n) => n.props.testID === 'waiting-sheet-body' && n.props.importantForAccessibility !== undefined);
      expect(body.props.importantForAccessibility).toBe('no-hide-descendants');
      expect(body.findAll((n) => n.props.testID === 'waiting-status')).toHaveLength(0);
      expect(shown(root, 'waiting-status')).toBe(true);
      await act(async () => {
        emit('ride.unmatched', { rideId: RIDE_ID });
      });
      expect(snap).toHaveBeenLastCalledWith(1);
    } finally {
      snap.mockRestore();
    }
  });

  it('le halo de recherche pulse pendant la recherche, et disparaît quand personne n’est trouvé', async () => {
    const { root } = await renderWaiting();
    expect(shown(root, 'search-pulse')).toBe(true);

    await act(async () => {
      emit('ride.unmatched', { rideId: RIDE_ID });
    });

    expect(shown(root, 'search-pulse')).toBe(false);
  });
});

describe('WaitingScreen -- rouverte après une relance de l’app (7 décembre)', () => {
  // Version 3 publiée : l'app fermée pendant la recherche rouvrait l'accueil -- la course y restait
  // invisible et impossible à annuler, et chaque nouvelle commande était refusée. La reprise
  // (`rideResume.ts`) rouvre cette attente ; relancer la recherche reste une décision du client
  // (« Réessayer »), jamais un effet de la relance (invariant 1 : une écriture par décision).
  it('course encore sans chauffeur : aucune recherche relancée, « Réessayer » et « Annuler » à portée', async () => {
    const { root } = await renderWaiting(fakeNavigation(), { resumedState: 'requested' });

    expect(dispatchCalls()).toHaveLength(0);
    expect(shown(root, 'retry-dispatch')).toBe(true);
    expect(shown(root, 'cancel-waiting')).toBe(true);

    await act(async () => {
      root.root.findByProps({ testID: 'retry-dispatch' }).props.onPress();
    });
    expect(dispatchCalls()).toHaveLength(1);
  });

  it('après un refus (« rejected ») : de même, la main au client', async () => {
    const { root } = await renderWaiting(fakeNavigation(), { resumedState: 'rejected' });

    expect(dispatchCalls()).toHaveLength(0);
    expect(shown(root, 'retry-dispatch')).toBe(true);
  });

  it('proposée à un chauffeur : on attend sa réponse, sans relancer ni proposer « Réessayer »', async () => {
    const { root, navigation } = await renderWaiting(fakeNavigation(), { resumedState: 'proposed' });

    expect(dispatchCalls()).toHaveLength(0);
    expect(shown(root, 'retry-dispatch')).toBe(false);
    expect(texts(root)).toContain('Un chauffeur proche a reçu votre demande…');

    await act(async () => {
      emit('ride.assigned', {
        rideId: RIDE_ID,
        driverId: DRIVER_ID,
        firstName: 'Emmanuel',
        photoUrl: null,
        motorcycleClass: 'standard',
        licensePlate: 'LT 4821 AC',
        phoneNumber: null,
      });
    });
    expect(navigation.replace).toHaveBeenCalledWith('Tracking', expect.objectContaining({ rideId: RIDE_ID }));
  });
});
