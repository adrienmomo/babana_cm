import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApiError } from '@babana/api-client';

// « Supprimer mon compte » du client (20 décembre) : immédiat après confirmation, puis déconnexion.
const mockRequest = jest.fn();
const mockSignOut = jest.fn();
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
  signOut: () => mockSignOut(),
}));
const mockUnregister = jest.fn();
jest.mock('../../push', () => ({ pushRegistrar: { unregister: () => mockUnregister() } }));

import { DeleteAccountScreen } from '../DeleteAccountScreen';

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
  mockSignOut.mockReset();
  mockUnregister.mockReset();
});

async function render() {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<DeleteAccountScreen navigation={{} as never} route={{ key: 'd', name: 'DeleteAccount' } as never} />);
  });
  roots.push(root);
  return root;
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');

test('ce qui est supprimé et ce qui est gardé est dit, rien ne part sans confirmation', async () => {
  const root = await render();
  expect(texts(root)).toContain('Votre profil : nom, numéro de téléphone, photo');
  expect(texts(root)).toContain('Les courses et les paiements');
  // Un passager n'a ni pièces ni selfies.
  expect(texts(root)).not.toContain('selfies');
  await act(async () => byId(root, 'delete-account-start').props.onPress());
  expect(mockRequest).not.toHaveBeenCalled();
  await act(async () => byId(root, 'delete-account-confirm-cancel').props.onPress());
  expect(mockRequest).not.toHaveBeenCalled();
});

test('confirmé : le compte est supprimé, puis le téléphone se déconnecte', async () => {
  mockRequest.mockResolvedValue({ status: 'deleted', requestedAt: null });
  mockUnregister.mockResolvedValue(undefined);
  const root = await render();
  await act(async () => byId(root, 'delete-account-start').props.onPress());
  await act(async () => byId(root, 'delete-account-confirm-confirm').props.onPress());
  expect(mockRequest).toHaveBeenCalledWith('deleteMyAccount');
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

test('une course en cours : le motif est dit, la session reste', async () => {
  mockRequest.mockRejectedValue(new ApiError('ACCOUNT_HAS_ACTIVE_RIDE', 'course', 409));
  const root = await render();
  await act(async () => byId(root, 'delete-account-start').props.onPress());
  await act(async () => byId(root, 'delete-account-confirm-confirm').props.onPress());
  expect(byId(root, 'delete-account-confirm-error').props.children).toContain('Une course est en cours');
  expect(mockSignOut).not.toHaveBeenCalled();
});

test('hors connexion : un message, la session reste', async () => {
  mockRequest.mockRejectedValue(new TypeError('Network request failed'));
  const root = await render();
  await act(async () => byId(root, 'delete-account-start').props.onPress());
  await act(async () => byId(root, 'delete-account-confirm-confirm').props.onPress());
  expect(byId(root, 'delete-account-confirm-error').props.children).toContain('Vérifiez votre connexion');
  expect(mockSignOut).not.toHaveBeenCalled();
});
