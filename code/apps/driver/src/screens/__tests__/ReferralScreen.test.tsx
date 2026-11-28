import React from 'react';
import { Image, Share, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { http } from '@babana/contracts';

const mockFetch = jest.fn();
jest.mock('../../api/referral', () => ({ fetchDriverReferral: () => mockFetch() }));

import { ReferralScreen, shareMessage } from '../ReferralScreen';

const REFERRAL: http.DriverReferralResponse = {
  code: 'K7M2QX',
  link: 'https://babana.cm/r/K7M2QX',
  qrCodePng: 'iVBORw0KGgo=',
  rewardAmount: 500,
  linkWindowDays: 7,
  summary: { referredCount: 2, pendingCount: 1, rewardedCount: 1, earnedTotal: 500 },
  referrals: [
    { id: '12', clientLabel: '+237 6••••••78', linkedAt: '2026-11-28T09:00:00Z', state: 'rewarded', rewardedAt: '2026-11-28T11:30:00Z', rewardAmount: 500 },
    { id: '11', clientLabel: 'Aïcha', linkedAt: '2026-11-27T16:00:00Z', state: 'pending', rewardedAt: null, rewardAmount: null },
  ],
};

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockFetch.mockReset();
  jest.restoreAllMocks();
});

async function render() {
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<ReferralScreen navigation={{}} route={{ key: 'Referral', name: 'Referral', params: undefined }} />);
  });
  roots.push(root);
  return root;
}

const texts = (root: ReactTestRenderer) =>
  root.root
    .findAllByType(Text)
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children)))
    .join(' | ');
// Le `Text` qui porte ce testID -- `Tile` le reçoit aussi en prop.
const textOf = (root: ReactTestRenderer, testID: string) => {
  const children = root.root.find((node) => node.type === Text && node.props.testID === testID).props.children;
  return Array.isArray(children) ? children.join('') : String(children);
};

describe('ReferralScreen (chauffeur)', () => {
  it('shows the code, the QR code rendered by the server and the reward', async () => {
    mockFetch.mockResolvedValue(REFERRAL);
    const root = await render();
    expect(textOf(root, 'referral-code')).toBe('K7M2QX');
    expect(root.root.findByType(Image).props.source).toEqual({ uri: 'data:image/png;base64,iVBORw0KGgo=' });
    expect(textOf(root, 'referral-offer')).toContain('500');
    expect(texts(root)).toContain('dans les 7 jours');
  });

  it('shares the link with the code', async () => {
    mockFetch.mockResolvedValue(REFERRAL);
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const root = await render();
    await act(async () => root.root.findByProps({ testID: 'referral-share' }).props.onPress());
    expect(share).toHaveBeenCalledWith({ message: shareMessage(REFERRAL) });
    expect(shareMessage(REFERRAL)).toBe('Inscrivez-vous sur Babana avec mon code de parrainage K7M2QX : https://babana.cm/r/K7M2QX');
  });

  it('lists the referred clients, their state and the rewards, as the server counts them', async () => {
    mockFetch.mockResolvedValue(REFERRAL);
    const root = await render();
    expect(textOf(root, 'referral-count')).toBe('2');
    expect(textOf(root, 'referral-pending')).toBe('1');
    expect(textOf(root, 'referral-rewarded')).toBe('1');
    expect(textOf(root, 'referral-earned')).toContain('500');
    const all = texts(root);
    expect(all).toContain('+237 6••••••78');
    expect(all).toContain('Prime reçue le');
    expect(all).toContain('En attente de sa première course');
  });

  it('says when the programme is paused', async () => {
    mockFetch.mockResolvedValue({ ...REFERRAL, rewardAmount: 0 });
    const root = await render();
    expect(textOf(root, 'referral-offer')).toContain('en pause');
  });

  it('says when nobody has been referred yet', async () => {
    mockFetch.mockResolvedValue({ ...REFERRAL, summary: { referredCount: 0, pendingCount: 0, rewardedCount: 0, earnedTotal: 0 }, referrals: [] });
    const root = await render();
    expect(root.root.findAllByProps({ testID: 'referral-empty' }).length).toBeGreaterThan(0);
  });

  it('offers a retry offline', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValue(REFERRAL);
    const root = await render();
    await act(async () => root.root.findByProps({ testID: 'referral-retry' }).props.onPress());
    expect(textOf(root, 'referral-code')).toBe('K7M2QX');
  });
});
