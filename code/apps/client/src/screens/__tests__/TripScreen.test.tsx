import React from 'react';
import { NativeModules, Text } from 'react-native';

jest.mock('../../auth', () => ({ authClient: { getUser: () => null } }));
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { LatLng, PlaceResult } from '@babana/maps';
import type { LocationResult } from '../../location.types';
import type { RidePoint, TripRequest } from '../../navigation/types';

let capturedOnRegionChange: ((point: LatLng) => void) | null = null;
let capturedMarkers: { id: string; kind: string }[] = [];
const mockReverseGeocode = jest.fn<Promise<string | null>, [LatLng]>();
const mockSearchPlace = jest.fn<Promise<PlaceResult[]>, [string]>();

jest.mock('@babana/maps', () => {
  const { View } = jest.requireActual('react-native');
  return {
    MapView: (props: { onRegionChange?: (point: LatLng) => void; markers?: { id: string; kind: string }[] }) => {
      capturedOnRegionChange = props.onRegionChange ?? null;
      capturedMarkers = props.markers ?? [];
      return <View testID="mock-map" />;
    },
    reverseGeocode: (point: LatLng) => mockReverseGeocode(point),
    searchPlace: (query: string) => mockSearchPlace(query),
    MAP_MARKER_COLORS: { pickup: '#3E7BFA', dropoff: '#E5484D', stop: '#F59E0B', driver: '#1A9E5C', client: '#3E7BFA', reticle: '#6B7280' },
  };
});

const mockFetchRecentDestinations = jest.fn();
jest.mock('../../recentDestinations', () => ({
  fetchRecentDestinations: () => mockFetchRecentDestinations(),
}));

const mockGetCurrentPosition = jest.fn<Promise<LocationResult>, [{ userInitiated?: boolean }?]>();
jest.mock('../../location', () => ({
  getCurrentPosition: (options?: { userInitiated?: boolean }) => mockGetCurrentPosition(options),
}));

import { TripScreen } from '../TripScreen';

const GPS: RidePoint = { position: { latitude: 4.06, longitude: 9.71 }, label: 'vers Bonamoussadi' };
const AIRPORT: PlaceResult = {
  label: 'Aéroport international de Douala',
  address: 'Douala, Cameroun',
  position: { latitude: 4.0061, longitude: 9.7195 },
};
const RECENT = [{ position: { latitude: 4.0622, longitude: 9.7108 }, label: 'vers Rond-point Deïdo' }];

type BeforeRemove = (event: { preventDefault: () => void }) => void;

function fakeNavigation() {
  const listeners: Record<string, BeforeRemove> = {};
  // Comme le vrai navigateur : `popTo` retire cet écran, donc passe d'abord par `beforeRemove` ;
  // `left` ne note le départ que s'il n'a pas été empêché.
  const left = jest.fn();
  return {
    navigate: jest.fn(),
    popTo: jest.fn((name: string, params: unknown) => {
      let prevented = false;
      listeners.beforeRemove?.({ preventDefault: () => (prevented = true) });
      if (!prevented) left(name, params);
    }),
    left,
    addListener: jest.fn((event: string, callback: BeforeRemove) => {
      listeners[event] = callback;
      return jest.fn();
    }),
    listeners,
  };
}

const renderedRoots: ReactTestRenderer[] = [];

async function renderTrip(params: TripRequest, navigation = fakeNavigation()) {
  const route = { key: 'Trip', name: 'Trip' as const, params };
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<TripScreen navigation={navigation} route={route} />);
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

function byTestID(root: ReactTestRenderer, testID: string) {
  const found = root.root.findAll((node) => node.props.testID === testID);
  if (found.length === 0) throw new Error(`testID introuvable : ${testID}`);
  return found[0]!;
}

function has(root: ReactTestRenderer, testID: string): boolean {
  return root.root.findAll((node) => node.props.testID === testID).length > 0;
}

async function press(root: ReactTestRenderer, testID: string) {
  await act(async () => {
    byTestID(root, testID).props.onPress();
  });
}

/** Tape dans le champ ouvert, puis laisse passer la temporisation de la recherche. */
async function type(root: ReactTestRenderer, field: string, text: string) {
  await act(async () => {
    byTestID(root, `trip-field-${field}`).props.onChangeText(text);
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(450);
  });
}

async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  capturedOnRegionChange = null;
  capturedMarkers = [];
  mockReverseGeocode.mockResolvedValue(null);
  mockSearchPlace.mockResolvedValue([]);
  mockFetchRecentDestinations.mockResolvedValue(RECENT);
  mockGetCurrentPosition.mockResolvedValue({ status: 'error', reason: 'position-unavailable' });
});

afterEach(() => {
  act(() => {
    while (renderedRoots.length > 0) renderedRoots.pop()!.unmount();
  });
  jest.useRealTimers();
});

describe('« Votre trajet » (10 décembre, sur le modèle de Yango)', () => {
  it('un contact sélectionné remplace le départ GPS par un choix explicite', async () => {
    NativeModules.PassengerContacts = { pick: async () => ({ name: 'Awa', phone: '690 000 001' }) };
    try {
      const destination = { position: AIRPORT.position, label: AIRPORT.label };
      const { root, navigation } = await renderTrip({ origin: GPS, destination, focus: 'arrival' });
      await press(root, 'passenger-other');
      await press(root, 'passenger-contact');
      await press(root, 'passenger-next');
      expect(byTestID(root, 'trip-field-departure').props.value).toBe('');
      expect(navigation.popTo).not.toHaveBeenCalled();
      await press(root, 'recent-destination-0');
      expect(navigation.popTo).toHaveBeenCalledWith('Quote', {
        origin: RECENT[0], destination, passenger: { name: 'Awa', phone: '+237690000001' },
      });
    } finally {
      delete NativeModules.PassengerContacts;
    }
  });

  it('un refus laisse la saisie manuelle disponible et bloque un numéro incomplet', async () => {
    NativeModules.PassengerContacts = { pick: async () => { throw new Error('denied'); } };
    try {
      const { root } = await renderTrip({ origin: GPS, focus: 'arrival' });
      await press(root, 'passenger-other');
      await press(root, 'passenger-contact');
      expect(texts(root)).toContain('Contact indisponible');
      act(() => byTestID(root, 'passenger-name').props.onChangeText('Awa'));
      await press(root, 'passenger-next');
      expect(texts(root)).toContain('numéro camerounais');
      act(() => byTestID(root, 'passenger-phone').props.onChangeText('690000001'));
      await press(root, 'passenger-next');
      expect(texts(root)).toContain('+237690000001');
    } finally {
      delete NativeModules.PassengerContacts;
    }
  });

  it('le départ et l’arrivée l’un sous l’autre : le départ déjà rempli, l’arrivée ouverte et vide', async () => {
    const { root } = await renderTrip({ origin: GPS, focus: 'arrival' });

    expect(byTestID(root, 'trip-field-departure').props.value).toBe('vers Bonamoussadi');
    expect(byTestID(root, 'trip-field-arrival').props.value).toBe('');
    expect(byTestID(root, 'trip-field-arrival').props.placeholder).toBe('Où allez-vous ?');
    // Le champ ouvert a ses deux boutons : la carte, et (rempli) l'effacement.
    expect(has(root, 'trip-map')).toBe(true);
  });

  it('avant toute saisie, sur le départ : « Votre position » d’abord, puis « Choisir sur la carte », puis les destinations récentes', async () => {
    const { root } = await renderTrip({ focus: 'departure' });

    const order = root.root
      .findAll((node) => ['use-my-position', 'pick-on-map', 'recent-destination-0'].includes(node.props.testID) && typeof node.props.onPress === 'function')
      .map((node) => node.props.testID as string);
    expect([...new Set(order)]).toEqual(['use-my-position', 'pick-on-map', 'recent-destination-0']);
    expect(texts(root)).toContain('Rond-point Deïdo');
  });

  it('sur l’arrivée, pas de « Votre position »', async () => {
    const { root } = await renderTrip({ origin: GPS, focus: 'arrival' });

    expect(has(root, 'use-my-position')).toBe(false);
    expect(has(root, 'pick-on-map')).toBe(true);
  });

  it('la saisie cherche les lieux : nom, adresse en seconde ligne, distance approximative depuis le départ', async () => {
    jest.useFakeTimers();
    mockSearchPlace.mockResolvedValue([AIRPORT]);
    const { root } = await renderTrip({ origin: GPS, focus: 'arrival' });

    await type(root, 'arrival', 'Aé');
    expect(mockSearchPlace).not.toHaveBeenCalled(); // moins de trois lettres : les suggestions restent

    await type(root, 'arrival', 'Aéroport');

    expect(mockSearchPlace).toHaveBeenCalledWith('Aéroport');
    const row = byTestID(root, 'trip-result-0');
    expect(row.props.title).toBe('Aéroport international de Douala');
    expect(row.props.subtitle).toBe('Douala, Cameroun');
    expect(row.props.trailing).toMatch(/^≈ \d+\.\d km$/);
    expect(has(root, 'pick-on-map')).toBe(false);
  });

  it('aucun lieu trouvé : le dire, et proposer la carte', async () => {
    jest.useFakeTimers();
    const { root } = await renderTrip({ origin: GPS, focus: 'arrival' });

    await type(root, 'arrival', 'Nulle part');

    expect(has(root, 'trip-search-empty')).toBe(true);
  });

  it('départ connu : choisir l’arrivée ouvre l’estimation -- aucun bouton « Suivant »', async () => {
    jest.useFakeTimers();
    mockSearchPlace.mockResolvedValue([AIRPORT]);
    const { root, navigation } = await renderTrip({ origin: GPS, focus: 'arrival' });

    await type(root, 'arrival', 'Aéroport');
    await press(root, 'trip-result-0');

    expect(navigation.popTo).toHaveBeenCalledWith('Quote', {
      origin: GPS,
      destination: { position: AIRPORT.position, label: AIRPORT.label },
    });
    expect(has(root, 'next-button')).toBe(false);
  });

  it('départ inconnu : l’arrivée choisie, l’écran passe au départ au lieu de partir', async () => {
    const { root, navigation } = await renderTrip({ focus: 'arrival' });

    await press(root, 'recent-destination-0');

    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(byTestID(root, 'trip-field-arrival').props.value).toBe('vers Rond-point Deïdo');
    expect(has(root, 'use-my-position')).toBe(true); // le départ est le champ ouvert
  });

  it('« Votre position » : demandée sur un geste du client, puis l’estimation part avec « vers <repère> »', async () => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'success', position: GPS.position });
    mockReverseGeocode.mockResolvedValue('Bonamoussadi, Douala');
    const destination = { position: AIRPORT.position, label: AIRPORT.label };
    const { root, navigation } = await renderTrip({ destination, focus: 'departure' });

    await press(root, 'use-my-position');
    await settle();

    expect(mockGetCurrentPosition).toHaveBeenCalledWith({ userInitiated: true });
    expect(navigation.popTo).toHaveBeenCalledWith('Quote', {
      origin: { position: GPS.position, label: 'vers Bonamoussadi' },
      destination,
    });
  });

  it('« Votre position » attend le relevé : « Localisation… » reste visible jusque-là', async () => {
    let answer!: (result: LocationResult) => void;
    mockGetCurrentPosition.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { root, navigation } = await renderTrip({ focus: 'departure' });

    await press(root, 'use-my-position');
    expect(byTestID(root, 'use-my-position').props.subtitle).toBe('Localisation…');

    await act(async () => {
      answer({ status: 'success', position: GPS.position });
    });
    await settle();

    // Arrivée encore inconnue : le départ est rempli, l'écran passe à l'arrivée.
    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(byTestID(root, 'trip-field-departure').props.value).toBe(`${GPS.position.latitude.toFixed(4)}, ${GPS.position.longitude.toFixed(4)}`);
  });

  it('« Votre position » refusée : la ligne dit pourquoi, l’écran reste ouvert', async () => {
    mockGetCurrentPosition.mockResolvedValue({ status: 'error', reason: 'location-disabled' });
    const { root, navigation } = await renderTrip({ focus: 'departure' });

    await press(root, 'use-my-position');
    await settle();

    expect(byTestID(root, 'use-my-position').props.subtitle).toBe('La localisation du téléphone est coupée.');
    expect(navigation.popTo).not.toHaveBeenCalled();
  });

  it('« Carte » : la carte sous réticule désigne le point, « Valider ce point » le retient', async () => {
    mockReverseGeocode.mockResolvedValue('Carrefour Tiff, Douala');
    const { root, navigation } = await renderTrip({ origin: GPS, focus: 'arrival' });

    await press(root, 'trip-map');
    expect(has(root, 'reticle')).toBe(true);
    // Le départ garde son épingle ; l'arrivée est le réticule.
    expect(capturedMarkers.map((marker) => marker.kind)).toEqual(['pickup']);

    const point = { latitude: 4.055, longitude: 9.74 };
    await act(async () => {
      await capturedOnRegionChange?.(point);
    });
    expect(byTestID(root, 'map-pick-label').props.children).toBe('vers Carrefour Tiff');

    await press(root, 'map-pick-confirm');

    // Départ et arrivée connus : l'écran est bien quitté pour l'estimation -- le garde du retour
    // pendant la carte ne doit pas retenir ce départ-là (défaut vu le 10 décembre).
    expect(navigation.left).toHaveBeenCalledWith('Quote', {
      origin: GPS,
      destination: { position: point, label: 'vers Carrefour Tiff' },
    });
  });

  it('« Carte » sur le départ, l’arrivée déjà connue : « Valider ce point » ouvre l’estimation', async () => {
    mockReverseGeocode.mockResolvedValue('Akwa, Douala');
    const destination: RidePoint = { position: AIRPORT.position, label: AIRPORT.label };
    const { root, navigation } = await renderTrip({ origin: GPS, destination, focus: 'departure' });

    await press(root, 'trip-map');
    const point = { latitude: 4.05, longitude: 9.7 };
    await act(async () => {
      await capturedOnRegionChange?.(point);
    });
    await press(root, 'map-pick-confirm');

    expect(navigation.left).toHaveBeenCalledWith('Quote', {
      origin: { position: point, label: 'vers Akwa' },
      destination,
    });
  });

  it('« Carte » sur l’arrivée, départ inconnu : « Valider ce point » revient à la liste, sur le départ', async () => {
    mockReverseGeocode.mockResolvedValue('Carrefour Tiff, Douala');
    const { root, navigation } = await renderTrip({ focus: 'arrival' });

    await press(root, 'trip-map');
    await act(async () => {
      await capturedOnRegionChange?.({ latitude: 4.055, longitude: 9.74 });
    });
    await press(root, 'map-pick-confirm');

    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(has(root, 'reticle')).toBe(false);
    expect(byTestID(root, 'trip-field-arrival').props.value).toBe('vers Carrefour Tiff');
    expect(has(root, 'use-my-position')).toBe(true);
  });

  it('retour pendant le choix sur la carte : revient à la liste au lieu de quitter l’écran', async () => {
    const { root, navigation } = await renderTrip({ origin: GPS, focus: 'arrival' });
    await press(root, 'trip-map');
    await settle();

    const preventDefault = jest.fn();
    await act(async () => {
      navigation.listeners.beforeRemove?.({ preventDefault });
    });

    expect(preventDefault).toHaveBeenCalled();
    expect(has(root, 'reticle')).toBe(false);
    expect(has(root, 'trip-field-arrival')).toBe(true);

    // Depuis la liste, le retour quitte bien l'écran.
    const leave = jest.fn();
    await act(async () => {
      navigation.listeners.beforeRemove?.({ preventDefault: leave });
    });
    expect(leave).not.toHaveBeenCalled();
  });

  it('un arrêt ajouté depuis l’estimation (`stop-N`) : un champ « Arrêt N », et l’estimation repart avec lui à la fin', async () => {
    const destination = { position: AIRPORT.position, label: AIRPORT.label };
    const stop = { position: { latitude: 4.05, longitude: 9.73 }, label: 'vers Marché' };
    const { root, navigation } = await renderTrip({ origin: GPS, destination, stops: [stop], focus: 'stop-1' });

    expect(byTestID(root, 'trip-field-stop-1').props.placeholder).toBe('Arrêt 2');
    await press(root, 'recent-destination-0');

    expect(navigation.popTo).toHaveBeenCalledWith('Quote', { origin: GPS, destination, stops: [stop, RECENT[0]] });
  });

  it('modifier le départ depuis l’estimation garde l’arrivée et les arrêts', async () => {
    const destination = { position: AIRPORT.position, label: AIRPORT.label };
    const stop = { position: { latitude: 4.05, longitude: 9.73 }, label: 'vers Marché' };
    const { root, navigation } = await renderTrip({ origin: GPS, destination, stops: [stop], focus: 'departure' });

    await press(root, 'recent-destination-0');

    expect(navigation.popTo).toHaveBeenCalledWith('Quote', { origin: RECENT[0], destination, stops: [stop] });
  });
});
