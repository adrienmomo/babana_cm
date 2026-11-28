import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApiError } from '@babana/api-client';
import type { http } from '@babana/contracts';

const mockFetch = jest.fn();
const mockApply = jest.fn();
jest.mock('../../referral', () => ({
  fetchClientReferral: () => mockFetch(),
  applyReferralCode: (code: string) => mockApply(code),
}));
let mockLinkCode: string | null = null;
const mockClearLinkCode = jest.fn();
jest.mock('../../referralLink', () => ({
  pendingReferralCode: () => mockLinkCode,
  clearPendingReferralCode: () => mockClearLinkCode(),
}));

import { ReferralScreen } from '../ReferralScreen';

const OPEN: http.ClientReferralResponse = { sponsor: null, canEnterCode: true, enterCodeUntil: '2026-12-05T09:00:00Z' };
const LINKED: http.ClientReferralResponse = { sponsor: { firstName: 'Paul' }, canEnterCode: false, enterCodeUntil: null };
const CLOSED: http.ClientReferralResponse = { sponsor: null, canEnterCode: false, enterCodeUntil: null };

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockFetch.mockReset();
  mockApply.mockReset();
  mockClearLinkCode.mockReset();
  mockLinkCode = null;
});

async function render(params?: { code?: string }) {
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<ReferralScreen navigation={{}} route={{ key: 'Referral', name: 'Referral', params }} />);
  });
  roots.push(root);
  return root;
}

function texts(root: ReactTestRenderer): string {
  return root.root
    .findAllByType(Text)
    .map((n) => JSON.stringify(n.props.children))
    .join(' ');
}

function input(root: ReactTestRenderer) {
  return root.root.findByProps({ testID: 'referral-code-input' });
}

async function press(root: ReactTestRenderer, testID: string) {
  await act(async () => {
    root.root.findByProps({ testID }).props.onPress();
  });
}

describe('ReferralScreen', () => {
  it('lets a new client enter a code, sends it as typed (uppercased) and shows the sponsor', async () => {
    mockFetch.mockResolvedValue(OPEN);
    mockApply.mockResolvedValue(LINKED);
    const root = await render();
    expect(texts(root)).toContain("Possible jusqu'au");

    await act(async () => input(root).props.onChangeText('k7m2qx'));
    expect(input(root).props.value).toBe('K7M2QX');
    await press(root, 'referral-submit');

    expect(mockApply).toHaveBeenCalledWith('K7M2QX');
    expect(root.root.findAllByProps({ testID: 'referral-linked' }).length).toBeGreaterThan(0);
    expect(texts(root)).toContain('Parrainé par Paul');
    expect(mockClearLinkCode).toHaveBeenCalled();
  });

  it("shows the server's refusal in French and keeps the form", async () => {
    mockFetch.mockResolvedValue(OPEN);
    mockApply.mockRejectedValue(new ApiError('REFERRAL_CODE_UNKNOWN', 'inconnu', 404));
    const root = await render();
    await act(async () => input(root).props.onChangeText('ZZZZZZ'));
    await press(root, 'referral-submit');
    expect(root.root.findByProps({ testID: 'referral-code-error' }).props.children).toBe(
      "Ce code de parrainage n'existe pas. Vérifiez-le auprès de votre chauffeur."
    );
    expect(root.root.findAllByProps({ testID: 'referral-form' }).length).toBeGreaterThan(0);
  });

  it('says so when the network is down', async () => {
    mockFetch.mockResolvedValue(OPEN);
    mockApply.mockRejectedValue(new TypeError('Network request failed'));
    const root = await render();
    await act(async () => input(root).props.onChangeText('K7M2QX'));
    await press(root, 'referral-submit');
    expect(root.root.findByProps({ testID: 'referral-code-error' }).props.children).toContain('Connexion impossible');
  });

  it('is pre-filled by the code of the QR code link', async () => {
    mockFetch.mockResolvedValue(OPEN);
    mockLinkCode = 'K7M2QX';
    const root = await render();
    expect(input(root).props.value).toBe('K7M2QX');
  });

  it('is pre-filled by a route parameter first', async () => {
    mockFetch.mockResolvedValue(OPEN);
    mockLinkCode = 'AAAAAA';
    const root = await render({ code: 'K7M2QX' });
    expect(input(root).props.value).toBe('K7M2QX');
  });

  it('shows the sponsor of a client already referred, without a form', async () => {
    mockFetch.mockResolvedValue(LINKED);
    const root = await render();
    expect(texts(root)).toContain('Parrainé par Paul');
    expect(root.root.findAllByProps({ testID: 'referral-code-input' })).toHaveLength(0);
  });

  it('explains when the code can no longer be added', async () => {
    mockFetch.mockResolvedValue(CLOSED);
    const root = await render();
    expect(root.root.findAllByProps({ testID: 'referral-closed' }).length).toBeGreaterThan(0);
    expect(root.root.findAllByProps({ testID: 'referral-code-input' })).toHaveLength(0);
  });

  it('offers a retry when the status cannot be read', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValue(OPEN);
    const root = await render();
    await press(root, 'referral-error');
    expect(root.root.findAllByProps({ testID: 'referral-form' }).length).toBeGreaterThan(0);
  });
});
