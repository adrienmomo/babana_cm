import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { http } from '@babana/contracts';
import { ApiError } from '@babana/api-client';

const mockRequest = jest.fn();
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
}));

// Même mock que HomeScreen.test.tsx (`../realtime` porte le WebSocket partagé de l'app) : l'écran
// ne lit plus que l'état de connexion, pour expliquer un échec de commande hors connexion.
let connectionStateListener: ((state: string) => void) | null = null;
let mockConnectionState: 'offline' | 'connecting' | 'connected' = 'connected';
jest.mock('../../realtime', () => ({
  onRealtimeConnectionStateChange: (listener: (state: string) => void) => {
    connectionStateListener = listener;
    return () => {
      connectionStateListener = null;
    };
  },
  realtimeClient: {
    getState: () => mockConnectionState,
  },
}));

// La carte du trajet (10 décembre) : le MapView et l'itinéraire, observés sans SDK.
let capturedMarkers: { id: string; kind: string }[] = [];
let capturedRoute: { points: unknown[] } | undefined;
const mockFetchRoute = jest.fn();
jest.mock('@babana/maps', () => {
  const { View } = jest.requireActual('react-native');
  return {
    MapView: (props: { markers?: { id: string; kind: string }[]; route?: { points: unknown[] } }) => {
      capturedMarkers = props.markers ?? [];
      capturedRoute = props.route;
      return <View testID="mock-map" />;
    },
    fetchRoute: (...args: unknown[]) => mockFetchRoute(...args),
    MAP_MARKER_COLORS: { pickup: '#3E7BFA', dropoff: '#E5484D', stop: '#F59E0B', driver: '#1A9E5C', client: '#3E7BFA', reticle: '#6B7280' },
  };
});

function setConnectionState(state: 'offline' | 'connecting' | 'connected') {
  mockConnectionState = state;
  connectionStateListener?.(state);
}

import { QuoteScreen } from '../QuoteScreen';

const ORIGIN = { position: { latitude: 4.0511, longitude: 9.7679 }, label: 'vers Akwa, Douala' };
const DESTINATION = { position: { latitude: 4.0611, longitude: 9.7861 }, label: 'vers Bonapriso, Douala' };

function quoteResponse(overrides: Partial<http.QuoteResponse> = {}): http.QuoteResponse {
  return {
    quoteId: '7c9e2a1b-3d4e-4f5a-9b8c-1d2e3f4a5b6c',
    amount: 1200,
    currency: 'XAF',
    breakdown: {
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
    },
    distanceMeters: 4200,
    stopCount: 0,
    approachDistanceMeters: 1500,
    etaSeconds: 780,
    pickupEtaSeconds: 180,
    promoApplied: false,
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    validForSeconds: 300,
    ...overrides,
  };
}

function fakeNavigation() {
  return {
    navigate: jest.fn(),
    reset: jest.fn(),
    setParams: jest.fn(),
    // L'écran garde l'affichage allumé tant que sa carte est à l'écran (décision du 14 novembre).
    isFocused: () => true,
    addListener: jest.fn(() => jest.fn()),
  };
}

// QuoteScreen tient un setInterval réel (compte à rebours de validité) -- sans démontage
// explicite, il continue de tourner après la fin de chaque test et finit par se déclencher après
// que Jest a démonté son environnement (`ReferenceError: ... after the Jest environment has been
// torn down`). Chaque rendu est donc suivi ici pour être démonté en `afterEach`.
const renderedRoots: ReactTestRenderer[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of renderedRoots.splice(0)) root.unmount();
  });
});

async function renderQuote(
  params: {
    passenger?: { name: string; phone: string };
    origin?: typeof ORIGIN;
    destination?: typeof DESTINATION;
    stops?: Array<typeof ORIGIN>;
  } = {},
  navigation = fakeNavigation()
): Promise<{ root: ReactTestRenderer; navigation: ReturnType<typeof fakeNavigation> }> {
  const route = {
    key: 'Quote',
    name: 'Quote' as const,
    params: {
      passenger: params.passenger,
      origin: params.origin ?? ORIGIN,
      destination: params.destination ?? DESTINATION,
      ...(params.stops ? { stops: params.stops } : {}),
    },
  };
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<QuoteScreen navigation={navigation} route={route} />);
  });
  renderedRoots.push(root);
  return { root, navigation };
}

// `toLocaleString('fr-FR')` sépare les milliers par une espace fine insécable (U+202F), pas une
// espace ordinaire -- comparer contre la même fonction plutôt que contre une chaîne tapée à la
// main, sans quoi le test dépend d'un caractère qu'on ne voit pas à l'œil nu dans un éditeur.
function fcfa(amount: number): string {
  return `${amount.toLocaleString('fr-FR')} FCFA`;
}

/** Les `testID` des éléments affichés, dans l'ordre où l'écran les dessine (de haut en bas). */
function testIDsInOrder(root: ReactTestRenderer): string[] {
  const ids: string[] = [];
  const walk = (node: ReturnType<ReactTestRenderer['toJSON']>): void => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node.props.testID === 'string') ids.push(node.props.testID);
    (node.children ?? []).forEach((child) => {
      if (typeof child !== 'string') walk(child);
    });
  };
  walk(root.toJSON());
  return ids;
}

function texts(root: ReactTestRenderer): string {
  return root.root
    .findAllByType(Text)
    .map((n) => JSON.stringify(n.props.children))
    .join(' ');
}

beforeEach(() => {
  jest.clearAllMocks();
  capturedMarkers = [];
  capturedRoute = undefined;
  mockFetchRoute.mockResolvedValue(null);
  connectionStateListener = null;
  mockConnectionState = 'connected';
  mockRequest.mockImplementation(async (name: string) => {
    if (name === 'quote') return quoteResponse();
    throw new Error(`unexpected call: ${name}`);
  });
});

describe('QuoteScreen (L6-07)', () => {
  it('critère 1 : le détail décomposé est visible sans interaction supplémentaire', async () => {
    const { root } = await renderQuote();

    expect(texts(root)).toContain(fcfa(1200));
    expect(root.root.findByProps({ testID: 'fare-breakdown' })).toBeTruthy();
    expect(texts(root)).toContain('Prise en charge');
    expect(texts(root)).toContain(fcfa(200));
    expect(texts(root)).toContain('Distance');
    expect(texts(root)).toContain(fcfa(1000));
  });

  it('la prise en charge (approche moyenne) et le forfait sont deux lignes distinctes', async () => {
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'quote') {
        return quoteResponse({
          amount: 1275,
          breakdown: { ...quoteResponse().breakdown, baseFare: 200, approachFare: 75, distanceFare: 1000 },
        });
      }
      throw new Error('unexpected');
    });

    const { root } = await renderQuote();

    expect(texts(root)).toContain(fcfa(1275));
    expect(texts(root)).toContain('Prise en charge');
    expect(texts(root)).toContain(fcfa(75));
    expect(texts(root)).toContain('Forfait');
    expect(texts(root)).toContain(fcfa(200));
    expect(root.root.findByProps({ testID: 'order-button' }).props.disabled).toBe(false);
  });

  it('le forfait des arrêts est une ligne à part, absente sans arrêt (L2-08)', async () => {
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'quote') {
        return quoteResponse({
          amount: 1475,
          stopCount: 2,
          breakdown: { ...quoteResponse().breakdown, baseFare: 200, approachFare: 75, distanceFare: 1000, stopFare: 200 },
        });
      }
      throw new Error('unexpected');
    });

    const { root } = await renderQuote();

    expect(texts(root)).toContain('Arrêts');
    expect(texts(root)).toContain(fcfa(200));
    expect(texts(root)).toContain(fcfa(1475));
  });

  it('sans arrêt, aucune ligne « Arrêts » (L2-08)', async () => {
    const { root } = await renderQuote();

    expect(texts(root)).not.toContain('Arrêts');
  });

  it('les composantes non nulles du détail somment exactement le total affiché', async () => {
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'quote') {
        return quoteResponse({
          amount: 1450,
          breakdown: {
            baseFare: 200,
            approachFare: 0,
            distanceFare: 1000,
            surgeAmount: 300,
            stopFare: 0,
            waitFare: 0,
            discountAmount: 100,
            floorAmount: 0,
            roundingAmount: 50,
            minimumFareApplied: false,
          },
        });
      }
      throw new Error('unexpected');
    });

    const { root } = await renderQuote();

    // 200 + 1000 + 300 - 100 + 50 = 1450, exactement le montant affiché.
    expect(texts(root)).toContain(fcfa(1450));
    expect(texts(root)).toContain('Majoration');
    expect(texts(root)).toContain(fcfa(300));
    expect(texts(root)).toContain('Remise');
    expect(texts(root)).toContain(`-${fcfa(100)}`);
    expect(texts(root)).toContain('Arrondi');
    expect(texts(root)).toContain(fcfa(50));
    // Ligne nulle (floorAmount) absente -- l'identité tient sans elle.
    expect(texts(root)).not.toContain('Ajustement plancher');
  });

  // 10 décembre (maître d'ouvrage) : le choix Standard / Confort est retiré pour l'instant -- une
  // seule gamme, demandée au serveur (critère 5 : jamais de montant composé ici).
  it('aucune gamme à choisir : ni « Standard » ni « Confort », l’estimation est demandée en standard', async () => {
    const { root } = await renderQuote();

    expect(root.root.findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('vehicle-class-'))).toHaveLength(0);
    expect(texts(root)).not.toContain('Confort');
    expect(mockRequest).toHaveBeenCalledWith('quote', expect.objectContaining({ body: expect.objectContaining({ vehicleClass: 'standard' }) }));
  });

  // 10 décembre (maître d'ouvrage) : « Commander » plus accessible -- le montant au-dessus, le
  // détail décomposé en dessous, toujours affiché sans rien toucher (L6-07, critère 1).
  it('le montant au-dessus de « Commander », le détail décomposé en dessous', async () => {
    const { root } = await renderQuote();

    const order = testIDsInOrder(root);
    expect(order.indexOf('quote-amount')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('quote-amount')).toBeLessThan(order.indexOf('order-button'));
    expect(order.indexOf('order-button')).toBeLessThan(order.indexOf('fare-breakdown'));
  });

  it('critère 4 : l’expiration propose une réactualisation plutôt que d’échouer', async () => {
    jest.useFakeTimers();
    const { root } = await renderQuote();

    // Force l'expiration en avançant l'horloge au-delà de expiresAt (5 min dans le futur).
    await act(async () => {
      jest.advanceTimersByTime(6 * 60_000);
    });

    expect(root.root.findByProps({ testID: 'refresh-quote' })).toBeTruthy();
    jest.useRealTimers();
  });

  it("la validité se compte depuis la réception, jamais avec l'horloge du téléphone", async () => {
    // Horloge du téléphone en retard d'un jour (cas réel, 26 octobre) : `expiresAt` paraît alors à
    // 24 h dans le futur. La validité affichée reste celle envoyée par le serveur.
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'quote') {
        return quoteResponse({ expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(), validForSeconds: 300 });
      }
      throw new Error('unexpected');
    });
    jest.useFakeTimers();
    const { root } = await renderQuote();

    expect(JSON.stringify(root.root.findByProps({ testID: 'quote-validity' }).props.children)).toContain('5');
    await act(async () => {
      jest.advanceTimersByTime(6 * 60_000);
    });
    expect(root.root.findByProps({ testID: 'refresh-quote' })).toBeTruthy();
    jest.useRealTimers();
  });

  it('« Moto à ~N min » et le paiement en espèces sont visibles avant de commander', async () => {
    const { root } = await renderQuote();

    expect(texts(root)).toContain('Moto à ≈ 3 min');
    expect(texts(root)).toContain('Paiement en espèces au chauffeur');
  });

  it('personne à proximité : le client le sait avant de commander', async () => {
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'quote') return quoteResponse({ pickupEtaSeconds: null });
      throw new Error('unexpected');
    });
    const { root } = await renderQuote();

    expect(texts(root)).toContain('Aucune moto à proximité pour le moment');
    expect(root.root.findByProps({ testID: 'order-button' }).props.disabled).toBe(false);
  });

  describe('arrêts (L6-21)', () => {
    const STOP = { position: { latitude: 4.056, longitude: 9.76 }, label: 'vers Marché' };

    it('l’estimation est demandée avec les arrêts ; ils sont listés ; la commande porte leurs libellés', async () => {
      mockRequest.mockImplementation(async (name: string) => {
        if (name === 'quote') return quoteResponse({ stopCount: 1 });
        if (name === 'createRide') return { id: 'ride-1', state: 'requested', amount: 1200 };
        throw new Error(`unexpected call: ${name}`);
      });
      const { root } = await renderQuote({ stops: [STOP] });

      expect(mockRequest).toHaveBeenCalledWith(
        'quote',
        expect.objectContaining({ body: expect.objectContaining({ stops: [STOP.position] }) })
      );
      expect(texts(root)).toContain('Arrêt ');
      expect(root.root.findAllByProps({ testID: 'quote-stop-0' }).length).toBeGreaterThan(0);

      await act(async () => {
        root.root.findByProps({ testID: 'order-button' }).props.onPress();
      });
      expect(mockRequest).toHaveBeenCalledWith(
        'createRide',
        expect.objectContaining({ body: expect.objectContaining({ stopLabels: ['vers Marché'] }) })
      );
    });

    it('sans arrêt, ni `stops` dans l’estimation ni `stopLabels` dans la commande', async () => {
      mockRequest.mockImplementation(async (name: string) => {
        if (name === 'quote') return quoteResponse();
        if (name === 'createRide') return { id: 'ride-1', state: 'requested', amount: 1200 };
        throw new Error(`unexpected call: ${name}`);
      });
      const { root } = await renderQuote();
      expect(mockRequest.mock.calls[0][1].body).not.toHaveProperty('stops');
      await act(async () => {
        root.root.findByProps({ testID: 'order-button' }).props.onPress();
      });
      const createCall = mockRequest.mock.calls.find(([name]) => name === 'createRide');
      expect(createCall?.[1].body).not.toHaveProperty('stopLabels');
      expect(createCall?.[1].body).not.toHaveProperty('passenger');
    });

    it('transmet le passager uniquement à la commande et jamais au devis', async () => {
      const passenger = { name: 'Awa', phone: '+237690000001' };
      mockRequest.mockImplementation(async (name: string) => name === 'quote'
        ? quoteResponse() : { id: 'ride-1', state: 'requested', amount: 1200 });
      const { root } = await renderQuote({ passenger });
      expect(mockRequest.mock.calls[0][1].body).not.toHaveProperty('passenger');
      await act(async () => { root.root.findByProps({ testID: 'order-button' }).props.onPress(); });
      expect(mockRequest.mock.calls.find(([name]) => name === 'createRide')?.[1].body.passenger).toEqual(passenger);
    });
  });

  // 10 décembre (maître d'ouvrage) : plus de champ « repère » sur l'estimation -- la discussion et
  // l'appel avec le chauffeur, à venir, porteront ces précisions.
  describe('commande sans repère (10 décembre)', () => {
    function mockOrderFlow() {
      mockRequest.mockImplementation(async (name: string) => {
        if (name === 'quote') return quoteResponse();
        if (name === 'createRide') return { id: 'ride-1', state: 'requested', amount: 1200 };
        throw new Error(`unexpected call: ${name}`);
      });
    }

    it('aucun champ « Un repère pour le chauffeur » : la commande part sans `pickupNote`', async () => {
      mockOrderFlow();
      const { root } = await renderQuote();

      expect(root.root.findAll((node) => node.props.testID === 'pickup-note-input')).toHaveLength(0);
      expect(texts(root)).not.toContain('Un repère pour le chauffeur');
      await act(async () => {
        root.root.findByProps({ testID: 'order-button' }).props.onPress();
      });
      expect(mockRequest).toHaveBeenCalledWith(
        'createRide',
        expect.objectContaining({
          body: { quoteId: quoteResponse().quoteId, pickupLabel: ORIGIN.label, dropoffLabel: DESTINATION.label },
        })
      );
    });

    it('les libellés affichés du départ et de l’arrivée partent avec la commande (historique, facture)', async () => {
      mockOrderFlow();
      const { root } = await renderQuote();
      await act(async () => {
        root.root.findByProps({ testID: 'order-button' }).props.onPress();
      });
      const call = mockRequest.mock.calls.find(([name]) => name === 'createRide');
      expect(call?.[1].body).toMatchObject({ pickupLabel: 'vers Akwa, Douala', dropoffLabel: 'vers Bonapriso, Douala' });
    });
  });

  it('une estimation en échec (ROUTE_UNAVAILABLE) affiche un message et un bouton de réessai', async () => {
    mockRequest.mockImplementation(async (name: string) => {
      if (name === 'quote') throw new ApiError('ROUTE_UNAVAILABLE', "Impossible de calculer l'itinéraire pour le moment. Réessayez.", 503);
      throw new Error('unexpected');
    });

    const { root } = await renderQuote();

    expect(root.root.findByProps({ testID: 'retry-quote' })).toBeTruthy();
    expect(texts(root)).toContain("Impossible de calculer l'itinéraire pour le moment. Réessayez.");
  });

  describe('commande -- le chauffeur est choisi par le serveur, jamais par le client', () => {
    it("aucun chauffeur n'est proposé au choix : un seul bouton « Commander »", async () => {
      const { root } = await renderQuote();
      const choosable = root.root.findAll(
        (node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('driver-card')
      );
      expect(choosable).toHaveLength(0);
      expect(root.root.findByProps({ testID: 'order-button' })).toBeTruthy();
    });

    it("« Commander » crée la course puis remplace la pile par l'attente, où la recherche démarre (L6-00)", async () => {
      mockRequest.mockImplementation(async (name: string) => {
        if (name === 'quote') return quoteResponse();
        if (name === 'createRide') return { id: 'ride-1', state: 'requested', amount: 1200 };
        throw new Error(`unexpected call: ${name}`);
      });
      const { root, navigation } = await renderQuote();

      await act(async () => {
        root.root.findByProps({ testID: 'order-button' }).props.onPress();
      });

      expect(mockRequest).toHaveBeenCalledWith('createRide', expect.anything());
      expect(mockRequest).not.toHaveBeenCalledWith('dispatchRide', expect.anything());
      expect(navigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [
          {
            name: 'Waiting',
            params: expect.objectContaining({ rideId: 'ride-1', amount: 1200, origin: ORIGIN, destination: DESTINATION }),
          },
        ],
      });
    });

    it("tant que l'estimation n'est pas là, ou a expiré, on ne peut pas commander", async () => {
      jest.useFakeTimers();
      const { root } = await renderQuote();
      await act(async () => {
        jest.advanceTimersByTime(6 * 60_000);
      });
      expect(root.root.findByProps({ testID: 'order-button' }).props.disabled).toBe(true);
      jest.useRealTimers();
    });

    it('L6-16 -- hors connexion, la commande échoue avec une explication précise, jamais mise en file', async () => {
      mockRequest.mockImplementation(async (name: string) => {
        if (name === 'quote') return quoteResponse();
        throw new TypeError('Network request failed');
      });
      const { root } = await renderQuote();
      await act(async () => {
        setConnectionState('offline');
      });

      await act(async () => {
        root.root.findByProps({ testID: 'order-button' }).props.onPress();
      });

      expect(texts(root)).toContain('Hors connexion');
    });
  });

});

// 10 décembre (sur le modèle de Yango) : l'estimation est aussi l'écran du trajet -- la carte et
// l'itinéraire en haut, les points touchables pour les changer sur place.
describe('l’écran du trajet (10 décembre)', () => {
  const STOP = { position: { latitude: 4.056, longitude: 9.76 }, label: 'vers Marché' };

  it('la carte montre le départ, les arrêts et l’arrivée, et l’itinéraire qui les relie', async () => {
    const line = [ORIGIN.position, STOP.position, DESTINATION.position];
    mockFetchRoute.mockResolvedValue({ points: line, distanceMeters: 4200, durationSeconds: 600 });

    await renderQuote({ stops: [STOP] });

    expect(mockFetchRoute).toHaveBeenCalledWith(ORIGIN.position, DESTINATION.position, [STOP.position]);
    expect(capturedMarkers.map((marker) => marker.kind)).toEqual(['pickup', 'stop', 'dropoff']);
    expect(capturedRoute?.points).toEqual(line);
  });

  it('sans itinéraire (routage indisponible), la carte garde les points, sans tracé inventé', async () => {
    await renderQuote();

    expect(capturedMarkers.map((marker) => marker.kind)).toEqual(['pickup', 'dropoff']);
    expect(capturedRoute).toBeUndefined();
  });

  it.each([
    ['quote-departure', 'departure'],
    ['quote-arrival', 'arrival'],
  ] as const)('toucher « %s » rouvre « Votre trajet » sur ce point, les autres déjà connus', async (testID, focus) => {
    const { root, navigation } = await renderQuote({ stops: [STOP] });

    await act(async () => {
      root.root.findByProps({ testID }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Trip', { origin: ORIGIN, destination: DESTINATION, stops: [STOP], focus });
  });

  it('« + Arrêt » ouvre « Votre trajet » sur un nouvel arrêt, après les existants', async () => {
    const { root, navigation } = await renderQuote({ stops: [STOP] });

    await act(async () => {
      root.root.findByProps({ testID: 'add-stop' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Trip', { origin: ORIGIN, destination: DESTINATION, stops: [STOP], focus: 'stop-1' });
  });

  it('un arrêt se retire et se réordonne sur place', async () => {
    const OTHER = { position: { latitude: 4.058, longitude: 9.77 }, label: 'vers Gare' };
    const { root, navigation } = await renderQuote({ stops: [STOP, OTHER] });

    await act(async () => {
      root.root.findByProps({ testID: 'stop-down-0' }).props.onPress();
    });
    expect(navigation.setParams).toHaveBeenLastCalledWith({ stops: [OTHER, STOP] });

    await act(async () => {
      root.root.findByProps({ testID: 'stop-remove-1' }).props.onPress();
    });
    expect(navigation.setParams).toHaveBeenLastCalledWith({ stops: [STOP] });
  });

  it('de nouveaux points (retour de « Votre trajet ») refont l’estimation et l’itinéraire', async () => {
    const navigation = fakeNavigation();
    const { root } = await renderQuote({}, navigation);
    expect(mockRequest).toHaveBeenCalledTimes(1);

    const moved = { position: { latitude: 4.07, longitude: 9.74 }, label: 'vers Deïdo' };
    await act(async () => {
      root.update(
        // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
        <QuoteScreen navigation={navigation} route={{ key: 'Quote', name: 'Quote', params: { origin: moved, destination: DESTINATION } }} />
      );
    });

    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(mockRequest).toHaveBeenLastCalledWith(
      'quote',
      expect.objectContaining({ body: expect.objectContaining({ origin: moved.position }) })
    );
    expect(mockFetchRoute).toHaveBeenLastCalledWith(moved.position, DESTINATION.position, []);
  });
});
