import React from 'react';
import { PassengerSelector } from '../../components/PassengerSheet';
import { Alert, NativeModules, PanResponder, Text, type PanResponderCallbacks } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { http } from '@babana/contracts';
import { ApiError } from '@babana/api-client';

const mockRequest = jest.fn();
let mockUser: { id: number } | null = null;
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
  authClient: { getUser: () => mockUser },
}));

// THIRD-PARTY : les proches enregistrés, sans stockage sécurisé réel.
const mockLoadRelatives = jest.fn();
const mockStoreRelatives = jest.fn();
jest.mock('../../relativeStore', () => ({
  loadRelatives: (key: string) => mockLoadRelatives(key),
  storeRelatives: (...args: unknown[]) => mockStoreRelatives(...args),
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
let capturedBottomInset: number | undefined;
const mockFetchRoute = jest.fn();
jest.mock('@babana/maps', () => {
  const { View } = jest.requireActual('react-native');
  return {
    MapView: (props: { markers?: { id: string; kind: string }[]; route?: { points: unknown[] }; bottomInset?: number }) => {
      capturedMarkers = props.markers ?? [];
      capturedRoute = props.route;
      capturedBottomInset = props.bottomInset;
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

async function renderSelector({ passenger, withOrigin = true }: { passenger?: { name: string; phone: string }; withOrigin?: boolean } = {}) {
  const navigation = fakeNavigation();
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<PassengerSelector origin={withOrigin ? ORIGIN : undefined} value={passenger}
      onChange={(next, origin) => navigation.setParams({ passenger: next, ...(origin ? { origin } : {}) })} />);
  });
  renderedRoots.push(root);
  return { root, navigation };
}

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
  // 10 décembre : « Commander » se touchait sans défiler, entre le montant et le détail. Depuis le
  // 27 décembre (THIRD-PARTY), il est dans la barre fixe du bas -- toujours à portée, sans défiler ;
  // le montant reste au-dessus du détail.
  it('le montant au-dessus du détail décomposé, « Commander » dans la barre fixe sous les deux', async () => {
    const { root } = await renderQuote();

    const order = testIDsInOrder(root);
    expect(order.indexOf('quote-amount')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('quote-amount')).toBeLessThan(order.indexOf('fare-breakdown'));
    expect(order.indexOf('fare-breakdown')).toBeLessThan(order.indexOf('order-bar'));
    expect(order.indexOf('order-bar')).toBeLessThan(order.indexOf('order-button'));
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

// 10 décembre : l'estimation est aussi l'écran du trajet -- la carte et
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

// THIRD-PARTY (27 décembre, spécification amoa/specs/THIRD-PARTY-course-pour-un-tiers.md) : « Commander » dans une barre fixe, le passager choisi dans un panneau sur cet écran.
describe('THIRD-PARTY — barre fixe et panneau « Commander pour »', () => {
  const AWA = { name: 'Awa', phone: '+237690000001' };

  function byTestID(root: ReactTestRenderer, testID: string) {
    return root.root.findByProps({ testID });
  }
  function allByTestID(root: ReactTestRenderer, testID: string) {
    return root.root.findAll((node) => node.props.testID === testID && typeof node.type !== 'string');
  }
  function screenText(root: ReactTestRenderer): string {
    return root.root.findAllByType(Text).map((node) => [node.props.children].flat().join('')).join(' | ');
  }
  async function press(root: ReactTestRenderer, testID: string) {
    await act(async () => {
      byTestID(root, testID).props.onPress();
    });
  }
  // Hors de la feuille (27 décembre, `SlidingSheet`) : ni dans ce qui défile, ni dans ce qui glisse.
  function orderIsOutsideScroll(root: ReactTestRenderer): boolean {
    const sheet = root.root.find((node) => node.props.testID === 'quote-sheet' && typeof node.props.onLayout === 'function');
    return sheet.findAll((node) => node.props.testID === 'order-button').length === 0
      && allByTestID(root, 'order-button').length > 0;
  }

  beforeEach(() => {
    mockUser = null;
    mockLoadRelatives.mockReset();
    mockStoreRelatives.mockReset();
    mockRequest.mockImplementation(async (name: string) => name === 'quote'
      ? quoteResponse() : { id: 'ride-1', state: 'requested', amount: 1200 });
  });

  it('critère 4 : Commander est dans la barre, hors de la zone qui défile, dans chaque état', async () => {
    // Pendant le chargement.
    let resolveQuote!: (value: http.QuoteResponse) => void;
    mockRequest.mockImplementationOnce(() => new Promise((resolve) => { resolveQuote = resolve; }));
    const { root, navigation } = await renderQuote();
    expect(allByTestID(root, 'quote-loading').length).toBeGreaterThan(0);
    expect(orderIsOutsideScroll(root)).toBe(true);
    // Estimation reçue.
    await act(async () => { resolveQuote(quoteResponse()); });
    expect(orderIsOutsideScroll(root)).toBe(true);
    // Avec un passager et des arrêts.
    await act(async () => {
      root.update(
        // @ts-expect-error -- fausse navigation minimale
        <QuoteScreen navigation={navigation} route={{ key: 'Quote', name: 'Quote', params: { origin: ORIGIN, destination: DESTINATION, passenger: AWA, stops: [ORIGIN] } }} />
      );
    });
    expect(orderIsOutsideScroll(root)).toBe(true);
  });

  it('critère 4 : après une erreur d’estimation, Commander reste dans la barre', async () => {
    mockRequest.mockRejectedValueOnce(new Error('network'));
    const { root } = await renderQuote();
    expect(allByTestID(root, 'retry-quote').length).toBeGreaterThan(0);
    expect(orderIsOutsideScroll(root)).toBe(true);
  });

  it('critère 4 : à l’expiration, Commander reste dans la barre', async () => {
    jest.useFakeTimers();
    try {
      const { root } = await renderQuote();
      await act(async () => {
        jest.advanceTimersByTime(6 * 60_000);
      });
      expect(allByTestID(root, 'refresh-quote').length).toBeGreaterThan(0);
      expect(orderIsOutsideScroll(root)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('critère 5 : le bouton ouvre le panneau ; le fond et la flèche le referment sans rien changer', async () => {
    const { root, navigation } = await renderSelector();
    expect(allByTestID(root, 'passenger-self')).toHaveLength(0);
    await press(root, 'passenger-other');
    expect(screenText(root)).toContain('Commander pour');
    expect(screenText(root)).toContain('Moi-même');
    expect(allByTestID(root, 'passenger-phone')).toHaveLength(0);
    await press(root, 'passenger-backdrop');
    expect(root.root.findAll((n) => n.props.testID === 'passenger-sheet')).toHaveLength(0);
    await press(root, 'passenger-other');
    await press(root, 'passenger-close');
    expect(root.root.findAll((n) => n.props.testID === 'passenger-sheet')).toHaveLength(0);
    expect(navigation.setParams).not.toHaveBeenCalled();
  });

  it('critère 6 : Contacts remplit nom et numéro sans valider', async () => {
    NativeModules.PassengerContacts = { pick: async () => ({ name: 'Awa', phone: '690 000 001' }) };
    try {
      const { root, navigation } = await renderSelector();
      await press(root, 'passenger-other');
      await press(root, 'passenger-manual');
      await press(root, 'passenger-contact');
      expect(byTestID(root, 'passenger-name').props.value).toBe('Awa');
      expect(byTestID(root, 'passenger-phone').props.value).toBe('690 000 001');
      expect(navigation.setParams).not.toHaveBeenCalled();
      expect(allByTestID(root, 'passenger-sheet').length).toBeGreaterThan(0);
    } finally {
      delete NativeModules.PassengerContacts;
    }
  });

  it('critère 6 : un refus du sélecteur laisse la saisie manuelle disponible', async () => {
    NativeModules.PassengerContacts = { pick: async () => { throw new Error('denied'); } };
    try {
      const { root } = await renderSelector();
      await press(root, 'passenger-other');
      await press(root, 'passenger-contacts');
      expect(screenText(root)).toContain('Contact indisponible');
      expect(byTestID(root, 'passenger-name').props.editable).not.toBe(false);
    } finally {
      delete NativeModules.PassengerContacts;
    }
  });

  it('sans sélecteur natif (export web), pas de bouton Contacts', async () => {
    const { root } = await renderSelector();
    await press(root, 'passenger-other');
    await press(root, 'passenger-contacts');
    expect(byTestID(root, 'passenger-phone')).toBeTruthy();
    expect(root.root.findAll((n) => n.props.testID === 'passenger-contact')).toHaveLength(0);
  });

  it('critère 7 : numéro incomplet refusé', async () => {
    const { root, navigation } = await renderSelector();
    await press(root, 'passenger-other');
    await press(root, 'passenger-manual');
    act(() => byTestID(root, 'passenger-name').props.onChangeText('Awa'));
    act(() => byTestID(root, 'passenger-phone').props.onChangeText('69000'));
    await press(root, 'passenger-next');
    expect(screenText(root)).toContain('Vérifiez le nom et le numéro camerounais de 9 chiffres.');
    expect(navigation.setParams).not.toHaveBeenCalled();
  });

  it('critères 8 et 11 : Valider referme le panneau, garde l’écran et ne redemande pas d’estimation', async () => {
    const { root, navigation } = await renderSelector();
    const quotesBefore = mockRequest.mock.calls.filter(([name]) => name === 'quote').length;
    await press(root, 'passenger-other');
    await press(root, 'passenger-manual');
    act(() => byTestID(root, 'passenger-name').props.onChangeText('Awa'));
    act(() => byTestID(root, 'passenger-phone').props.onChangeText('690 000 001'));
    await press(root, 'passenger-next');
    expect(navigation.setParams).toHaveBeenCalledWith({ passenger: AWA });
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(root.root.findAll((n) => n.props.testID === 'passenger-sheet')).toHaveLength(0);
    expect(mockRequest.mock.calls.filter(([name]) => name === 'quote')).toHaveLength(quotesBefore);
  });

  it('critère 8 : le sélecteur compact et la mention de paiement du passager', async () => {
    const { root } = await renderQuote({ passenger: AWA });
    expect(screenText(root)).toContain('Awa');
    expect(byTestID(root, 'quote-payment').props.children).toBe('Le passager paie le chauffeur en espèces');
    expect(allByTestID(root, 'passenger-other')).toHaveLength(0);
  });

  it('critère 9 : toucher un proche enregistré le choisit et referme le panneau', async () => {
    mockUser = { id: 7 };
    mockLoadRelatives.mockResolvedValue([AWA, { name: 'Ben', phone: '+237690000002' }]);
    const { root, navigation } = await renderSelector();
    await press(root, 'passenger-other');
    expect(mockLoadRelatives).toHaveBeenCalledWith('babana.passengers.7');
    expect(screenText(root)).not.toContain('Ben');
    await press(root, 'passenger-directory');
    await press(root, 'passenger-relative-1');
    expect(navigation.setParams).toHaveBeenCalledWith({ passenger: { name: 'Ben', phone: '+237690000002' } });
    expect(root.root.findAll((n) => n.props.testID === 'passenger-sheet')).toHaveLength(0);
  });

  it('critères 10 et 11 : le menu revient à une course pour soi, sans nouvelle estimation', async () => {
    const { root, navigation } = await renderSelector({ passenger: AWA });
    const quotesBefore = mockRequest.mock.calls.filter(([name]) => name === 'quote').length;
    await press(root, 'passenger-other');
    await press(root, 'passenger-self');
    expect(navigation.setParams).toHaveBeenCalledWith({ passenger: undefined });
    expect(mockRequest.mock.calls.filter(([name]) => name === 'quote')).toHaveLength(quotesBefore);
  });
  it('confirme Déborah sans adresse et ne stocke que son nom et son numéro', async () => {
    mockUser = { id: 7 };
    mockLoadRelatives.mockResolvedValue([]);
    const { root, navigation } = await renderSelector({ withOrigin: false });
    await press(root, 'passenger-other');
    await press(root, 'passenger-manual');
    act(() => byTestID(root, 'passenger-name').props.onChangeText('Déborah'));
    act(() => byTestID(root, 'passenger-phone').props.onChangeText('690 000 001'));
    act(() => byTestID(root, 'passenger-save').props.onValueChange(true));
    expect(allByTestID(root, 'address-place')).toHaveLength(0);
    expect(allByTestID(root, 'address-label')).toHaveLength(0);
    await press(root, 'passenger-next');
    const passenger = { name: 'Déborah', phone: AWA.phone };
    expect(mockStoreRelatives).toHaveBeenCalledWith('babana.passengers.7', [passenger]);
    expect(navigation.setParams).toHaveBeenCalledWith({ passenger });
    expect(allByTestID(root, 'passenger-sheet')).toHaveLength(0);
  });

  it('enregistre seulement après accord et confirmation, sans transmettre la fiche locale', async () => {
    mockUser = { id: 7 };
    mockLoadRelatives.mockResolvedValue([]);
    const { root, navigation } = await renderSelector();
    await press(root, 'passenger-other');
    await press(root, 'passenger-manual');
    act(() => byTestID(root, 'passenger-phone').props.onChangeText('690000001'));
    act(() => byTestID(root, 'passenger-save').props.onValueChange(true));
    expect(allByTestID(root, 'address-label')).toHaveLength(0);
    expect(allByTestID(root, 'address-place')).toHaveLength(0);
    expect(mockStoreRelatives).not.toHaveBeenCalled();
    await press(root, 'passenger-next');
    expect(mockStoreRelatives).toHaveBeenCalledWith('babana.passengers.7', [
      { name: '', phone: AWA.phone },
    ]);
    expect(navigation.setParams).toHaveBeenCalledWith({ passenger: { name: '', phone: AWA.phone } });
    const order = await renderQuote({ passenger: { name: '', phone: AWA.phone } });
    expect(screenText(order.root)).not.toContain(AWA.phone);
    await press(order.root, 'order-button');
    expect(mockRequest.mock.calls.find(([name]) => name === 'createRide')?.[1].body.passenger)
      .toEqual({ name: 'Passager', phone: AWA.phone });
  });

  it('une lecture terminée après le changement de compte ne révèle aucune fiche', async () => {
    mockUser = { id: 7 };
    let resolve!: (items: Array<typeof AWA>) => void;
    mockLoadRelatives.mockImplementation(() => new Promise((done) => { resolve = done; }));
    const { root } = await renderSelector();
    await press(root, 'passenger-other');
    mockUser = { id: 8 };
    await act(async () => { resolve([AWA]); });
    await press(root, 'passenger-directory');
    expect(screenText(root)).not.toContain(AWA.phone);
    expect(allByTestID(root, 'passenger-relative-0')).toHaveLength(0);
  });

  it('choix direct du numéro renvoyé par Android, sans enregistrement', async () => {
    NativeModules.PassengerContacts = { pick: async () => ({ name: 'Awa', phone: '690 000 001' }) };
    try {
      const { root, navigation } = await renderSelector();
      await press(root, 'passenger-other');
      await press(root, 'passenger-contacts');
      expect(navigation.setParams).not.toHaveBeenCalled();
      expect(byTestID(root, 'passenger-name').props.value).toBe('Awa');
      expect(byTestID(root, 'passenger-phone').props.value).toBe('690 000 001');
      expect(byTestID(root, 'passenger-save').props.value).toBe(false);
      act(() => byTestID(root, 'passenger-name').props.onChangeText('Ada'));
      await press(root, 'passenger-next');
      expect(navigation.setParams).toHaveBeenCalledWith({ passenger: { ...AWA, name: 'Ada' } });
      expect(mockStoreRelatives).not.toHaveBeenCalled();
    } finally { delete NativeModules.PassengerContacts; }
  });

  it('annulation du répertoire natif, saisie sans nom puis confirmation', async () => {
    NativeModules.PassengerContacts = { pick: async () => null };
    try {
      const { root, navigation } = await renderSelector();
      await press(root, 'passenger-other');
      await press(root, 'passenger-contacts');
      expect(byTestID(root, 'passenger-save').props.value).toBe(false);
      act(() => byTestID(root, 'passenger-phone').props.onChangeText('690000001'));
      await press(root, 'passenger-next');
      expect(navigation.setParams).toHaveBeenCalledWith({ passenger: { ...AWA, name: '' } });
    } finally { delete NativeModules.PassengerContacts; }
  });

  it.each(['keep-pickup', 'use-pickup'])('recherche et choix explicite du départ %s', async (choice) => {
    mockUser = { id: 7 };
    mockLoadRelatives.mockResolvedValue([AWA, { ...AWA, phone: '+237690000002', label: 'Maison', pickup: DESTINATION }]);
    const { root, navigation } = await renderSelector();
    await press(root, 'passenger-other');
    await press(root, 'passenger-directory');
    act(() => byTestID(root, 'directory-search').props.onChangeText('maison'));
    await press(root, 'passenger-relative-0');
    expect(navigation.setParams).not.toHaveBeenCalled();
    await press(root, choice);
    expect(navigation.setParams).toHaveBeenCalledWith({
      passenger: { ...AWA, phone: '+237690000002' }, ...(choice === 'use-pickup' ? { origin: DESTINATION } : {}),
    });
  });

  it('ajoute, modifie et supprime une fiche sans toucher aux anciens proches', async () => {
    mockUser = { id: 7 };
    mockLoadRelatives.mockResolvedValue([AWA]);
    const { root } = await renderSelector();
    await press(root, 'passenger-other');
    await press(root, 'passenger-directory');
    await press(root, 'directory-add');
    act(() => byTestID(root, 'passenger-phone').props.onChangeText('690000002'));
    await press(root, 'passenger-next');
    expect(mockStoreRelatives).toHaveBeenCalledWith('babana.passengers.7', [AWA, expect.objectContaining({ pickup: ORIGIN })]);
    await press(root, 'edit-1');
    act(() => byTestID(root, 'address-label').props.onChangeText('Bureau'));
    await press(root, 'passenger-next');
    expect(screenText(root)).toContain('Bureau');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.[1]?.onPress?.());
    try { await press(root, 'delete-1'); } finally { alert.mockRestore(); }
    expect(mockStoreRelatives).toHaveBeenLastCalledWith('babana.passengers.7', [AWA]);
  });
});

// THIRD-PARTY (27 décembre) : les panneaux se font glisser. Le geste lui-même (PanResponder) est
// remplacé par sa configuration, posée sur la vue qui la porte : le test relâche un doigt fictif.
describe('THIRD-PARTY — panneaux glissés du doigt', () => {
  type Gesture = { dx: number; dy: number; vy: number };
  let createSpy: jest.SpyInstance;

  beforeEach(() => {
    mockUser = null;
    mockRequest.mockImplementation(async (name: string) => name === 'quote'
      ? quoteResponse() : { id: 'ride-1', state: 'requested', amount: 1200 });
    createSpy = jest.spyOn(PanResponder, 'create').mockImplementation(
      (config: PanResponderCallbacks) => ({ panHandlers: { testGesture: config } }) as unknown as ReturnType<typeof PanResponder.create>
    );
  });
  afterEach(() => createSpy.mockRestore());

  function gestureOf(root: ReactTestRenderer, testID: string): PanResponderCallbacks {
    return root.root.find((node) => node.props.testID === testID && node.props.testGesture).props.testGesture;
  }
  async function release(root: ReactTestRenderer, testID: string, { dx, dy, vy }: Gesture) {
    const config = gestureOf(root, testID);
    const state = { dx, dy, vx: 0, vy, moveX: 0, moveY: 0, x0: 0, y0: 0, dx0: 0, stateID: 1, numberActiveTouches: 0, _accountsForMovesUpTo: 0 };
    await act(async () => {
      // @ts-expect-error -- événement natif inutile ici, seul l'état du geste est lu
      config.onPanResponderGrant?.({}, state);
      // @ts-expect-error -- idem
      config.onPanResponderMove?.({}, state);
      // @ts-expect-error -- idem
      config.onPanResponderRelease?.({}, state);
    });
  }
  // 27 décembre : la feuille de commande se baisse pour voir le trajet (`SlidingSheet`, simulée) --
  // le départ, les arrêts et l'arrivée restent ; le prix glisse sous le bord.
  it('le trajet reste visible feuille baissée ; le prix et son détail sont dans ce qui glisse', async () => {
    const { root } = await renderQuote({ stops: [ORIGIN] });
    const body = root.root.find((n) => n.props.testID === 'quote-sheet-body' && n.props.importantForAccessibility !== undefined);
    for (const id of ['quote-departure', 'quote-stop-0', 'quote-arrival', 'add-stop']) {
      expect(body.findAll((n) => n.props.testID === id)).toHaveLength(0);
      expect(root.root.findAll((n) => n.props.testID === id).length).toBeGreaterThan(0);
    }
    expect(body.findAll((n) => n.props.testID === 'quote-amount').length).toBeGreaterThan(0);
    expect(body.findAll((n) => n.props.testID === 'fare-breakdown').length).toBeGreaterThan(0);
  });

  it('la carte cadre le trajet au-dessus de la feuille, baissée comme ouverte', async () => {
    const { root } = await renderQuote();
    const BottomSheet = jest.requireMock('@gorhom/bottom-sheet').default;
    const frame = root.root.find((n) => n.props.testID === 'quote-sheet' && typeof n.props.onLayout === 'function');
    await act(async () => frame.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 700 } } }));
    await act(async () => root.root.findByType(BottomSheet).props.onChange(1, 250));
    expect(capturedBottomInset).toBe(450);
    await act(async () => root.root.findByType(BottomSheet).props.onChange(0, 520));
    expect(capturedBottomInset).toBe(180);
  });

  it('une estimation expirée rouvre la feuille : « Réactualiser » ne reste pas sous le bord', async () => {
    const BottomSheet = jest.requireMock('@gorhom/bottom-sheet').default;
    const snap = jest.spyOn(BottomSheet.prototype, 'snapToIndex');
    jest.useFakeTimers();
    try {
      const { root } = await renderQuote();
      snap.mockClear();
      await act(async () => {
        // Simuler la reprise après échéance, puis le premier tick du compte à rebours.
        jest.setSystemTime(Date.now() + 6 * 60_000);
        jest.advanceTimersByTime(1000);
      });
      expect(root.root.findByProps({ testID: 'refresh-quote' })).toBeTruthy();
      // Passé l'échéance, la feuille simple (sans animation) a pris le relais dans ce test : elle est
      // ouverte d'office. Avant, la bibliothèque est rappelée à l'index ouvert.
      expect(snap.mock.calls.every(([index]) => index === 1)).toBe(true);
    } finally {
      jest.useRealTimers();
      snap.mockRestore();
    }
  });

  it('Commander reste dans la barre, hors de la feuille', async () => {
    const { root } = await renderQuote();
    const sheet = root.root.find((node) => node.props.testID === 'quote-sheet' && typeof node.props.onLayout === 'function');
    expect(sheet.findAll((node) => node.props.testID === 'order-button')).toHaveLength(0);
    expect(root.root.findAll((node) => node.props.testID === 'order-button').length).toBeGreaterThan(0);
  });

  it('« Qui monte sur la moto ? » se ferme tiré vers le bas, et revient d’un geste trop court', async () => {
    const { root, navigation } = await renderSelector();
    await act(async () => { root.root.findByProps({ testID: 'passenger-other' }).props.onPress(); });
    await release(root, 'passenger-sheet-handle', { dx: 0, dy: 20, vy: 0.1 });
    expect(root.root.findAll((node) => node.props.testID === 'passenger-sheet').length).toBeGreaterThan(0);
    await release(root, 'passenger-sheet-handle', { dx: 0, dy: 140, vy: 0.3 });
    expect(root.root.findAll((node) => node.props.testID === 'passenger-sheet')).toHaveLength(0);
    expect(navigation.setParams).not.toHaveBeenCalled();
  });
});
