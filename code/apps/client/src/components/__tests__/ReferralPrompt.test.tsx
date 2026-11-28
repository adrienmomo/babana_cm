import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockFetch = jest.fn();
jest.mock('../../referral', () => ({ fetchClientReferral: () => mockFetch() }));
let mockLinkCode: string | null = null;
jest.mock('../../referralLink', () => ({ pendingReferralCode: () => mockLinkCode }));

import { ReferralPrompt } from '../ReferralPrompt';

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockFetch.mockReset();
  mockLinkCode = null;
});

// Le ✕ vaut pour tout le lancement de l'app (état du module) : son test est le dernier du fichier.
async function render(onOpen = jest.fn()) {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<ReferralPrompt onOpen={onOpen} />);
  });
  roots.push(root);
  return { root, onOpen };
}

const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => n.props.children).join(' ');

describe('ReferralPrompt', () => {
  it('invites a new client to enter the code of his driver and opens the screen', async () => {
    mockFetch.mockResolvedValue({ sponsor: null, canEnterCode: true, enterCodeUntil: '2026-12-05T09:00:00Z' });
    const { root, onOpen } = await render();
    expect(texts(root)).toContain('Un chauffeur vous a parrainé ?');
    await act(async () => root.root.findByProps({ testID: 'referral-prompt-open' }).props.onPress());
    expect(onOpen).toHaveBeenCalled();
  });

  it('names the code received by the QR code link', async () => {
    mockFetch.mockResolvedValue({ sponsor: null, canEnterCode: true, enterCodeUntil: '2026-12-05T09:00:00Z' });
    mockLinkCode = 'K7M2QX';
    const { root } = await render();
    expect(texts(root)).toContain('Code de parrainage K7M2QX');
  });

  it('stays hidden when the server says the code can no longer be entered', async () => {
    mockFetch.mockResolvedValue({ sponsor: { firstName: 'Paul' }, canEnterCode: false, enterCodeUntil: null });
    const { root } = await render();
    expect(root.root.findAllByProps({ testID: 'referral-prompt' })).toHaveLength(0);
  });

  it('stays hidden offline -- never in the way', async () => {
    mockFetch.mockRejectedValue(new TypeError('Network request failed'));
    const { root } = await render();
    expect(root.root.findAllByProps({ testID: 'referral-prompt' })).toHaveLength(0);
  });

  it('is dismissed until the next launch', async () => {
    mockFetch.mockResolvedValue({ sponsor: null, canEnterCode: true, enterCodeUntil: '2026-12-05T09:00:00Z' });
    const { root } = await render();
    await act(async () => root.root.findByProps({ testID: 'referral-prompt-dismiss' }).props.onPress());
    expect(root.root.findAllByProps({ testID: 'referral-prompt' })).toHaveLength(0);

    // Même lancement (même module) : l'accueil remonté ne la remontre pas, sans même demander.
    mockFetch.mockClear();
    let again!: ReactTestRenderer;
    await act(async () => {
      again = create(<ReferralPrompt onOpen={jest.fn()} />);
    });
    roots.push(again);
    expect(again.root.findAllByProps({ testID: 'referral-prompt' })).toHaveLength(0);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
