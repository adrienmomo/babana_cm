import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApiError } from '@babana/api-client';

// « Supprimer mon compte » du chauffeur (20 décembre) : une demande à l'agence, dont l'écran garde la date.
let mockUser: Record<string, unknown> | null = null;
const mockRefreshUser = jest.fn();
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({
  authClient: { getUser: () => mockUser, refreshUser: (...args: unknown[]) => mockRefreshUser(...args) },
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
}));

import { DeleteAccountScreen } from '../DeleteAccountScreen';
import { formatLocalDay } from '../../format';

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
  mockRefreshUser.mockReset();
  mockUser = null;
});

async function render(user: Record<string, unknown> = { id: 'd1', deletionRequestedAt: null }) {
  mockUser = user;
  mockRefreshUser.mockResolvedValue({ user });
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<DeleteAccountScreen navigation={{} as never} route={{ key: 'd', name: 'DeleteAccount' } as never} />);
  });
  roots.push(root);
  return root;
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');

test('ce qui est supprimé et ce qui est gardé est dit avant la demande', async () => {
  const root = await render();
  expect(texts(root)).toContain('Vos documents et vos selfies');
  expect(texts(root)).toContain('Les courses et les paiements');
  expect(mockRequest).not.toHaveBeenCalled();
});

test('la demande part après confirmation, puis l’écran dit sa date', async () => {
  const root = await render();
  mockRequest.mockResolvedValue({ status: 'requested', requestedAt: '2026-12-20T09:00:00Z' });
  await act(async () => byId(root, 'delete-account-start').props.onPress());
  expect(mockRequest).not.toHaveBeenCalled();
  await act(async () => byId(root, 'delete-account-confirm-confirm').props.onPress());
  expect(mockRequest).toHaveBeenCalledWith('deleteMyAccount');
  expect(byId(root, 'delete-account-requested-at').props.children).toContain(formatLocalDay('2026-12-20T09:00:00Z'));
});

test('une demande déjà faite : sa date, plus de bouton', async () => {
  const root = await render({ id: 'd1', deletionRequestedAt: '2026-12-18T10:00:00Z' });
  expect(byId(root, 'delete-account-requested-at').props.children).toContain(formatLocalDay('2026-12-18T10:00:00Z'));
  expect(root.root.findAll((n) => n.props.testID === 'delete-account-start')).toHaveLength(0);
});

test('une course en cours : le motif est dit, rien n’est demandé', async () => {
  const root = await render();
  mockRequest.mockRejectedValue(new ApiError('ACCOUNT_HAS_ACTIVE_RIDE', 'course', 409));
  await act(async () => byId(root, 'delete-account-start').props.onPress());
  await act(async () => byId(root, 'delete-account-confirm-confirm').props.onPress());
  expect(byId(root, 'delete-account-confirm-error').props.children).toContain('Une course est en cours');
  expect(root.root.findAll((n) => n.props.testID === 'delete-account-requested-at')).toHaveLength(0);
});
