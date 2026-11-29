import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { http } from '@babana/contracts';

const mockFetchActivity = jest.fn();
const mockFetchActivityRides = jest.fn();
jest.mock('../../api/cash', () => ({
  fetchActivity: (...args: unknown[]) => mockFetchActivity(...args),
  fetchActivityRides: (...args: unknown[]) => mockFetchActivityRides(...args),
}));

import { CashScreen } from '../CashScreen';
import { formatMoney } from '../../format';

function fakeNavigation() {
  return {
    navigate: jest.fn(),
    addListener: jest.fn((_event: string, _handler: () => void) => jest.fn()),
  };
}

const renderedRoots: ReactTestRenderer[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockFetchActivity.mockResolvedValue(http.driverActivityResponseExample);
  mockFetchActivityRides.mockResolvedValue({ rides: [], truncated: false });
});

afterEach(async () => {
  await act(async () => {
    for (const root of renderedRoots.splice(0)) root.unmount();
  });
});

async function renderCash(navigation = fakeNavigation()) {
  const route = { key: 'Cash', name: 'Cash' as const, params: undefined };
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<CashScreen navigation={navigation} route={route} />);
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

const has = (root: ReactTestRenderer, testID: string) =>
  root.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID).length > 0;

const RIDE = {
  id: '11111111-2222-4333-8444-555555555555',
  reference: 'C2026000214',
  settledAt: '2026-10-26T15:12:00+00:00',
  pickupLabel: 'Carrefour Ndokoti',
  dropoffLabel: 'Akwa',
  amount: 1200,
};

describe('CashScreen (L5-07)', () => {
  it("critère 1 -- aucun libellé ne contient revenus, gains, salaire ou bénéfice", async () => {
    mockFetchActivityRides.mockResolvedValue({ rides: [RIDE], truncated: false });
    const { root } = await renderCash();

    const rendered = texts(root).toLowerCase();
    for (const forbidden of ['revenus', 'gains', 'salaire', 'bénéfice', 'benefice']) {
      expect(rendered).not.toContain(forbidden);
    }
    expect(rendered).toContain('recette');
  });

  it("l'encaissé du jour est la dernière barre de l'activité, tel qu'Odoo l'a calculé", async () => {
    const { root } = await renderCash();
    const today = http.driverActivityResponseExample.day[6]!;
    expect(root.root.findByProps({ testID: 'cash-collected-today' }).props.children).toBe(formatMoney(today.collected));
  });

  it('29 novembre : plus de solde à remettre, de marge, de plafond ni de remise', async () => {
    const { root } = await renderCash();
    expect(texts(root)).not.toMatch(/remettre|plafond|remise|marge/i);
    for (const id of ['cash-balance', 'cash-margin-block', 'cash-declare-remittance']) {
      expect(has(root, id)).toBe(false);
    }
  });

  it('se recharge quand l’écran reprend le focus (une course vient d’être réglée)', async () => {
    const navigation = fakeNavigation();
    await renderCash(navigation);

    const focusHandler = navigation.addListener.mock.calls.find(([event]) => event === 'focus')?.[1] as (() => void) | undefined;
    await act(async () => {
      focusHandler?.();
    });

    expect(mockFetchActivity).toHaveBeenCalledTimes(2);
  });

  it('une erreur réseau affiche un message et permet de réessayer', async () => {
    mockFetchActivity.mockRejectedValueOnce(new Error('network down'));
    const { root } = await renderCash();

    expect(root.root.findByProps({ testID: 'cash-error' })).toBeTruthy();

    await act(async () => {
      root.root.findByProps({ testID: 'cash-retry' }).props.onPress();
    });

    expect(root.root.findByProps({ testID: 'cash-collected-today' })).toBeTruthy();
  });
});

describe('CashScreen -- courses de la période, à la place du solde à remettre (29 novembre)', () => {
  const example = http.driverActivityResponseExample;

  it("à l'ouverture : les courses d'aujourd'hui (vue Jour, dernière barre)", async () => {
    mockFetchActivityRides.mockResolvedValue({ rides: [RIDE], truncated: false });
    const { root } = await renderCash();

    expect(mockFetchActivityRides).toHaveBeenCalledWith({ view: 'day', start: example.day[6]!.start });
    expect(has(root, `cash-ride-${RIDE.id}`)).toBe(true);
    expect(root.root.findByProps({ testID: `cash-ride-amount-${RIDE.id}` }).props.children).toBe(formatMoney(1200));
    expect(texts(root)).toContain('Akwa');
  });

  it('passer en semaine, en mois, ou toucher une barre recharge la liste de cette période', async () => {
    const { root } = await renderCash();

    await act(async () => {
      root.root.findByProps({ testID: 'activity-view-week' }).props.onPress();
    });
    expect(mockFetchActivityRides).toHaveBeenLastCalledWith({ view: 'week', start: example.week[6]!.start });

    await act(async () => {
      root.root.findByProps({ testID: 'activity-view-month' }).props.onPress();
    });
    expect(mockFetchActivityRides).toHaveBeenLastCalledWith({ view: 'month', start: example.month[6]!.start });

    await act(async () => {
      root.root.findByProps({ testID: 'activity-bar-2' }).props.onPress();
    });
    expect(mockFetchActivityRides).toHaveBeenLastCalledWith({ view: 'month', start: example.month[2]!.start });
  });

  it('une période sans course le dit', async () => {
    const { root } = await renderCash();
    expect(has(root, 'cash-rides-empty')).toBe(true);
  });

  it('une liste tronquée le dit', async () => {
    mockFetchActivityRides.mockResolvedValue({ rides: [RIDE], truncated: true });
    const { root } = await renderCash();
    expect(has(root, 'cash-rides-truncated')).toBe(true);
  });

  it('un échec de la liste se réessaie, sans faire tomber le reste de l’écran', async () => {
    mockFetchActivityRides.mockRejectedValueOnce(new Error('réseau')).mockResolvedValueOnce({ rides: [RIDE], truncated: false });
    const { root } = await renderCash();

    expect(root.root.findByProps({ testID: 'cash-collected-today' })).toBeTruthy();
    await act(async () => {
      root.root.findByProps({ testID: 'cash-rides-retry' }).props.onPress();
    });
    expect(has(root, `cash-ride-${RIDE.id}`)).toBe(true);
  });
});

describe('CashScreen -- activité en barres (jour, semaine, mois)', () => {
  const example = http.driverActivityResponseExample;

  function bars(root: ReactTestRenderer) {
    const ids = root.root
      .findAll((node) => typeof node.props.testID === 'string' && /^activity-bar-\d+$/.test(node.props.testID))
      .map((node) => node.props.testID as string);
    return [...new Set(ids)];
  }

  function selectedAmount(root: ReactTestRenderer) {
    return root.root.findByProps({ testID: 'activity-selected-amount' }).props.children;
  }

  it('sept barres, vue « Jour » par défaut, la journée en cours sélectionnée', async () => {
    const { root } = await renderCash();

    expect(bars(root)).toHaveLength(7);
    expect(selectedAmount(root)).toBe(formatMoney(example.day[6]!.collected));
    expect(texts(root)).toContain('Aujourd’hui');
  });

  it('basculer en semaine puis en mois affiche la période en cours de chaque vue, sans nouvel appel', async () => {
    const { root } = await renderCash();

    await act(async () => {
      root.root.findByProps({ testID: 'activity-view-week' }).props.onPress();
    });
    expect(selectedAmount(root)).toBe(formatMoney(example.week[6]!.collected));
    expect(texts(root)).toContain('Cette semaine');

    await act(async () => {
      root.root.findByProps({ testID: 'activity-view-month' }).props.onPress();
    });
    expect(selectedAmount(root)).toBe(formatMoney(example.month[6]!.collected));
    expect(mockFetchActivity).toHaveBeenCalledTimes(1);
  });

  it('toucher une barre affiche son montant et son nombre de courses', async () => {
    const { root } = await renderCash();

    await act(async () => {
      root.root.findByProps({ testID: 'activity-bar-1' }).props.onPress();
    });

    expect(selectedAmount(root)).toBe(formatMoney(example.day[1]!.collected));
    expect(JSON.stringify(root.root.findByProps({ testID: 'activity-selected-rides' }).props.children)).toContain(
      `${example.day[1]!.rides} courses`
    );
  });

  it('la plus haute barre est celle du plus gros montant, une journée vide garde une barre visible', async () => {
    const { root } = await renderCash();

    const heights = example.day.map((_, index) => {
      const style = root.root.findByProps({ testID: `activity-bar-fill-${index}` }).props.style as object[];
      return (style.find((part) => part && 'height' in part) as { height: number }).height;
    });
    const highestIndex = example.day.reduce((best, bucket, index) => (bucket.collected > example.day[best]!.collected ? index : best), 0);
    expect(Math.max(...heights)).toBe(heights[highestIndex]);
    const emptyIndex = example.day.findIndex((bucket) => bucket.collected === 0);
    expect(heights[emptyIndex]).toBeGreaterThan(0);
  });
});
