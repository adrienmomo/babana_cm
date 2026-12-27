import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockRequest = jest.fn();
// 19 novembre : l'accueil relit la priorité (`GET /me`) à chaque retour, comme la recette.
const mockRefreshUser = jest.fn();
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
  authClient: {
    getUser: () => ({ id: 'd1', role: 'driver', displayName: 'Emmanuel Ebongue', photoUrl: null, phoneVerified: true }),
    refreshUser: (...args: unknown[]) => mockRefreshUser(...args),
  },
}));

let realtimeListener: ((message: unknown) => void) | null = null;
let connectionStateListener: ((state: string) => void) | null = null;
const mockEnsureConnected = jest.fn();
const mockSend = jest.fn();
let mockConnectionState: 'offline' | 'connecting' | 'connected' = 'offline';
// Plusieurs abonnés, comme le vrai client temps réel : l'écran, le panneau de course, ses arrêts.
const mockRealtimeListeners = new Set<(message: unknown) => void>();
jest.mock('../../realtime', () => ({
  ensureRealtimeConnected: () => mockEnsureConnected(),
  onRealtimeMessage: (listener: (message: unknown) => void) => {
    mockRealtimeListeners.add(listener);
    realtimeListener = (message: unknown) => mockRealtimeListeners.forEach((l) => l(message));
    return () => {
      mockRealtimeListeners.delete(listener);
      if (mockRealtimeListeners.size === 0) realtimeListener = null;
    };
  },
  onRealtimeConnectionStateChange: (listener: (state: string) => void) => {
    connectionStateListener = listener;
    return () => {
      connectionStateListener = null;
    };
  },
  // getState/send : AvailabilityToggle.tsx (montée par cet écran) en a besoin aussi -- même
  // module, même mock (jest.mock s'applique une fois par chemin de module).
  realtimeClient: { getState: () => mockConnectionState, send: (...args: unknown[]) => mockSend(...args) },
}));

// L6-05 : AvailabilityToggle.tsx (montée par cet écran) importe le singleton réel sinon -- voir
// components/__tests__/AvailabilityToggle.test.tsx pour le même raisonnement.
const mockGetCurrentPosition = jest.fn();
// 11 décembre : chaque position du téléphone, pour l'affichage (`watchPhonePosition`).
let phonePositionListener: ((fix: { latitude: number; longitude: number; accuracyMeters?: number }) => void) | null = null;
let trackerStateListener: ((state: string) => void) | null = null;
jest.mock('../../location', () => ({
  locationTracker: {
    setOnline: jest.fn(),
    getState: () => 'offline',
    isOnline: () => false,
    subscribeOnline: () => () => {},
    subscribeState: (listener: (state: string) => void) => {
      trackerStateListener = listener;
      return () => {
        trackerStateListener = null;
      };
    },
    // L'accueil ne lit plus les relevés envoyés (11 décembre : `watchPhonePosition`).
    subscribeFix: () => () => {},
    // Relevés en course pour la détection des arrêts (L6-21) -- non exercés ici.
    subscribeRideFix: () => () => {},
  },
  getCurrentPosition: (...args: unknown[]) => mockGetCurrentPosition(...args),
  watchPhonePosition: (listener: (fix: { latitude: number; longitude: number; accuracyMeters?: number }) => void) => {
    phonePositionListener = listener;
    return () => {
      phonePositionListener = null;
    };
  },
}));

// 11 décembre : la dernière position gardée sur le téléphone (rouvrir au bon endroit).
const mockLoadLastPosition = jest.fn();
jest.mock('../../location/lastPosition', () => ({
  loadLastPosition: () => mockLoadLastPosition(),
  rememberPosition: jest.fn(),
  flushLastPosition: jest.fn(),
}));

// Le panneau de proposition réveille l'appareil à l'affichage (testé dans ProposalPanel.test.tsx).
jest.mock('../../proposalAlert', () => ({
  alertIncomingProposal: jest.fn(),
  dismissProposalAlert: jest.fn(),
}));

// « N commande » et, dessous, l'encaissé du jour (28-29 novembre) : la journée en cours de
// GET /drivers/me/activity (courses réglées).
const mockFetchActivity = jest.fn();
// Bouton « Solde » (28 novembre) : GET /drivers/me/wallet.
const mockFetchWallet = jest.fn();
jest.mock('../../api/cash', () => ({
  fetchWallet: (...args: unknown[]) => mockFetchWallet(...args),
  fetchActivity: (...args: unknown[]) => mockFetchActivity(...args),
}));

/** Réponse d'activité dont la dernière barre (aujourd'hui) compte `rides` courses pour `collected`. */
function activityWith(rides: number, collected = rides * 1200) {
  return {
    day: [
      { start: '2026-11-27', rides: 9, collected: 10800 },
      { start: '2026-11-28', rides, collected },
    ],
    week: [],
    month: [],
  };
}

const mockReplaceWithSettlement = jest.fn();
jest.mock('../../navigation/transitions', () => ({
  replaceWithSettlement: (...args: unknown[]) => mockReplaceWithSettlement(...args),
}));

import { HIDDEN_AMOUNT, HomeScreen } from '../HomeScreen';
import { _resetPreferencesForTests, setPreference } from '../../preferences';
import { formatMoney } from '../../format';
import { resetProposalDedup } from '../../proposalDedup';
import { _resetOnlineReadinessForTests } from '../../onlineReadiness';
import type { ProposalParams } from '../../navigation/types';

function fakeNavigation() {
  return { navigate: jest.fn(), reset: jest.fn(), addListener: jest.fn((_event: string, _listener: () => void) => () => undefined) };
}

// Nœuds natifs seulement : `findAllByProps` compterait aussi le composant qui les rend.
const host = (root: ReactTestRenderer, testID: string) =>
  root.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID);
const shown = (root: ReactTestRenderer, testID: string) => host(root, testID).length > 0;

const renderedRoots: ReactTestRenderer[] = [];

const PRIORITY = {
  total: 112, max: 120, ridePoints: 92, ridePointsMax: 100, newDriverPoints: 10, newDriverPointsMax: 10,
  newDriverUntil: '2026-12-17T20:06:53Z', starPoints: 10, starPointsMax: 10,
};

afterEach(async () => {
  await act(async () => {
    for (const root of renderedRoots.splice(0)) root.unmount();
  });
});

async function renderHome(
  navigation = fakeNavigation(),
  params: { proposal?: ProposalParams } | undefined = undefined
): Promise<{ root: ReactTestRenderer; navigation: ReturnType<typeof fakeNavigation> }> {
  const route = { key: 'Home', name: 'Home' as const, params };
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<HomeScreen navigation={navigation} route={route} />);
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

function emitSessionSynced(
  activeRideState: string | null,
  activeProposal: Record<string, unknown> | null = null,
  rideStateKnown = true
) {
  realtimeListener?.({
    type: 'session.synced',
    id: 's1',
    emittedAt: new Date().toISOString(),
    payload: {
      activeRideId: activeRideState ? 'r1' : null,
      activeRideState,
      activeProposal,
      rideStateKnown,
      serverTime: new Date().toISOString(),
    },
  });
}

function anActiveProposal(rideId = 'ride-resync') {
  return {
    rideId,
    origin: { latitude: 4.05, longitude: 9.7 },
    destination: { latitude: 4.06, longitude: 9.71 },
    amount: 1500,
    distanceMeters: 2400,
    distanceToOriginMeters: 700,
    expiresAt: new Date(Date.now() + 6_000).toISOString(),
    emittedAt: new Date(Date.now() - 24_000).toISOString(),
  };
}

function emitProposal(rideId = 'r1') {
  realtimeListener?.({
    type: 'proposal.new',
    id: 'p1',
    emittedAt: new Date().toISOString(),
    payload: {
      rideId,
      origin: { latitude: 4.05, longitude: 9.7 },
      destination: { latitude: 4.06, longitude: 9.71 },
      amount: 1200,
      distanceMeters: 3000,
      distanceToOriginMeters: 1200,
      expiresAt: new Date(Date.now() + 30_000).toISOString(),
    },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetCurrentPosition.mockResolvedValue(null);
  mockLoadLastPosition.mockResolvedValue(null);
  mockFetchActivity.mockReset();
  mockFetchActivity.mockResolvedValue(activityWith(0));
  mockFetchWallet.mockReset();
  mockFetchWallet.mockRejectedValue(new Error('hors connexion'));
  mockRefreshUser.mockReset();
  mockRefreshUser.mockResolvedValue({ user: null });
  realtimeListener = null;
  connectionStateListener = null;
  phonePositionListener = null;
  trackerStateListener = null;
  mockConnectionState = 'offline';
  resetProposalDedup();
  _resetOnlineReadinessForTests();
});

describe('HomeScreen (L6-11)', () => {
  it("s'abonne à la connexion temps réel au montage", async () => {
    await renderHome();
    expect(mockEnsureConnected).toHaveBeenCalled();
  });

  it('critère 4 -- l’état de connexion est distinct de l’état en ligne', async () => {
    mockRequest.mockResolvedValue({ online: true });
    const { root } = await renderHome();

    expect(texts(root)).toContain('Hors connexion');

    await act(async () => {
      connectionStateListener?.('connected');
    });
    expect(texts(root)).toContain('Connexion au service établie');
    // Se mettre en ligne n'a jamais été demandé -- l'indicateur de connexion et l'état "en
    // ligne" du chauffeur restent deux choses distinctes, l'une n'implique pas l'autre.
    expect(texts(root)).toContain('Hors ligne');

    await act(async () => {
      root.root.findByProps({ testID: 'availability-toggle' }).props.onConfirm();
    });
    expect(texts(root)).toContain('En ligne');
    expect(texts(root)).toContain('Connexion au service établie');
  });

  it('reçoit session.synced et désactive la bascule pendant une course, sans qu\'aucune action locale ne le décide', async () => {
    const { root } = await renderHome();

    expect(root.root.findByProps({ testID: 'availability-toggle' }).props.disabled).toBe(false);

    await act(async () => {
      emitSessionSynced('assigned');
    });
    expect(root.root.findByProps({ testID: 'availability-toggle' }).props.disabled).toBe(true);

    await act(async () => {
      emitSessionSynced(null);
    });
    expect(root.root.findByProps({ testID: 'availability-toggle' }).props.disabled).toBe(false);
  });

  it("L7-04 -- session.synced avec rideStateKnown false (Odoo injoignable) ne change pas l'état de course : il n'est pas inféré d'un null", async () => {
    const { root } = await renderHome();

    await act(async () => {
      emitSessionSynced('assigned');
    });
    expect(root.root.findByProps({ testID: 'availability-toggle' }).props.disabled).toBe(true);

    // Odoo injoignable : activeRideState arrive à null, mais rideStateKnown est false -- l'app
    // garde ce qu'elle sait, la bascule reste verrouillée.
    await act(async () => {
      emitSessionSynced(null, null, false);
    });
    expect(root.root.findByProps({ testID: 'availability-toggle' }).props.disabled).toBe(true);
  });

  it('une proposition reçue s’affiche sur la carte, avec son montant — sans quitter l’écran', async () => {
    const { root, navigation } = await renderHome();

    await act(async () => {
      emitProposal('ride-42');
    });

    expect(shown(root, 'proposal-screen')).toBe(true);
    expect(texts(root)).toContain(formatMoney(1200));
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(root.root.findAllByProps({ testID: 'mock-map-view' }).length).toBeGreaterThan(0);
  });

  it('compte à rebours : l’heure du serveur portée par le message est transmise au panneau', async () => {
    // Téléphone 2 min en retard : la fenêtre de 30 s doit s'afficher 30, pas 150.
    const serverNow = Date.now() + 120_000;
    const { root } = await renderHome();
    await act(async () => {
      realtimeListener?.({
        type: 'proposal.new',
        id: 'p-skew',
        emittedAt: new Date(serverNow).toISOString(),
        payload: {
          rideId: 'ride-skew',
          origin: { latitude: 4.05, longitude: 9.7 },
          destination: { latitude: 4.06, longitude: 9.71 },
          amount: 1200,
          distanceMeters: 3000,
          distanceToOriginMeters: 1200,
          expiresAt: new Date(serverNow + 30_000).toISOString(),
          pickupNote: null,
        },
      });
    });
    const remaining = root.root.findByProps({ testID: 'countdown-value' }).props.children as number;
    expect(remaining).toBeGreaterThanOrEqual(29);
    expect(remaining).toBeLessThanOrEqual(30);
  });

  it('le repère laissé par le client s’affiche avec la proposition', async () => {
    const { root } = await renderHome();
    await act(async () => {
      realtimeListener?.({
        type: 'proposal.new',
        id: 'p-note',
        emittedAt: new Date().toISOString(),
        payload: {
          rideId: 'ride-note',
          origin: { latitude: 4.05, longitude: 9.7 },
          destination: { latitude: 4.06, longitude: 9.71 },
          amount: 1200,
          distanceMeters: 3000,
          distanceToOriginMeters: 1200,
          expiresAt: new Date(Date.now() + 30_000).toISOString(),
          pickupNote: 'Devant la pharmacie du rond-point',
        },
      });
    });
    expect(texts(root)).toContain('Devant la pharmacie du rond-point');
  });

  it('le glissement « Accepter » prend la place du panneau du bas (18 novembre : plus de « Refuser »)', async () => {
    mockConnectionState = 'connected';
    const { root } = await renderHome();
    expect(shown(root, 'home-bottom-panel')).toBe(true);

    await act(async () => {
      emitProposal('ride-swap');
    });
    expect(shown(root, 'proposal-accept')).toBe(true);
    expect(shown(root, 'proposal-reject')).toBe(false);
    expect(shown(root, 'home-bottom-panel')).toBe(false);
  });

  it("critère 5 (L6-12) -- une seconde proposition n'est pas ouverte par-dessus une déjà affichée", async () => {
    const { root } = await renderHome();

    await act(async () => {
      emitProposal('ride-first');
    });
    await act(async () => {
      emitProposal('ride-second');
    });

    expect(host(root, 'proposal-screen')).toHaveLength(1);
    // La seconde ne s'est pas substituée à la première.
    expect(host(root, 'proposal-accept')).toHaveLength(1);
  });

  describe('6 novembre : une course en cours se rouvre après une relance ou une reconnexion (L3-11)', () => {
    const SERVER_NOW = '2026-11-06T13:50:00.000Z';
    function emitResumedRide(state: 'assigned' | 'in_progress', arrivedAt: string | null = null) {
      realtimeListener?.({
        type: 'session.synced',
        id: 's-resume',
        emittedAt: SERVER_NOW,
        payload: {
          activeRideId: 'ride-resumed',
          activeRideState: state,
          activeRide: {
            origin: { latitude: 4.05, longitude: 9.7 },
            destination: { latitude: 4.06, longitude: 9.71 },
            amount: 675,
            distanceMeters: 2900,
            clientPhoneNumber: '+237699450102',
            pickupNote: 'Devant la pharmacie',
            arrivedAt,
            noShowGraceSeconds: 300,
          },
          activeProposal: null,
          rideStateKnown: true,
          driverOnline: true,
          serverTime: SERVER_NOW,
        },
      });
    }
    const phase = (root: ReactTestRenderer) =>
      root.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'active-ride-phase')[0]?.props.children;

    it('acceptée, pas encore sur place : le panneau se rouvre « en route », avec le repère du client', async () => {
      const { root } = await renderHome();
      await act(async () => emitResumedRide('assigned'));
      expect(shown(root, 'active-ride-screen')).toBe(true);
      expect(phase(root)).toBe('En route vers le client');
      expect(texts(root)).toContain('Devant la pharmacie');
    });

    it('sur place : l’attente reprend là où elle en était, comptée depuis l’heure du serveur', async () => {
      const { root } = await renderHome();
      // Arrivé quatre minutes avant la resynchronisation : 4:00 d'attente, pas 0:00.
      await act(async () => emitResumedRide('assigned', '2026-11-06T13:46:00.000Z'));
      expect(phase(root)).toBe('Sur place');
      expect(texts(root)).toContain('En attente du client · ');
      // I18N-EN : la durée est dans la phrase traduite (« En attente du client · 4:00 »).
      expect(texts(root)).toMatch(/ · 4:0\d"/);
    });

    it('en course : le panneau se rouvre sur le trajet vers l’arrivée', async () => {
      const { root } = await renderHome();
      await act(async () => emitResumedRide('in_progress'));
      expect(phase(root)).toBe('Course en cours');
    });

    it('une course déjà à l’écran n’est pas rouverte par-dessus (simple reconnexion)', async () => {
      const { root } = await renderHome();
      await act(async () => emitResumedRide('assigned'));
      const panel = root.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'active-ride-screen')[0];
      await act(async () => emitResumedRide('assigned'));
      expect(root.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'active-ride-screen')[0]).toBe(panel);
    });
  });

  it('L7-04 -- une proposition active retrouvée dans session.synced.activeProposal s’affiche (app relancée / reconnexion)', async () => {
    const { root } = await renderHome();

    await act(async () => {
      emitSessionSynced(null, anActiveProposal('ride-resync'));
    });

    expect(shown(root, 'proposal-screen')).toBe(true);
    expect(texts(root)).toContain(formatMoney(1500));
  });

  it("L7-04 -- session.synced sans activeProposal n'ouvre aucun panneau (l'absence est un fait, pas un silence)", async () => {
    const { root } = await renderHome();

    await act(async () => {
      emitSessionSynced('assigned', null);
    });

    expect(shown(root, 'proposal-screen')).toBe(false);
  });

  it('L7-04 -- déduplication : le WebSocket puis session.synced pour la même course n’ouvrent qu’un panneau', async () => {
    const { root } = await renderHome();

    await act(async () => {
      emitProposal('ride-dup');
      emitSessionSynced(null, anActiveProposal('ride-dup'));
    });

    expect(host(root, 'proposal-screen')).toHaveLength(1);
  });

  it('L7-04 -- l’app ouverte depuis la notification (Home: { proposal }) affiche la proposition à revalider', async () => {
    const { root } = await renderHome(fakeNavigation(), {
      proposal: { source: 'notification', rideId: 'ride-notif' as never, expiresAt: null },
    });

    expect(shown(root, 'proposal-screen')).toBe(true);
    expect(shown(root, 'proposal-revalidating')).toBe(true);
    expect(mockSend).toHaveBeenCalledWith('session.resync', { lastKnownRideId: 'ride-notif' });
  });

  describe('déroulé de la course sur la même carte', () => {
    async function acceptedRide(root: ReactTestRenderer, rideId = 'ride-flow') {
      mockConnectionState = 'connected';
      await act(async () => {
        emitProposal(rideId);
      });
      await act(async () => {
        root.root.findByProps({ testID: 'proposal-accept' }).props.onConfirm();
      });
      await act(async () => {
        realtimeListener?.({
          type: 'proposal.accepted',
          id: 'a1',
          emittedAt: new Date().toISOString(),
          payload: { rideId, clientPhoneNumber: '+237691234567' },
        });
      });
    }

    it("l'acceptation ouvre le panneau de course sur la carte déjà là -- aucune navigation, la carte n'est pas remontée", async () => {
      const { root, navigation } = await renderHome();
      const mapBefore = root.root.findAllByProps({ testID: 'mock-map-view' })[0];

      await acceptedRide(root);

      expect(shown(root, 'active-ride-screen')).toBe(true);
      expect(shown(root, 'proposal-screen')).toBe(false);
      expect(navigation.navigate).not.toHaveBeenCalled();
      expect(navigation.reset).not.toHaveBeenCalled();
      expect(root.root.findAllByProps({ testID: 'mock-map-view' })[0]).toBe(mapBefore);
      // Les boutons du repos ne reviennent pas pendant la course.
      expect(shown(root, 'home-bottom-panel')).toBe(false);
    });

    it('le repère du client apparaît sur la carte, avec celui du chauffeur', async () => {
      mockGetCurrentPosition.mockResolvedValue({ latitude: 4.049, longitude: 9.695 });
      const { root } = await renderHome();
      await acceptedRide(root);
      expect(host(root, 'mock-map-marker')).toHaveLength(2);
    });

    it('pendant la course, la carte suit le chauffeur -- jamais figée sur la prise en charge', async () => {
      // Demande du 6 novembre : la carte du chauffeur suit toujours son repère. Elle restait
      // jusqu'ici centrée sur le point de prise en charge (4.05, 9.70) pendant toute la course.
      const mapCenter = () => root.root.findAll((node) => node.props.center && node.props.markers)[0]?.props.center;
      mockGetCurrentPosition.mockResolvedValue({ latitude: 4.049, longitude: 9.695 });
      const { root } = await renderHome();
      await acceptedRide(root);
      // Les positions du téléphone (11 décembre : chacune, plus seulement les relevés envoyés).
      await act(async () => {
        phonePositionListener?.({ latitude: 4.0475, longitude: 9.6975 });
      });
      expect(mapCenter()).toEqual({ latitude: 4.0475, longitude: 9.6975 });
      await act(async () => {
        phonePositionListener?.({ latitude: 4.0482, longitude: 9.6986 });
      });
      expect(mapCenter()).toEqual({ latitude: 4.0482, longitude: 9.6986 });
      // Et jamais de recadrage sur l'itinéraire, recalculé dès que le chauffeur s'en écarte.
      expect(root.root.findAll((node) => node.props.center && node.props.markers)[0]?.props.frameRoute).toBe(false);
    });

    // 11 décembre : la carte lit chaque position du téléphone, sur l'abonnement GPS de la capture
    // (`watchPhonePosition`, aucun second GPS), et non plus les seuls relevés envoyés.
    it('la position suit chaque position du téléphone (aucun second GPS)', async () => {
      const { root } = await renderHome();
      expect(host(root, 'mock-map-marker')).toHaveLength(0);

      await act(async () => {
        phonePositionListener?.({ latitude: 4.05, longitude: 9.7 });
      });

      expect(host(root, 'mock-map-marker')).toHaveLength(1);
    });

    it('la fin de course bascule vers le règlement', async () => {
      const { root, navigation } = await renderHome();
      await acceptedRide(root);

      await act(async () => {
        realtimeListener?.({
          type: 'ride.completed',
          id: 'c1',
          emittedAt: new Date().toISOString(),
          payload: { rideId: 'ride-flow', distanceMeters: 3300, durationSeconds: 700, measured: true, amount: 1450, breakdown: {} },
        });
      });

      expect(mockReplaceWithSettlement).toHaveBeenCalledWith(navigation, { rideId: 'ride-flow', amount: 1450 });
    });

    it('une course annulée rend la carte au repos, boutons flottants compris', async () => {
      jest.useFakeTimers();
      try {
        const { root } = await renderHome();
        await acceptedRide(root);

        await act(async () => {
          realtimeListener?.({
            type: 'ride.cancelled',
            id: 'x1',
            emittedAt: new Date().toISOString(),
            payload: { rideId: 'ride-flow', cancelledBy: 'client' },
          });
        });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(3000);
        });

        expect(shown(root, 'active-ride-screen')).toBe(false);
        expect(shown(root, 'home-bottom-panel')).toBe(true);
        // Plus de course : la bascule en ligne/hors ligne redevient utilisable.
        expect(root.root.findByProps({ testID: 'availability-toggle' }).props.disabled).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it('2 décembre -- de retour au repos, la priorité est relue : une annulation a pu en coûter', async () => {
      jest.useFakeTimers();
      try {
        mockRefreshUser.mockResolvedValue({ user: { driverPriority: PRIORITY } });
        const { root } = await renderHome();
        await acceptedRide(root);
        mockRefreshUser.mockResolvedValue({ user: { driverPriority: { ...PRIORITY, total: 107, ridePoints: PRIORITY.ridePoints - 5 } } });

        await act(async () => {
          realtimeListener?.({
            type: 'ride.cancelled',
            id: 'x2',
            emittedAt: new Date().toISOString(),
            payload: { rideId: 'ride-flow', cancelledBy: 'driver' },
          });
        });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(3000);
        });

        const value = host(root, 'home-priority-value')[0]!.findAllByType(Text).map((node) => node.props.children);
        expect(value).toEqual(['107', '/ 120']);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it('l’avatar du chauffeur, en haut à droite de la carte, ouvre son profil (2 novembre)', async () => {
    const { root, navigation } = await renderHome();

    const button = host(root, 'home-open-profile')[0]!;
    expect(button.props.accessibilityLabel).toBe('Mon profil');
    expect(root.root.findByProps({ testID: 'home-profile-avatar-initials' }).props.children).toBe('EE');

    await act(async () => {
      root.root.findByProps({ testID: 'home-open-profile' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Account');
  });

  it('pendant une proposition, l’avatar s’efface : rien ne doit détourner du choix', async () => {
    const { root } = await renderHome();
    await act(async () => {
      emitSessionSynced(null, anActiveProposal());
    });

    expect(shown(root, 'proposal-screen')).toBe(true);
    expect(shown(root, 'home-open-profile')).toBe(false);
  });

  it("L5-07 -- l'encaissé du jour ouvre « Ma caisse », accessible en permanence depuis l'accueil", async () => {
    const { root, navigation } = await renderHome();

    await act(async () => {
      root.root.findByProps({ testID: 'home-go-to-cash' }).props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Cash');
  });

  it('19 novembre -- la priorité est affichée telle que le serveur la renvoie, et mène à « Ma priorité »', async () => {
    mockRefreshUser.mockResolvedValue({ user: { driverPriority: PRIORITY } });
    const { root, navigation } = await renderHome();
    expect(texts(root)).toContain('Priorité');
    const value = host(root, 'home-priority-value')[0]!.findAllByType(Text).map((node) => node.props.children);
    expect(value).toEqual(['112', '/ 120']);

    await act(async () => {
      root.root.findByProps({ testID: 'home-go-to-priority' }).props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Priority');
  });

  it('sans réponse du serveur, la priorité reste un tiret -- jamais un chiffre inventé', async () => {
    mockRefreshUser.mockRejectedValue(new Error('fetch failed'));
    const { root } = await renderHome();
    expect(host(root, 'home-priority-value')[0]!.findAllByType(Text).map((node) => node.props.children)).toEqual(['—']);
  });

  describe('28 novembre : le nombre de commandes du jour remplace l’encaissé', () => {
    it("« N commande » tel qu'Odoo l'a compté, puis l'encaissé du jour en gras dessous, sans « Aujourd'hui »", async () => {
      mockFetchActivity.mockResolvedValue(activityWith(0, 800));
      const { root } = await renderHome();
      expect(host(root, 'home-today-rides')[0]!.props.children).toBe('0 commande');
      const amount = host(root, 'home-today-amount')[0]!;
      expect(amount.props.children).toBe(formatMoney(800));
      expect(StyleSheet.flatten(amount.props.style).fontWeight).toBe('700');
      expect(texts(root)).not.toContain('Encaissé');
      expect(texts(root)).not.toContain('Aujourd’hui');
    });

    // 20 décembre : « Masquer mes revenus » (Paramètres) -- la carte se voit dans la rue.
    it('revenus masqués dans les Paramètres : « •••• » à la place du montant, le nombre reste', async () => {
      mockFetchActivity.mockResolvedValue(activityWith(2, 1500));
      await setPreference('hideEarnings', true);
      try {
        const { root } = await renderHome();
        expect(host(root, 'home-today-rides')[0]!.props.children).toBe('2 commandes');
        expect(host(root, 'home-today-amount')[0]!.props.children).toBe(HIDDEN_AMOUNT);
        expect(texts(root)).not.toContain(formatMoney(1500));
        await act(async () => setPreference('hideEarnings', false));
        expect(host(root, 'home-today-amount')[0]!.props.children).toBe(formatMoney(1500));
      } finally {
        _resetPreferencesForTests();
      }
    });

    it('singulier jusqu’à 1, pluriel au-delà', async () => {
      mockFetchActivity.mockResolvedValue(activityWith(1));
      const { root } = await renderHome();
      expect(host(root, 'home-today-rides')[0]!.props.children).toBe('1 commande');
      mockFetchActivity.mockResolvedValue(activityWith(5));
      const { root: other } = await renderHome();
      expect(host(other, 'home-today-rides')[0]!.props.children).toBe('5 commandes');
    });

    it('sans réponse du serveur, des tirets -- jamais un zéro inventé', async () => {
      mockFetchActivity.mockRejectedValue(new Error('fetch failed'));
      const { root } = await renderHome();
      expect(host(root, 'home-today-rides')[0]!.props.children).toBe('—');
      expect(host(root, 'home-today-amount')[0]!.props.children).toBe('—');
    });

    it('relu au retour sur l’accueil (après un règlement)', async () => {
      mockFetchActivity.mockResolvedValueOnce(activityWith(3)).mockResolvedValueOnce(activityWith(4));
      const { root, navigation } = await renderHome();
      // Un retour sur l'écran réveille tous ses écouteurs `focus` (l'accueil en a plusieurs).
      const focus = () =>
        navigation.addListener.mock.calls.filter(([event]) => event === 'focus').forEach(([, listener]) => listener());
      await act(async () => {
        focus();
      });
      expect(host(root, 'home-today-rides')[0]!.props.children).toBe('4 commandes');
    });

    it('le solde n’est plus affiché sur la tuile, et jamais « prépayé »', async () => {
      const { root } = await renderHome();
      expect(texts(root)).not.toMatch(/prépay/i);
    });
  });

  describe('28 novembre : bouton « Solde » au-dessus de la course directe', () => {
    it('l’icône seule, sans libellé ni montant ; le lecteur d’écran annonce le solde ; ouvre « Argent »', async () => {
      mockFetchWallet.mockResolvedValue({ balance: 4930, blocked: false });
      const { root, navigation } = await renderHome();
      expect(shown(root, 'home-wallet-icon')).toBe(true);
      expect(texts(root)).not.toContain('"Solde"');
      expect(texts(root)).not.toContain(formatMoney(4930));
      expect(root.root.findByProps({ testID: 'home-open-money' }).props.accessibilityLabel).toBe(`Solde : ${formatMoney(4930)}`);
      await act(async () => {
        root.root.findByProps({ testID: 'home-open-money' }).props.onPress();
      });
      expect(navigation.navigate).toHaveBeenCalledWith('Money');
    });

    it('icône rouge quand le serveur dit le passage en ligne bloqué', async () => {
      mockFetchWallet.mockResolvedValue({ balance: -20, blocked: true });
      const { root } = await renderHome();
      const style = StyleSheet.flatten(host(root, 'home-wallet-icon')[0]!.props.style);
      const { colors } = jest.requireActual('../../theme');
      expect(style.tintColor).toBe(colors.danger);
    });

    it('placé au-dessus du bouton de course directe, à gauche', async () => {
      const { root } = await renderHome();
      // MOTION (22 décembre) : la place des deux boutons est portée par leur entrée (`Appear`), leur
      // taille par le bouton lui-même -- l'entrée et l'enfoncement n'écrivent pas tous deux `transform`.
      const placement = (testID: string) => StyleSheet.flatten(host(root, testID)[0]!.props.style);
      const size = (testID: string) => StyleSheet.flatten(root.root.findByProps({ testID }).props.style({ pressed: false }));
      const money = { ...placement('home-open-money-float'), height: size('home-open-money').height };
      const direct = placement('home-direct-ride-float');
      expect(money.left).toBe(direct.left);
      expect(money.top).toBeLessThan(direct.top);
      expect(money.top + money.height).toBeLessThan(direct.top);
    });
  });

  describe('28 novembre : carte fixe, recentrage et centre de sécurité', () => {
    it('« recentrer » envoie un nouveau signal à la carte à chaque appui', async () => {
      const { root } = await renderHome();
      const map = () => root.root.findByProps({ testID: 'mock-map-view' });
      const before = root.root.findAll((node) => node.props.recenterSignal !== undefined)[0]!.props.recenterSignal as number;
      await act(async () => {
        root.root.findByProps({ testID: 'map-recenter' }).props.onPress();
      });
      const after = root.root.findAll((node) => node.props.recenterSignal !== undefined)[0]!.props.recenterSignal as number;
      expect(after).toBe(before + 1);
      expect(map()).toBeTruthy();
    });

    it('« recentrer » est au-dessus du bouton de sécurité, en bas à droite', async () => {
      const { root } = await renderHome();
      const controls = host(root, 'home-map-controls')[0]!;
      const order = controls
        .findAll((node) => typeof node.type === 'string' && typeof node.props.testID === 'string')
        .map((node) => node.props.testID as string);
      expect(order.indexOf('map-recenter')).toBeGreaterThanOrEqual(0);
      expect(order.indexOf('security-button')).toBeGreaterThan(order.indexOf('map-recenter'));
      const style = StyleSheet.flatten(controls.props.style);
      expect(style.right).toBe(16);
      expect(style.top).toBe(-(48 + 12 + 52 + 16));
    });

    it('au repos, le centre de sécurité propose la police mais pas l’alerte Babana (aucune course)', async () => {
      const { root } = await renderHome();
      await act(async () => {
        root.root.findByProps({ testID: 'security-button' }).props.onPress();
      });
      expect(shown(root, 'security-call-police')).toBe(true);
      expect(shown(root, 'security-alert-babana')).toBe(false);
    });
  });

  describe('carte et boutons flottants', () => {
    // Nœuds natifs seulement : `findAllByProps` compterait aussi le composant qui les rend.
    const markers = (root: ReactTestRenderer) =>
      root.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'mock-map-marker');
    const flat = (root: ReactTestRenderer, testID: string) =>
      StyleSheet.flatten(root.root.findByProps({ testID }).props.style);

    it("affiche la carte même sans position (repli sur le centre par défaut, jamais d'écran vide)", async () => {
      const { root } = await renderHome();
      expect(root.root.findAllByProps({ testID: 'mock-map-view' }).length).toBeGreaterThan(0);
      expect(markers(root)).toHaveLength(0);
    });

    it('place un repère « chauffeur » à la position lue', async () => {
      mockGetCurrentPosition.mockResolvedValue({ latitude: 4.049, longitude: 9.695 });
      const { root } = await renderHome();
      expect(markers(root)).toHaveLength(1);
    });

    // 11 décembre : hors ligne, la moto reste sur la carte, en gris ; en ligne, sa couleur.
    const me = (root: ReactTestRenderer) =>
      (root.root.findAll((node) => node.props.center && node.props.markers)[0]!.props.markers as { id: string; inactive?: boolean }[]).find(
        (marker) => marker.id === 'me',
      );

    it('11 décembre -- hors ligne : la moto du chauffeur est sur la carte, à l’arrêt (grise)', async () => {
      mockGetCurrentPosition.mockResolvedValue({ latitude: 4.049, longitude: 9.695 });
      const { root } = await renderHome();
      expect(me(root)).toMatchObject({ kind: 'driver', inactive: true });
    });

    it('11 décembre -- réouverture : la dernière position gardée, moto grise même en ligne, jusqu’à une position fraîche', async () => {
      mockLoadLastPosition.mockResolvedValue({ latitude: 4.04, longitude: 9.69 });
      const { root } = await renderHome();
      await act(async () => {
        trackerStateListener?.('online_idle');
      });
      expect(me(root)).toMatchObject({ position: { latitude: 4.04, longitude: 9.69 }, inactive: true });

      await act(async () => {
        phonePositionListener?.({ latitude: 4.05, longitude: 9.7 });
      });
      expect(me(root)).toMatchObject({ position: { latitude: 4.05, longitude: 9.7 }, inactive: false });
    });

    it('11 décembre -- passé en ligne : la même moto reprend sa couleur', async () => {
      mockGetCurrentPosition.mockResolvedValue({ latitude: 4.049, longitude: 9.695 });
      const { root } = await renderHome();
      await act(async () => {
        trackerStateListener?.('online_idle');
      });
      expect(me(root)?.inactive).toBe(false);
    });

    // 27 décembre : le panneau est posé et glissé par `SlidingSheet` (@babana/ui, sur
    // `@gorhom/bottom-sheet`, simulé ici) -- toujours collé en bas, pleine largeur, coins du haut
    // arrondis : le cadre couvre l'écran, le fond de la feuille porte les coins.
    it('un panneau collé en bas, pleine largeur, coins du haut arrondis', async () => {
      const { root } = await renderHome();
      const frame = StyleSheet.flatten(root.root.find((n) => n.props.testID === 'home-bottom-panel' && n.props.pointerEvents === 'box-none').props.style);
      expect(frame.position).toBe('absolute');
      expect(frame.bottom).toBe(0);
      expect(frame.left).toBe(0);
      expect(frame.right).toBe(0);
      const BottomSheet = jest.requireMock('@gorhom/bottom-sheet').default;
      const background = StyleSheet.flatten(root.root.findByType(BottomSheet).props.backgroundStyle);
      expect(background.borderTopLeftRadius).toBeGreaterThan(0);
      expect(background.borderTopRightRadius).toBeGreaterThan(0);
      expect(background.borderBottomLeftRadius ?? 0).toBe(0);
      expect(background.borderBottomRightRadius ?? 0).toBe(0);
    });

    // 19 novembre : le bouton « Ma caisse » laisse la place à la priorité ; l'encaissé du jour
    // devient lui-même l'accès à « Ma caisse ». 27 décembre (maître d'ouvrage) : l'ordre reste
    // celui-ci, la ligne au-dessus de la bascule ; feuille baissée, c'est la ligne qui s'efface.
    it("le panneau porte la priorité à gauche et l'encaissé du jour à droite, au-dessus de la bascule", async () => {
      const { root } = await renderHome();
      const panel = host(root, 'home-bottom-panel')[0]!;
      const order = panel
        .findAll((node) => typeof node.type === 'string' && typeof node.props.testID === 'string')
        .map((node) => node.props.testID as string);
      const index = (id: string) => order.indexOf(id);
      expect(index('home-go-to-priority')).toBeGreaterThanOrEqual(0);
      expect(index('home-go-to-cash')).toBeGreaterThan(index('home-go-to-priority'));
      expect(index('home-today-total')).toBeGreaterThan(index('home-go-to-cash'));
      expect(index('availability-toggle')).toBeGreaterThan(index('home-today-total'));
      // Baissée, la bascule reste : elle est dans la partie gardée (en bas), pas dans ce qui s'efface.
      const body = root.root.find((n) => n.props.testID === 'home-bottom-panel-body' && n.props.importantForAccessibility !== undefined);
      expect(body.findAll((n) => n.props.testID === 'availability-toggle')).toHaveLength(0);
      expect(body.findAll((n) => n.props.testID === 'home-panel-row').length).toBeGreaterThan(0);
      const row = flat(root, 'home-panel-row');
      expect(row.flexDirection).toBe('row');
      expect(row.justifyContent).toBe('space-between');
      expect(texts(root)).not.toContain('"Ma caisse"');
    });

    // 27 décembre : la feuille couvre le bas de la carte ; au repos, la moto reste au milieu de
    // la partie visible, et les boutons de la carte flottent au-dessus du bord de la feuille.
    it('au repos, la carte reçoit la hauteur couverte par la feuille', async () => {
      const { root } = await renderHome();
      const BottomSheet = jest.requireMock('@gorhom/bottom-sheet').default;
      const frame = root.root.find((n) => n.props.testID === 'home-bottom-panel' && n.props.pointerEvents === 'box-none');
      await act(async () => frame.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } }));
      await act(async () => root.root.findByType(BottomSheet).props.onChange(1, 560));
      const padding = () => root.root.find((n) => n.props.mapPadding !== undefined).props.mapPadding;
      expect(padding()).toEqual({ top: 0, right: 0, bottom: 240, left: 0 });
      await act(async () => root.root.findByType(BottomSheet).props.onChange(0, 690));
      expect(padding().bottom).toBe(110);
    });

    it('les boutons de la carte sont dans la couche qui suit le bord de la feuille, pas dans la feuille', async () => {
      const { root } = await renderHome();
      const floats = root.root.find((n) => n.props.testID === 'home-map-floats' && typeof n.type !== 'string');
      for (const id of ['home-map-controls', 'home-open-money', 'home-direct-ride']) {
        expect(floats.findAll((n) => n.props.testID === id).length).toBeGreaterThan(0);
      }
      const sheet = root.root.find((n) => n.props.testID === 'home-bottom-panel' && n.props.pointerEvents === 'box-none');
      expect(sheet.findAll((n) => n.props.testID === 'home-direct-ride')).toHaveLength(0);
    });

    it('les deux accès du panneau restent compacts : entre 48 et 56 dp de haut', async () => {
      const { root } = await renderHome();
      for (const id of ['home-go-to-cash', 'home-go-to-priority']) {
        const style = flat(root, id);
        expect(style.minHeight).toBeGreaterThanOrEqual(48);
        expect(style.minHeight).toBeLessThanOrEqual(56);
      }
    });

    it("l'état de connexion reste affiché, en puce flottante", async () => {
      const { root } = await renderHome();
      expect(root.root.findByProps({ testID: 'connection-state' })).toBeTruthy();
    });
  });

  // 13 décembre (maître d'ouvrage) : « the user will not wait the satellite position so the
  // "Position imprécise" should not block a ride, it's just a simple warning ».
  describe('13 décembre : « Position imprécise », un simple avertissement', () => {
    const imprecise = (root: ReactTestRenderer) =>
      root.root.findAll((node) => node.props.testID === 'home-position-imprecise').length > 0;

    it('à plus de 150 m près : l’avertissement, et la bascule reste disponible', async () => {
      const { root } = await renderHome();

      await act(async () => {
        phonePositionListener?.({ latitude: 4.09, longitude: 9.74, accuracyMeters: 800 });
      });

      expect(imprecise(root)).toBe(true);
      expect(texts(root)).toContain('Position imprécise · ± 800 m');
      expect(root.root.findByProps({ testID: 'availability-toggle' }).props.disabled).toBe(false);
      expect(root.root.findAll((node) => node.props.testID === 'home-blocked-bar')).toHaveLength(0);
    });

    it('au-delà du kilomètre, en kilomètres', async () => {
      const { root } = await renderHome();

      await act(async () => {
        phonePositionListener?.({ latitude: 4.09, longitude: 9.74, accuracyMeters: 1_240 });
      });

      expect(texts(root)).toContain('Position imprécise · ± 1,2 km');
    });

    it('le GPS a capté les satellites : l’avertissement disparaît', async () => {
      const { root } = await renderHome();
      await act(async () => {
        phonePositionListener?.({ latitude: 4.09, longitude: 9.74, accuracyMeters: 800 });
      });

      await act(async () => {
        phonePositionListener?.({ latitude: 4.09, longitude: 9.74, accuracyMeters: 12 });
      });

      expect(imprecise(root)).toBe(false);
    });
  });

  describe('1er décembre : ce qui bloque le passage en ligne', () => {
    const SELFIE = { code: 'SELFIE_REQUIRED', message: 'Prenez un selfie pour passer en ligne.' };

    /** `GET /drivers/me/availability` répond `blockers` ; tout autre appel, comme avant. */
    function serverSays(blockers: Array<{ code: string; message: string }>) {
      mockRequest.mockImplementation((name: string) =>
        name === 'getAvailability' ? Promise.resolve({ online: false, blockers }) : Promise.resolve({ online: true })
      );
    }

    afterEach(() => {
      mockRequest.mockReset();
    });

    it('un motif : barre rouge en haut, bascule et « Course directe » grisées', async () => {
      serverSays([SELFIE]);
      const { root } = await renderHome();

      expect(shown(root, 'home-blocked-bar')).toBe(true);
      expect(texts(root)).toContain('Commandes indisponibles');
      expect(shown(root, 'availability-blocked')).toBe(true);
      expect(shown(root, 'availability-toggle')).toBe(false);
      expect(texts(root)).toContain('Corrigez les problèmes');
      const direct = root.root.findByProps({ testID: 'home-direct-ride' });
      expect(direct.props.accessibilityState).toEqual({ disabled: true });
    });

    it('la barre, la bascule grisée et « Course directe » mènent à la liste des actions', async () => {
      serverSays([SELFIE]);
      const { root, navigation } = await renderHome();

      await act(async () => {
        root.root.findByProps({ testID: 'home-blocked-bar' }).props.onPress();
      });
      await act(async () => {
        root.root.findByProps({ testID: 'availability-blocked' }).props.onPress();
      });
      await act(async () => {
        root.root.findByProps({ testID: 'home-direct-ride' }).props.onPress();
      });

      expect(navigation.navigate.mock.calls).toEqual([['OnlineChecklist'], ['OnlineChecklist'], ['OnlineChecklist']]);
      expect(navigation.navigate).not.toHaveBeenCalledWith('DirectRide');
    });

    it('la barre d’état prend la couleur de la barre rouge, tant que l’accueil est à l’écran', async () => {
      serverSays([SELFIE]);
      const { root, navigation } = await renderHome();
      const { StatusBar } = jest.requireActual('react-native');
      const { StatusBarTint } = jest.requireActual('@babana/navigation');
      const { colors } = jest.requireActual('../../theme');

      // 18 décembre (edge-to-edge) : `StatusBar backgroundColor` n'a plus d'effet ; la zone de la
      // barre d'état est peinte par SystemBarsFrame, teintée ici par StatusBarTint. Icônes claires.
      expect(root.root.findByType(StatusBarTint).props.color).toBe(colors.danger);
      expect(root.root.findByType(StatusBar).props.barStyle).toBe('light-content');

      const blur = navigation.addListener.mock.calls.find(([event]) => event === 'blur')?.[1] as () => void;
      await act(async () => {
        blur();
      });
      expect(root.root.findAllByType(StatusBarTint)).toHaveLength(0);
      expect(root.root.findAllByType(StatusBar)).toHaveLength(0);
    });

    it('rien ne bloque : ni barre, bascule normale, « Course directe » ouvre la course directe', async () => {
      serverSays([]);
      const { root, navigation } = await renderHome();

      expect(shown(root, 'home-blocked-bar')).toBe(false);
      expect(shown(root, 'availability-toggle')).toBe(true);
      await act(async () => {
        root.root.findByProps({ testID: 'home-direct-ride' }).props.onPress();
      });
      expect(navigation.navigate).toHaveBeenCalledWith('DirectRide');
    });

    it('le motif réglé ailleurs disparaît au retour sur l’accueil', async () => {
      serverSays([SELFIE]);
      const { root, navigation } = await renderHome();
      expect(shown(root, 'home-blocked-bar')).toBe(true);

      serverSays([]);
      await act(async () => {
        navigation.addListener.mock.calls.filter(([event]) => event === 'focus').forEach(([, listener]) => listener());
      });
      expect(shown(root, 'home-blocked-bar')).toBe(false);
    });

    it('un refus du serveur au glissement relit la liste', async () => {
      serverSays([]);
      const { root } = await renderHome();
      const { ApiError } = jest.requireActual('@babana/api-client');
      mockRequest.mockImplementation((name: string) =>
        name === 'getAvailability'
          ? Promise.resolve({ online: false, blockers: [SELFIE] })
          : Promise.reject(new ApiError('SELFIE_REQUIRED', 'Prenez un selfie pour passer en ligne.', 403))
      );

      await act(async () => {
        root.root.findByProps({ testID: 'availability-toggle' }).props.onConfirm();
      });
      expect(shown(root, 'home-blocked-bar')).toBe(true);
    });

    it('les boutons de l’accueil n’ont plus de contour ; le bouton de sécurité : icône noire sur fond blanc', async () => {
      const { root } = await renderHome();
      for (const testID of ['home-open-money', 'home-direct-ride']) {
        const style = StyleSheet.flatten(root.root.findByProps({ testID }).props.style({ pressed: false }));
        expect(style.borderWidth ?? 0).toBe(0);
      }
      for (const testID of ['home-go-to-priority', 'home-go-to-cash']) {
        const style = StyleSheet.flatten(root.root.findByProps({ testID }).props.style);
        expect(style.borderWidth ?? 0).toBe(0);
      }
      const security = StyleSheet.flatten(root.root.findByProps({ testID: 'security-button' }).props.style({ pressed: false }));
      expect(security.borderWidth ?? 0).toBe(0);
      expect(security.backgroundColor).toBe('#FFFFFF');
      const icon = StyleSheet.flatten(host(root, 'security-button-icon')[0]!.props.style);
      expect(icon.tintColor).toBe('#000000');
    });
  });
});
