import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApiError } from '@babana/api-client';

// « Contacts de confiance » (TRUSTED-CONTACTS, 20 décembre).
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));

import { TrustedContactsScreen } from '../TrustedContactsScreen';

const MAMAN = { id: 1, name: 'Maman', phone: '+237699112233' };
const PAUL = { id: 2, name: 'Paul', phone: '+33612345678' };

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
});

async function render() {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<TrustedContactsScreen navigation={{} as never} route={{ key: 't', name: 'TrustedContacts' } as never} />);
  });
  roots.push(root);
  return root;
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const all = (root: ReactTestRenderer, id: string) => root.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');

test('la liste, le premier marqué contact d’urgence', async () => {
  mockRequest.mockResolvedValue({ contacts: [MAMAN, PAUL] });
  const root = await render();
  expect(mockRequest).toHaveBeenCalledWith('trustedContacts');
  expect(texts(root)).toContain('+237699112233 · contact d’urgence');
  expect(texts(root)).toContain('+33612345678');
});

test('ajouter : nom et numéro envoyés tels quels, le contact du serveur rejoint la liste', async () => {
  mockRequest.mockResolvedValueOnce({ contacts: [] }).mockResolvedValueOnce({ contact: MAMAN });
  const root = await render();
  expect(all(root, 'trusted-empty').length).toBeGreaterThan(0);
  expect(byId(root, 'trusted-add').props.disabled).toBe(true);
  await act(async () => byId(root, 'trusted-name').props.onChangeText('Maman'));
  await act(async () => byId(root, 'trusted-phone').props.onChangeText('+237 699 11 22 33'));
  await act(async () => byId(root, 'trusted-add').props.onPress());
  expect(mockRequest).toHaveBeenLastCalledWith('addTrustedContact', { body: { name: 'Maman', phone: '+237 699 11 22 33' } });
  expect(texts(root)).toContain('Maman');
  expect(byId(root, 'trusted-name').props.value).toBe('');
});

test('un numéro refusé par le serveur : l’exemple du format attendu ; le plafond : son message', async () => {
  mockRequest.mockResolvedValueOnce({ contacts: [] }).mockRejectedValueOnce(new ApiError('VALIDATION_ERROR', 'x', 400));
  const root = await render();
  await act(async () => byId(root, 'trusted-name').props.onChangeText('Maman'));
  await act(async () => byId(root, 'trusted-phone').props.onChangeText('699'));
  await act(async () => byId(root, 'trusted-add').props.onPress());
  expect(texts(root)).toContain('format international');
  mockRequest.mockRejectedValueOnce(new ApiError('TRUSTED_CONTACTS_LIMIT_REACHED', 'x', 409));
  await act(async () => byId(root, 'trusted-add').props.onPress());
  expect(texts(root)).toContain('nombre maximal de contacts');
});

test('supprimer demande confirmation, puis la liste est celle du serveur', async () => {
  mockRequest.mockResolvedValueOnce({ contacts: [MAMAN, PAUL] }).mockResolvedValueOnce({ contacts: [PAUL] });
  const root = await render();
  await act(async () => byId(root, 'trusted-1-delete').props.onPress());
  expect(mockRequest).toHaveBeenCalledTimes(1);
  await act(async () => byId(root, 'trusted-delete-dialog-confirm').props.onPress());
  expect(mockRequest).toHaveBeenLastCalledWith('deleteTrustedContact', { pathParams: { id: '1' } });
  expect(texts(root)).not.toContain('Maman');
  expect(texts(root)).toContain('+33612345678 · contact d’urgence');
});

test('hors connexion : un message, et un appui relance', async () => {
  mockRequest.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce({ contacts: [MAMAN] });
  const root = await render();
  expect(texts(root)).toContain('Vos contacts n’ont pas pu être chargés');
  await act(async () => byId(root, 'trusted-error').props.onPress());
  expect(texts(root)).toContain('Maman');
});
