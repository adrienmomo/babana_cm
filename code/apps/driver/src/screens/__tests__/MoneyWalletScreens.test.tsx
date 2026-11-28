import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { http } from '@babana/contracts';
import { ApiError } from '@babana/api-client';

const mockFetchActivity = jest.fn();
const mockFetchWallet = jest.fn();
const mockRequestWalletOperation = jest.fn();
jest.mock('../../api/cash', () => ({
  fetchActivity: (...args: unknown[]) => mockFetchActivity(...args),
  fetchWallet: (...args: unknown[]) => mockFetchWallet(...args),
  requestWalletOperation: (...args: unknown[]) => mockRequestWalletOperation(...args),
}));

import { MoneyScreen } from '../MoneyScreen';
import { WalletScreen } from '../WalletScreen';
import { formatMoney } from '../../format';

function fakeNavigation() {
  return { navigate: jest.fn(), addListener: jest.fn((_event: string, _handler: () => void) => jest.fn()) };
}

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
});

function wallet(overrides: Partial<http.DriverWalletResponse> = {}): http.DriverWalletResponse {
  return { ...http.driverWalletResponseExample, requests: [], ...overrides };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFetchActivity.mockResolvedValue(http.driverActivityResponseExample);
  mockFetchWallet.mockResolvedValue(wallet());
});

async function render(element: React.ReactElement) {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(element);
  });
  roots.push(root);
  return root;
}

const text = (root: ReactTestRenderer, testID: string) =>
  root.root.find((node) => node.type === Text && node.props.testID === testID).props.children;
const has = (root: ReactTestRenderer, testID: string) =>
  root.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID).length > 0;
const allTexts = (root: ReactTestRenderer) =>
  root.root.findAllByType(Text).map((node) => JSON.stringify(node.props.children)).join(' ');

async function press(root: ReactTestRenderer, testID: string) {
  await act(async () => {
    root.root.findByProps({ testID }).props.onPress();
  });
}

describe('MoneyScreen -- « Argent » (28 novembre)', () => {
  async function renderMoney() {
    const navigation = fakeNavigation();
    // @ts-expect-error -- fausse navigation minimale
    const root = await render(<MoneyScreen navigation={navigation} route={{ key: 'Money', name: 'Money', params: undefined }} />);
    return { root, navigation };
  }

  it("aujourd'hui par défaut : la recette encaissée et les commandes de la dernière barre", async () => {
    const { root } = await renderMoney();
    const today = http.driverActivityResponseExample.day[6]!;
    expect(text(root, 'money-day-amount')).toBe(formatMoney(today.collected));
    expect(text(root, 'money-day-label')).toBe('Aujourd’hui');
    expect(text(root, 'money-day-rides')).toBe('3 commandes');
  });

  it('un autre jour se choisit d’un appui', async () => {
    const { root } = await renderMoney();
    await press(root, 'money-day-2026-10-24');
    expect(text(root, 'money-day-amount')).toBe(formatMoney(13500));
    expect(text(root, 'money-day-label')).toBe('samedi 24 octobre');
    expect(text(root, 'money-day-rides')).toBe('11 commandes');
  });

  it('la carte « Solde » montre le solde et ouvre le détail ; les deux rangées mènent à leurs écrans', async () => {
    const { root, navigation } = await renderMoney();
    expect(text(root, 'money-wallet-balance')).toBe(formatMoney(4930));
    await press(root, 'money-wallet-card');
    expect(navigation.navigate).toHaveBeenCalledWith('Wallet');
    await press(root, 'money-latest-rides');
    expect(navigation.navigate).toHaveBeenCalledWith('RideHistory');
    await press(root, 'money-cash');
    expect(navigation.navigate).toHaveBeenCalledWith('Cash');
  });

  it('jamais « revenus » ni « prépayé »', async () => {
    const { root } = await renderMoney();
    expect(allTexts(root)).not.toMatch(/revenu|gain|prépay/i);
  });

  it('hors connexion : des tirets et un moyen de réessayer, jamais un zéro inventé', async () => {
    mockFetchActivity.mockRejectedValue(new Error('offline'));
    mockFetchWallet.mockRejectedValue(new Error('offline'));
    const { root } = await renderMoney();
    expect(text(root, 'money-day-amount')).toBe('—');
    expect(text(root, 'money-wallet-balance')).toBe('—');
    expect(has(root, 'money-retry')).toBe(true);
  });
});

describe('WalletScreen -- « Solde » (28 novembre)', () => {
  async function renderWallet() {
    const navigation = fakeNavigation();
    // @ts-expect-error -- fausse navigation minimale
    const root = await render(<WalletScreen navigation={navigation} route={{ key: 'Wallet', name: 'Wallet', params: undefined }} />);
    return { root, navigation };
  }

  it('solde, fonds disponibles et limite, tels que le serveur les donne', async () => {
    mockFetchWallet.mockResolvedValue(wallet({ balance: 5, availableForWithdrawal: 0, minimumBalance: -5, marginBeforeBlock: 10 }));
    const { root } = await renderWallet();
    expect(text(root, 'wallet-balance')).toBe(formatMoney(5));
    expect(allTexts(root)).toContain(`Fonds disponibles · ${formatMoney(0)}`);
    expect(text(root, 'wallet-limit-title')).toBe('Tout semble être en ordre');
    expect(text(root, 'wallet-limit-subtitle')).toBe(`Limite : ${formatMoney(-5)} · ${formatMoney(10)} avant le blocage`);
    expect(allTexts(root)).not.toMatch(/prépay/i);
  });

  it('bloqué (décidé par le serveur) : « Solde insuffisant »', async () => {
    mockFetchWallet.mockResolvedValue(wallet({ balance: 0, blocked: true, marginBeforeBlock: 0 }));
    const { root } = await renderWallet();
    expect(text(root, 'wallet-limit-title')).toBe('Solde insuffisant');
  });

  it('historique vide : « Aucun résultat »', async () => {
    mockFetchWallet.mockResolvedValue(wallet({ movements: [] }));
    const { root } = await renderWallet();
    expect(has(root, 'wallet-history-empty')).toBe(true);
  });

  it('les demandes en attente ou refusées passent avant les mouvements ; une demande effectuée n’est pas doublée', async () => {
    mockFetchWallet.mockResolvedValue(
      wallet({
        requests: [
          { id: 1, type: 'topup', amount: 5000, state: 'pending', at: '2026-11-28T08:00:00+00:00', rejectReason: null },
          { id: 2, type: 'withdrawal', amount: 1000, state: 'rejected', at: '2026-11-27T08:00:00+00:00', rejectReason: 'Doublon' },
          { id: 3, type: 'topup', amount: 2000, state: 'done', at: '2026-11-26T08:00:00+00:00', rejectReason: null },
        ],
      })
    );
    const { root } = await renderWallet();
    expect(has(root, 'wallet-request-1')).toBe(true);
    expect(has(root, 'wallet-request-2')).toBe(true);
    expect(has(root, 'wallet-request-3')).toBe(false);
    expect(allTexts(root)).toContain('Refusée : Doublon');
    expect(root.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'wallet-movement')).toHaveLength(2);
  });

  it('« Recharger » envoie la demande et affiche le solde renvoyé', async () => {
    const after = wallet({ requests: [{ id: 9, type: 'topup', amount: 5000, state: 'pending', at: '2026-11-28T08:00:00+00:00', rejectReason: null }] });
    mockRequestWalletOperation.mockResolvedValue(after);
    const { root } = await renderWallet();
    await press(root, 'wallet-topup');
    await act(async () => {
      root.root.findByProps({ testID: 'wallet-amount' }).props.onChangeText('5 000');
    });
    await press(root, 'wallet-submit');
    expect(mockRequestWalletOperation).toHaveBeenCalledWith('topup', 5000);
    expect(has(root, 'wallet-sheet')).toBe(false);
    expect(has(root, 'wallet-request-9')).toBe(true);
  });

  it('un refus du serveur est dit dans la feuille, qui reste ouverte', async () => {
    mockRequestWalletOperation.mockRejectedValue(
      new ApiError('WALLET_INSUFFICIENT_FUNDS', 'montant supérieur aux fonds disponibles', 409)
    );
    const { root } = await renderWallet();
    await press(root, 'wallet-withdraw');
    await act(async () => {
      root.root.findByProps({ testID: 'wallet-amount' }).props.onChangeText('99999');
    });
    await press(root, 'wallet-submit');
    expect(mockRequestWalletOperation).toHaveBeenCalledWith('withdrawal', 99999);
    expect(has(root, 'wallet-sheet')).toBe(true);
    expect(text(root, 'wallet-error')).toBe('Ce montant dépasse vos fonds disponibles.');
  });

  it('« Plus » explique la commission (taux du serveur) et mène à « Ma caisse »', async () => {
    const { root, navigation } = await renderWallet();
    await press(root, 'wallet-more');
    expect(text(root, 'wallet-commission')).toContain('10 %');
    await press(root, 'wallet-open-cash');
    expect(navigation.navigate).toHaveBeenCalledWith('Cash');
  });
});
