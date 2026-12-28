import React from 'react';
import { NativeModules, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { LatLng, PlaceResult } from '@babana/maps';
import type { http } from '@babana/contracts';
import type { LocationResult } from '../../location.types';

let capturedOnRegionChange: ((point: LatLng) => void) | null = null;
let capturedMarkers: { id: string; kind: string; label?: string; inactive?: boolean; position?: LatLng }[] = [];
let capturedCenter: LatLng | null = null;
let capturedReveal: { key: string; points: LatLng[] } | undefined;
let capturedRecenterSignal: number | undefined;
const mockReverseGeocode = jest.fn<Promise<string | null>, [LatLng]>();
const mockSearchPlace = jest.fn<Promise<PlaceResult[]>, [string]>();

jest.mock('@babana/maps', () => {
  const { View } = jest.requireActual('react-native');
  return {
    MapView: (props: {
      center?: LatLng;
      onRegionChange?: (point: LatLng) => void;
      markers?: { id: string; kind: string; label?: string }[];
      reveal?: { key: string; points: LatLng[] };
      recenterSignal?: number;
    }) => {
      capturedOnRegionChange = props.onRegionChange ?? null;
      capturedRecenterSignal = props.recenterSignal;
      capturedReveal = props.reveal;
      capturedCenter = props.center ?? null;
      capturedMarkers = props.markers ?? [];
      return <View testID="mock-map" />;
    },
    reverseGeocode: (point: LatLng) => mockReverseGeocode(point),
    searchPlace: (query: string) => mockSearchPlace(query),
    MAP_MARKER_COLORS: { pickup: '#3E7BFA', dropoff: '#E5484D', stop: '#F59E0B', driver: '#1A9E5C', client: '#3E7BFA', reticle: '#6B7280' },
  };
});

const mockFetchRecentDestinations = jest.fn();
// 11 décembre : la dernière position gardée sur le téléphone (rouvrir au bon endroit).
const mockLoadLastPosition = jest.fn<Promise<LatLng | null>, []>();
const mockRememberPosition = jest.fn();
jest.mock('../../lastPosition', () => ({
  loadLastPosition: () => mockLoadLastPosition(),
  rememberPosition: (position: LatLng) => mockRememberPosition(position),
}));

jest.mock('../../recentDestinations', () => ({
  fetchRecentDestinations: () => mockFetchRecentDestinations(),
}));

// 20 décembre : les adresses enregistrées (FAVORITE-PLACES).
const mockFetchPlaces = jest.fn();
jest.mock('../../places', () => ({
  ...jest.requireActual('../../places'),
  fetchPlaces: () => mockFetchPlaces(),
}));

const mockGetCurrentPosition = jest.fn<Promise<LocationResult>, [{ userInitiated?: boolean; justEnabled?: boolean }?]>();
// 11 décembre : la localisation allumée hors de l'app (réglages rapides).
let mockLocationEnabled: (() => void) | null = null;
jest.mock('../../location', () => ({
  getCurrentPosition: (options?: { userInitiated?: boolean; justEnabled?: boolean }) => mockGetCurrentPosition(options),
  onLocationEnabled: (listener: () => void) => {
    mockLocationEnabled = listener;
    return () => {
      mockLocationEnabled = null;
    };
  },
}));

let realtimeListener: ((message: unknown) => void) | null = null;
let connectionStateListener: ((state: string) => void) | null = null;
const mockSend = jest.fn();
const mockEnsureConnected = jest.fn();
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
  realtimeClient: { send: (...args: unknown[]) => mockSend(...args) },
}));

import { HomeScreen } from '../HomeScreen';

const DOUALA = { latitude: 4.0511, longitude: 9.7679 };
const ELSEWHERE = { latitude: 4.07, longitude: 9.72 };
const CLIENT_GPS = { latitude: 4.06, longitude: 9.71 };

function driver(overrides: Partial<http.NearbyDriver> = {}): http.NearbyDriver {
  return {
    position: { latitude: 4.061, longitude: 9.711 },
    distanceMeters: 350,
    ...overrides,
  };
}

function emitNearbyDrivers(drivers: http.NearbyDriver[]) {
  realtimeListener?.({ type: 'nearby.drivers', id: 'm1', emittedAt: new Date().toISOString(), payload: { drivers } });
}

function emitSubscribeAck(
  payload: { accepted: true; broadcastIntervalMs?: number } | { accepted: false; retryAfterMs: number }
) {
  const resolved = payload.accepted ? { accepted: true as const, broadcastIntervalMs: payload.broadcastIntervalMs ?? 5000 } : payload;
  realtimeListener?.({ type: 'nearby.subscribe.ack', id: 'ack-1', emittedAt: new Date().toISOString(), payload: resolved });
}

function fakeNavigation() {
  return { navigate: jest.fn(), isFocused: () => true, addListener: jest.fn(() => jest.fn()) };
}

// Démontés dans afterEach ci-dessous -- sans ça, l'effet de L3-20 (StreamLivenessWatchdog,
// HomeScreen.tsx) reste actif indéfiniment après la fin de chaque test (aucun unmount() ne
// déclenche son nettoyage), et son minuteur réel de vérification finit par se déclencher pendant
// un test suivant, hors de tout act() -- constaté en écrivant cette tâche : le processus de test
// plantait (`window.dispatchEvent is not a function`) une fois la suite assez longue pour
// dépasser NEARBY_BROADCAST_EXPECTED_INTERVAL_MS.
const renderedRoots: ReactTestRenderer[] = [];

async function renderHome(navigation = fakeNavigation()): Promise<ReactTestRenderer> {
  const route = { key: 'Home', name: 'Home' as const, params: undefined };
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran (seul navigate() est utilisé)
    root = create(<HomeScreen navigation={navigation} route={route} />);
  });
  renderedRoots.push(root);
  return root;
}

function texts(root: ReactTestRenderer): string {
  return root.root
    .findAllByType(Text)
    .map((n) => JSON.stringify(n.props.children))
    .join(' ');
}

/** Laisse passer la localisation puis le géocodage inverse du départ. */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  capturedOnRegionChange = null;
  capturedReveal = undefined;
  realtimeListener = null;
  connectionStateListener = null;
  mockGetCurrentPosition.mockResolvedValue({ status: 'error', reason: 'position-unavailable' });
  mockReverseGeocode.mockResolvedValue(null);
  mockSearchPlace.mockResolvedValue([]);
  mockFetchRecentDestinations.mockResolvedValue([]);
  mockFetchPlaces.mockRejectedValue(new TypeError('Network request failed'));
  mockLocationEnabled = null;
  mockLoadLastPosition.mockResolvedValue(null);
});

afterEach(() => {
  // Déclenche le nettoyage des effets (dont StreamLivenessWatchdog.stop(), L3-20) avant le test
  // suivant -- voir le commentaire sur renderedRoots ci-dessus.
  act(() => {
    while (renderedRoots.length > 0) renderedRoots.pop()!.unmount();
  });
  jest.useRealTimers();
});

// Décision du 10 décembre (maître d'ouvrage, retours des testeurs) : l'accueil, c'est la carte, « Où allez-vous ? », les destinations récentes. Le départ est la position du
// téléphone ; départ et arrivée se désignent sur « Votre trajet » (TripScreen). La carte sous
// réticule de L6-06 n'est plus ici : elle est derrière le bouton « Carte » de « Votre trajet ».
describe('Sélecteur de bénéficiaire sur l’accueil', () => {
  it('attend la confirmation, masque le numéro et restaure le départ personnel', async () => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValue('Bonamoussadi, Douala');
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();
    const button = (testID: string) => root.root.findByProps({ testID });
    const tap = async (id: string) => { await act(async () => { await button(id).props.onPress(); }); };
    NativeModules.PassengerContacts = { pick: async () => ({ name: 'Ada', phone: '690000001' }) };
    try {
      await tap('passenger-other');
      expect(root.root.findAllByProps({ testID: 'passenger-self' })).toHaveLength(0);
      await tap('passenger-contacts');
      expect(button('passenger-other').props.accessibilityLabel).toContain('Moi-même');
      expect(button('passenger-name').props.value).toBe('Ada');
      await tap('passenger-next');
      expect(button('passenger-other').props.accessibilityLabel).toContain('Ada');
      expect(texts(root)).not.toContain('690000001');
      await tap('where-to');
      expect(navigation.navigate).toHaveBeenLastCalledWith('Trip', {
        passenger: { name: 'Ada', phone: '+237690000001' }, focus: 'departure',
      });
      await tap('passenger-other');
      await tap('passenger-self');
      await tap('where-to');
      expect(navigation.navigate).toHaveBeenLastCalledWith('Trip', {
        origin: { position: CLIENT_GPS, label: 'vers Bonamoussadi' }, focus: 'arrival',
      });
    } finally { delete NativeModules.PassengerContacts; }
  });
});

describe('HomeScreen (10 décembre)', () => {
  it('à l’ouverture, la position du téléphone est le départ : son épingle, « vers <repère> », la carte centrée dessus', async () => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValue('Bonamoussadi, Douala');

    const root = await renderHome();
    await settle();

    // Pas encore un geste du client : jamais les réglages du téléphone ouverts d'eux-mêmes.
    expect(mockGetCurrentPosition).toHaveBeenCalledWith({ userInitiated: false });
    expect(texts(root)).toContain('Départ : vers Bonamoussadi');
    expect(capturedCenter).toEqual(CLIENT_GPS);
    expect(capturedMarkers.filter((marker) => marker.kind === 'pickup')).toHaveLength(1);
  });

  it('plus de réticule ni de désignation par glissement sur l’accueil : la carte se regarde', async () => {
    const root = await renderHome();
    await settle();

    expect(root.root.findAllByProps({ testID: 'reticle' })).toHaveLength(0);
    expect(capturedOnRegionChange).toBeNull();
    expect(root.root.findAllByProps({ testID: 'next-button' })).toHaveLength(0);
  });

  it('« Où allez-vous ? » ouvre « Votre trajet » sur l’arrivée, le départ déjà rempli', async () => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValue('Bonamoussadi, Douala');
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();

    await act(async () => {
      root.root.findByProps({ testID: 'where-to' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Trip', {
      origin: { position: CLIENT_GPS, label: 'vers Bonamoussadi' },
      focus: 'arrival',
    });
  });

  it('sans position, « Où allez-vous ? » ouvre « Votre trajet » sur le départ à saisir', async () => {
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();

    await act(async () => {
      root.root.findByProps({ testID: 'where-to' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Trip', { focus: 'departure' });
  });

  it('le départ rappelé sous « Où allez-vous ? » se touche pour le changer', async () => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValue('Akwa');
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();

    await act(async () => {
      root.root.findByProps({ testID: 'departure-summary' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Trip', {
      origin: { position: CLIENT_GPS, label: 'vers Akwa' },
      focus: 'departure',
    });
  });

  // Doute L6-06 §2 : les causes ne produisent pas le même message ; dans tous les cas, deux issues.
  describe.each([
    ['permission-denied', 'L’accès à votre position est refusé.'],
    ['location-disabled', 'La localisation du téléphone est coupée.'],
    ['position-unavailable', 'Position indisponible pour le moment.'],
    ['timeout', 'La localisation prend du temps.'],
  ] as const)('position inconnue -- %s', (reason, expectedMessage) => {
    it(`« Nous ne savons pas où vous êtes », un message distinct (« ${expectedMessage} »), « Saisir une adresse » et « Activer »`, async () => {
      mockGetCurrentPosition.mockResolvedValue({ status: 'error', reason });

      const root = await renderHome();
      await settle();

      const card = root.root.findByProps({ testID: 'location-error' });
      const cardTexts = card.findAllByType(Text).map((n) => String(n.props.children)).join(' ');
      expect(cardTexts).toContain('Nous ne savons pas où vous êtes');
      expect(cardTexts).toContain(expectedMessage);
      expect(root.root.findAllByProps({ testID: 'type-address' }).length).toBeGreaterThan(0);
      expect(root.root.findAllByProps({ testID: 'enable-location' }).length).toBeGreaterThan(0);
      expect(texts(root)).toContain('Départ à préciser');
    });
  });

  it('« Saisir une adresse » ouvre « Votre trajet » sur le départ', async () => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'error', reason: 'location-disabled' });
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();

    await act(async () => {
      root.root.findByProps({ testID: 'type-address' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Trip', { focus: 'departure' });
  });

  it('« Activer » redemande la position sur un geste du client, et la carte « Nous ne savons pas » disparaît au succès', async () => {
    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'error', reason: 'location-disabled' });
    const root = await renderHome();
    await settle();
    expect(root.root.findByProps({ testID: 'location-error' })).toBeTruthy();

    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValueOnce('Bonamoussadi, Douala');
    await act(async () => {
      root.root.findByProps({ testID: 'enable-location' }).props.onPress();
    });
    await settle();

    // Un geste du client : la seule demande qui peut finir dans les réglages du téléphone.
    expect(mockGetCurrentPosition).toHaveBeenLastCalledWith({ userInitiated: true });
    expect(root.root.findAllByProps({ testID: 'location-error' })).toHaveLength(0);
    expect(texts(root)).toContain('Départ : vers Bonamoussadi');
  });

  // 11 décembre : rouvrir sur la dernière position, n'envoyer que du frais.
  it('réouverture : la carte sur la dernière position gardée, épingle grise -- jamais un départ ni un abonnement', async () => {
    const SAVED = { latitude: 4.0402, longitude: 9.6911 };
    mockLoadLastPosition.mockResolvedValue(SAVED);
    mockGetCurrentPosition.mockReturnValue(new Promise(() => undefined)); // le GPS cherche encore
    const root = await renderHome();
    await settle();

    expect(capturedCenter).toEqual(SAVED);
    expect(capturedMarkers.find((marker) => marker.kind === 'pickup')).toMatchObject({ position: SAVED, inactive: true });
    expect(texts(root)).toContain('Localisation…');
    expect(texts(root)).not.toContain('Départ :');
    const subscribed = mockSend.mock.calls.filter(([type]) => type === 'nearby.subscribe').map(([, payload]) => payload.position);
    expect(subscribed).not.toContainEqual(SAVED);
  });

  it('une position fraîche remplace la position gardée, épingle normale, et est gardée à son tour', async () => {
    mockLoadLastPosition.mockResolvedValue({ latitude: 4.0402, longitude: 9.6911 });
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    await renderHome();
    await settle();

    expect(capturedMarkers.find((marker) => marker.kind === 'pickup')).toMatchObject({ position: CLIENT_GPS });
    expect(capturedMarkers.find((marker) => marker.kind === 'pickup')?.inactive).toBeFalsy();
    expect(mockRememberPosition).toHaveBeenCalledWith(CLIENT_GPS);
  });

  it('la position gardée, lue après une position fraîche, ne ramène pas la carte en arrière', async () => {
    let resolveSaved: ((position: LatLng | null) => void) | null = null;
    mockLoadLastPosition.mockReturnValue(new Promise((resolve) => (resolveSaved = resolve)));
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockReturnValue(new Promise(() => undefined)); // le repère se cherche encore
    await renderHome();
    await settle();
    expect(capturedCenter).toEqual(CLIENT_GPS);

    await act(async () => {
      resolveSaved?.({ latitude: 4.0402, longitude: 9.6911 });
    });
    expect(capturedCenter).toEqual(CLIENT_GPS);
  });

  // 11 décembre : la localisation allumée depuis les réglages rapides restait ignorée (« coupée »
  // affiché 40 s après sur l'émulateur) -- personne ne redemandait la position.
  it('localisation allumée hors de l’app : la position est cherchée aussitôt, et le départ s’affiche', async () => {
    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'error', reason: 'location-disabled' });
    const root = await renderHome();
    await settle();
    expect(root.root.findByProps({ testID: 'location-error' })).toBeTruthy();

    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValueOnce('Bonamoussadi, Douala');
    await act(async () => {
      mockLocationEnabled?.();
    });
    await settle();

    // Aucun geste du client : jamais les réglages ; la localisation vient de s'allumer.
    expect(mockGetCurrentPosition).toHaveBeenLastCalledWith({ userInitiated: false, justEnabled: true });
    expect(root.root.findAllByProps({ testID: 'location-error' })).toHaveLength(0);
    expect(texts(root)).toContain('Départ : vers Bonamoussadi');
  });

  it('localisation allumée alors que le départ est connu : rien n’est redemandé', async () => {
    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'success', position: CLIENT_GPS });
    await renderHome();
    await settle();
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);

    await act(async () => {
      mockLocationEnabled?.();
    });
    await settle();
    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('« ma position » relance la localisation et ramène la carte sur le départ', async () => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    const root = await renderHome();
    await settle();
    const firstSignal = capturedRecenterSignal;

    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'success', position: ELSEWHERE });
    await act(async () => {
      root.root.findByProps({ testID: 'locate-me' }).props.onPress();
    });
    await settle();

    expect(mockGetCurrentPosition).toHaveBeenLastCalledWith({ userInitiated: true });
    expect(capturedCenter).toEqual(ELSEWHERE);
    expect(capturedRecenterSignal).not.toBe(firstSignal);
  });

  it('critère 3 : les chauffeurs se mettent à jour en direct, sans rechargement de l’écran', async () => {
    const root = await renderHome();
    expect(mockEnsureConnected).toHaveBeenCalled();
    expect(mockSend).toHaveBeenCalledWith('nearby.subscribe', expect.objectContaining({ position: DOUALA }));
    // 15 novembre : le rayon est celui du serveur, l'app n'en choisit plus.
    expect(mockSend.mock.calls.find(([type]) => type === 'nearby.subscribe')![1]).not.toHaveProperty('radiusMeters');

    await act(async () => {
      emitNearbyDrivers([driver({ position: { latitude: 4.061, longitude: 9.711 } })]);
    });
    expect(texts(root)).toContain('1 en ligne');

    await act(async () => {
      emitNearbyDrivers([driver({ position: { latitude: 4.061, longitude: 9.712 } }), driver({ position: { latitude: 4.061, longitude: 9.713 } })]);
    });
    expect(texts(root)).toContain('Motos disponibles');
    expect(texts(root)).toContain('2 en ligne');
  });

  // 25 octobre (maquette produit) : « Moto disponible » à gauche, pastille verte « N en ligne » à
  // droite -- plus la phrase « N chauffeur(s) disponible(s) à proximité ».
  it('le compte des motos proches : libellé à gauche, pastille verte « N en ligne » à droite', async () => {
    const root = await renderHome();
    await act(async () => {
      emitNearbyDrivers([driver()]);
    });

    const row = root.root.findByProps({ testID: 'nearby-count' });
    const rowTexts = row.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');
    expect(rowTexts).toContain('Moto disponible');
    expect(rowTexts).toContain('1 en ligne');
    expect(root.root.findAllByProps({ testID: 'nearby-online-dot' }).length).toBeGreaterThan(0);
    expect(texts(root)).not.toContain('à proximité');
  });

  it("les chauffeurs proches sont anonymes : des points sur la carte, ni nom ni carte à choisir", async () => {
    const root = await renderHome();

    await act(async () => {
      emitNearbyDrivers([driver({ position: { latitude: 4.061, longitude: 9.714 } }), driver({ position: { latitude: 4.061, longitude: 9.715 } })]);
    });

    const driverMarkers = capturedMarkers.filter((marker) => marker.kind === 'driver');
    expect(driverMarkers).toHaveLength(2);
    expect(driverMarkers.every((marker) => marker.label === undefined)).toBe(true);
    expect(new Set(driverMarkers.map((marker) => marker.id)).size).toBe(2); // un identifiant de marqueur distinct par point
    expect(root.root.findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('driver-card'))).toHaveLength(0);
  });

  // L3-20 (30 août) -- cause racine du silence de diffusion : la connexion reste `connected`
  // pendant que la diffusion périodique elle-même s'est tue, sans fermeture ni erreur. Ces deux
  // tests exercent StreamLivenessWatchdog depuis l'écran, avec de vrais minuteurs fictifs (pas
  // d'injection `now`/`wait` côté HomeScreen -- jest.useFakeTimers() pilote les vrais setInterval
  // /setTimeout du module).
  // 24 octobre : plus aucun bandeau de silence ni bouton « Réessayer » sur l'accueil (demande
  // produit). Le réabonnement automatique (L3-20) reste : c'est lui qui répare, sans rien afficher.
  it('L3-20 -- un silence de diffusion prolongé déclenche un réabonnement silencieux, sans jamais vider la liste déjà connue', async () => {
    jest.useFakeTimers();
    const root = await renderHome();
    await act(async () => {
      // D50 : la surveillance de silence ne démarre qu'à l'accusé, qui porte la cadence (5 s ici).
      emitSubscribeAck({ accepted: true, broadcastIntervalMs: 5000 });
      emitNearbyDrivers([driver({ position: { latitude: 4.061, longitude: 9.716 } })]);
    });
    expect(texts(root)).toContain('1 en ligne');
    mockSend.mockClear();

    // Aucun nearby.drivers pendant 3 x la cadence annoncée (5 s) : exactement le silence du
    // 30 août -- la diffusion périodique n'atteint plus la connexion, sans fermeture ni erreur.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
    });

    expect(texts(root)).not.toMatch(/non mise à jour/);
    expect(root.root.findAllByProps({ testID: 'nearby-stale' })).toHaveLength(0);
    // Le dernier chauffeur connu reste affiché.
    expect(texts(root)).toContain('1 en ligne');
    // Réabonnement automatique, sur la connexion existante -- pas une reconnexion.
    expect(mockSend).toHaveBeenCalledWith('nearby.subscribe', expect.objectContaining({ position: DOUALA }));
  });

  it('D50 -- le seuil de silence suit la cadence annoncée par le serveur, pas une constante locale', async () => {
    jest.useFakeTimers();
    await renderHome();
    await act(async () => {
      // Le serveur annonce une cadence de 8 s -> silence anormal seulement au-delà de 24 s.
      emitSubscribeAck({ accepted: true, broadcastIntervalMs: 8000 });
      emitNearbyDrivers([driver({ position: { latitude: 4.061, longitude: 9.718 } })]);
    });
    mockSend.mockClear();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
    });
    expect(mockSend).not.toHaveBeenCalledWith('nearby.subscribe', expect.anything());

    await act(async () => {
      await jest.advanceTimersByTimeAsync(12_000);
    });
    expect(mockSend).toHaveBeenCalledWith('nearby.subscribe', expect.anything());
  });

  it("une reconnexion (coupure réseau puis retour) réémet l'abonnement -- la liste ne se fige jamais", async () => {
    await renderHome();
    mockSend.mockClear();

    await act(async () => {
      connectionStateListener?.('connected');
    });

    expect(mockSend).toHaveBeenCalledWith('nearby.subscribe', expect.objectContaining({ position: DOUALA }));
  });

  it("aucun chauffeur à proximité : rien n'est affiché -- ni message, ni bouton « Réessayer »", async () => {
    const root = await renderHome();

    await act(async () => {
      emitNearbyDrivers([]);
    });

    expect(texts(root)).not.toContain('Aucun chauffeur');
    expect(root.root.findAllByProps({ testID: 'retry-nearby' })).toHaveLength(0);
    expect(root.root.findAllByProps({ testID: 'nearby-count' })).toHaveLength(0);
  });

  // 25 octobre (demande produit) : le rappel « c'est le point sur la carte qui fait foi » (doute
  // L6-06 §1) est retiré -- la carte reprend sa place. Le libellé reste préfixé « vers » quand il
  // vient du géocodage inverse : c'est lui qui dit encore que ce n'est qu'une approximation.
  it('le rappel « le point sur la carte fait foi » n’est plus affiché : la carte prend sa place', async () => {
    const root = await renderHome();

    expect(texts(root)).not.toContain('qui fait foi');
  });

  it("un accusé de réception refusé (limitation de débit) affiche un message distinct de « aucun chauffeur à proximité » (doute L6-06 §3)", async () => {
    const root = await renderHome();

    await act(async () => {
      emitSubscribeAck({ accepted: false, retryAfterMs: 4000 });
    });

    expect(texts(root)).toContain('Votre demande n’a pas été prise en compte, nouvelle tentative dans 4 s.');
    expect(texts(root)).not.toContain('Aucun chauffeur disponible pour l’instant.');
    expect(root.root.findByProps({ testID: 'subscribe-refused' })).toBeTruthy();
    expect(root.root.findAllByProps({ testID: 'retry-nearby' })).toHaveLength(0);
  });

  it('un abonnement refusé est réessayé automatiquement au délai annoncé par le serveur -- plus de bouton pour le faire', async () => {
    jest.useFakeTimers();
    await renderHome();
    await act(async () => {
      emitSubscribeAck({ accepted: false, retryAfterMs: 4000 });
    });
    mockSend.mockClear();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_900);
    });
    expect(mockSend).not.toHaveBeenCalledWith('nearby.subscribe', expect.anything());

    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });
    expect(mockSend).toHaveBeenCalledWith('nearby.subscribe', expect.objectContaining({ position: DOUALA }));
  });

  it('une liste de chauffeurs reçue après un refus efface le message de refus', async () => {
    const root = await renderHome();

    await act(async () => {
      emitSubscribeAck({ accepted: false, retryAfterMs: 4000 });
    });
    expect(root.root.findByProps({ testID: 'subscribe-refused' })).toBeTruthy();

    await act(async () => {
      emitNearbyDrivers([driver({ position: { latitude: 4.061, longitude: 9.719 } })]);
    });

    expect(root.root.findAllByProps({ testID: 'subscribe-refused' })).toHaveLength(0);
    expect(texts(root)).toContain('1 en ligne');
  });
});

describe('HomeScreen -- destinations récentes', () => {
  const RECENT = [
    { position: { latitude: 4.0622, longitude: 9.7108 }, label: 'vers Rond-point Deïdo' },
    { position: { latitude: 4.0476, longitude: 9.7059 }, label: 'vers Marché Sandaga' },
  ];

  it('les destinations récentes sont sur l’accueil, une ligne chacune, sans « vers »', async () => {
    mockFetchRecentDestinations.mockResolvedValue(RECENT);
    const root = await renderHome();
    await settle();

    expect(root.root.findByProps({ testID: 'recent-destinations' })).toBeTruthy();
    expect(texts(root)).toContain('Rond-point Deïdo');
    expect(texts(root)).toContain('Marché Sandaga');
    expect(texts(root)).not.toContain('vers Rond-point');
  });

  it('départ connu : une destination récente ouvre directement l’estimation -- un seul geste', async () => {
    mockFetchRecentDestinations.mockResolvedValue(RECENT);
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValue('Akwa');
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();

    await act(async () => {
      root.root.findByProps({ testID: 'recent-destination-0' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Quote', {
      origin: { position: CLIENT_GPS, label: 'vers Akwa' },
      destination: RECENT[0],
    });
  });

  it('départ inconnu : la destination récente ouvre « Votre trajet » sur le départ, l’arrivée déjà remplie', async () => {
    mockFetchRecentDestinations.mockResolvedValue(RECENT);
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();

    await act(async () => {
      root.root.findByProps({ testID: 'recent-destination-1' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Trip', { destination: RECENT[1], focus: 'departure' });
  });
});

describe('HomeScreen -- adresses enregistrées (20 décembre)', () => {
  const HOME_PLACE = { id: 7, kind: 'home', name: 'Maison', label: 'Bonamoussadi', latitude: 4.0921, longitude: 9.7455, landmark: 'Portail bleu' };
  const MARKET = { id: 9, kind: 'other', name: 'Marché', label: 'Marché Central', latitude: 4.05, longitude: 9.7, landmark: null };

  it('Maison et les lieux nommés en pastilles ; Travail manquant propose de l’ajouter', async () => {
    mockFetchPlaces.mockResolvedValue([HOME_PLACE, MARKET]);
    const root = await renderHome();
    await settle();
    expect(texts(root)).toContain('Maison');
    expect(texts(root)).toContain('Marché');
    expect(texts(root)).toContain('Ajouter Travail');
    expect(root.root.findAll((n) => n.props.testID === 'favorite-add-home')).toHaveLength(0);
  });

  it('départ connu : Maison ouvre directement l’estimation vers son lieu', async () => {
    mockFetchPlaces.mockResolvedValue([HOME_PLACE]);
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValue('Akwa');
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();
    await act(async () => {
      root.root.findByProps({ testID: 'favorite-place-7' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Quote', {
      origin: { position: CLIENT_GPS, label: 'vers Akwa' },
      destination: { position: { latitude: 4.0921, longitude: 9.7455 }, label: 'Bonamoussadi' },
    });
  });

  it('« Ajouter Travail » ouvre l’adresse à enregistrer, sur la carte de l’accueil', async () => {
    mockFetchPlaces.mockResolvedValue([]);
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();
    await act(async () => {
      root.root.findByProps({ testID: 'favorite-add-work' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('EditPlace', { kind: 'work', center: { latitude: 4.0511, longitude: 9.7679 } });
  });

  it('hors connexion : aucune pastille ; au retour sur l’accueil, les adresses sont relues', async () => {
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();
    expect(root.root.findAll((n) => n.props.testID === 'favorite-places')).toHaveLength(0);
    mockFetchPlaces.mockResolvedValue([HOME_PLACE]);
    const focusListeners = (navigation.addListener.mock.calls as unknown as [string, () => void][]).filter(([event]) => event === 'focus');
    await act(async () => {
      for (const [, listener] of focusListeners) listener();
    });
    await settle();
    expect(root.root.findAll((n) => n.props.testID === 'favorite-place-7').length).toBeGreaterThan(0);
  });
});

// 27 décembre : la feuille de l'accueil se baisse pour la carte ; « Où allez-vous ? » reste visible.
describe('HomeScreen -- feuille qu’on baisse (27 décembre)', () => {
  it('« Où allez-vous ? » est dans le haut gardé ; le départ et les adresses, dans ce qui se replie', async () => {
    const root = await renderHome();
    await settle();
    const body = root.root.find((n) => n.props.testID === 'home-sheet-body' && n.props.importantForAccessibility !== undefined);
    expect(body.findAll((n) => n.props.testID === 'where-to')).toHaveLength(0);
    expect(root.root.findAll((n) => n.props.testID === 'where-to').length).toBeGreaterThan(0);
    expect(body.findAll((n) => n.props.testID === 'departure-summary').length).toBeGreaterThan(0);
  });
});

// THIRD-PARTY (27 décembre, critères 1 à 3) : GPS indisponible, le départ par défaut est Maison.
describe('HomeScreen -- Maison, départ par défaut sans GPS (27 décembre)', () => {
  const HOME_PLACE = { id: 7, kind: 'home', name: 'Maison', label: 'Bonamoussadi', latitude: 4.0921, longitude: 9.7455, landmark: null };
  const HOME_POINT = { position: { latitude: 4.0921, longitude: 9.7455 }, label: 'Bonamoussadi' };
  const RECENT = [{ position: { latitude: 4.0622, longitude: 9.7108 }, label: 'vers Rond-point Deïdo' }];

  it('critère 1 : GPS en erreur, le départ est Maison, et une destination récente part de lui', async () => {
    mockFetchPlaces.mockResolvedValue([HOME_PLACE]);
    mockFetchRecentDestinations.mockResolvedValue(RECENT);
    const navigation = fakeNavigation();
    const root = await renderHome(navigation);
    await settle();
    expect(texts(root)).toContain('Départ : Bonamoussadi');
    // La carte va sur Maison, épingle de départ comprise -- pas sur Douala ni la dernière position.
    expect(capturedCenter).toEqual(HOME_POINT.position);
    expect(capturedMarkers.some((marker) => marker.kind === 'pickup')).toBe(true);
    // La carte d'erreur reste : Maison est un départ, pas une position.
    expect(root.root.findByProps({ testID: 'location-error' })).toBeTruthy();
    await act(async () => {
      root.root.findByProps({ testID: 'recent-destination-0' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Quote', { origin: HOME_POINT, destination: RECENT[0] });
  });

  it('critère 2 : GPS en erreur sans adresse Maison, « Départ à préciser »', async () => {
    mockFetchPlaces.mockResolvedValue([{ ...HOME_PLACE, id: 9, kind: 'work', name: 'Travail' }]);
    const root = await renderHome();
    await settle();
    expect(texts(root)).toContain('Départ à préciser');
  });

  it('critère 3 : une position GPS arrivée plus tard remplace Maison', async () => {
    mockFetchPlaces.mockResolvedValue([HOME_PLACE]);
    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'error', reason: 'location-disabled' });
    const root = await renderHome();
    await settle();
    expect(texts(root)).toContain('Départ : Bonamoussadi');
    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValueOnce('Akwa, Douala');
    await act(async () => {
      root.root.findByProps({ testID: 'enable-location' }).props.onPress();
    });
    await settle();
    expect(texts(root)).toContain('Départ : vers Akwa');
    expect(texts(root)).not.toContain('Départ : Bonamoussadi');
  });
});

describe('motos proches révélées (7 décembre)', () => {
  // Version publiée : « Moto disponible · 1 en ligne », et aucune moto à l'écran -- la carte ouvre
  // au zoom 17 (~±250 m) alors que le serveur cherche à 3 km. Une fois par départ, la première liste
  // non vide fait élargir la carte juste assez pour montrer ces motos (`reveal`, @babana/maps), sans
  // déplacer le départ.
  const FAR = driver({ position: { latitude: CLIENT_GPS.latitude + 0.0039, longitude: CLIENT_GPS.longitude }, distanceMeters: 430 });
  const OTHER = driver({ position: { latitude: CLIENT_GPS.latitude - 0.004, longitude: CLIENT_GPS.longitude + 0.002 }, distanceMeters: 500 });

  beforeEach(() => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: CLIENT_GPS });
    mockReverseGeocode.mockResolvedValue('Akwa');
  });

  it('la première liste non vide pour ce départ révèle ses motos, centrée sur le départ', async () => {
    await renderHome();
    await settle();
    expect(capturedReveal).toBeUndefined();

    await act(async () => {
      emitNearbyDrivers([FAR, OTHER]);
    });

    expect(capturedReveal?.points).toEqual([FAR.position, OTHER.position]);
    expect(capturedCenter).toEqual(CLIENT_GPS);
  });

  it('une seule fois par départ : la liste qui revient toutes les 5 s ne recadre pas', async () => {
    await renderHome();
    await settle();
    await act(async () => {
      emitNearbyDrivers([FAR]);
    });
    const first = capturedReveal;
    await act(async () => {
      emitNearbyDrivers([FAR, OTHER]);
    });
    expect(capturedReveal?.key).toBe(first?.key);
    expect(capturedReveal?.points).toEqual([FAR.position]);
  });

  it('aucune moto : rien à révéler, la carte reste au zoom d’ouverture', async () => {
    await renderHome();
    await act(async () => {
      emitNearbyDrivers([]);
    });
    expect(capturedReveal).toBeUndefined();
  });

  it('un nouveau départ, une nouvelle révélation', async () => {
    const root = await renderHome();
    await settle();
    await act(async () => {
      emitNearbyDrivers([FAR]);
    });
    const first = capturedReveal;

    // Le client a bougé : « ma position » rend un autre départ.
    mockGetCurrentPosition.mockResolvedValueOnce({ status: 'success', position: ELSEWHERE });
    await act(async () => {
      root.root.findByProps({ testID: 'locate-me' }).props.onPress();
    });
    await settle();
    await act(async () => {
      emitNearbyDrivers([OTHER]);
    });

    expect(capturedReveal?.key).not.toBe(first?.key);
    expect(capturedReveal?.points).toEqual([OTHER.position]);
  });
});
