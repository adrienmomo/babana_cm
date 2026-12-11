import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApiError } from '@babana/api-client';

// 11 décembre : un nouveau compte donne son nom après le code, avant tout le reste.

const mockRequest = jest.fn();
const mockRefreshUser = jest.fn();
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
  authClient: { refreshUser: (...args: unknown[]) => mockRefreshUser(...args) },
}));

import { NameScreen } from '../NameScreen';

const NAMED = { id: 'u1', role: 'client', displayName: 'Amina Ndjock', photoUrl: null, phoneVerified: true, rating: { average: null, count: 0 }, nameRequired: false };

const rendered: ReactTestRenderer[] = [];
async function render(onNamed = jest.fn()) {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<NameScreen onNamed={onNamed} />);
  });
  rendered.push(root);
  return { root, onNamed };
}
const byTestID = (root: ReactTestRenderer, testID: string) => root.root.find((node) => node.props.testID === testID && typeof node.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((node) => JSON.stringify(node.props.children)).join(' ');

async function typeName(root: ReactTestRenderer, name: string) {
  await act(async () => {
    byTestID(root, 'name-input').props.onChangeText(name);
  });
}
async function submit(root: ReactTestRenderer) {
  await act(async () => {
    byTestID(root, 'name-submit').props.onPress();
  });
}

beforeEach(() => {
  mockRequest.mockReset();
  mockRefreshUser.mockReset();
  mockRequest.mockResolvedValue(NAMED);
  mockRefreshUser.mockResolvedValue({ user: NAMED });
});
afterEach(async () => {
  await act(async () => {
    for (const root of rendered.splice(0)) root.unmount();
  });
});

test('la question est posée ; rien à envoyer tant que le champ est vide', async () => {
  const { root } = await render();
  expect(texts(root)).toContain('Comment vous appelez-vous ?');
  expect(byTestID(root, 'name-submit').props.disabled).toBe(true);
  await typeName(root, '   ');
  expect(byTestID(root, 'name-submit').props.disabled).toBe(true);
});

test('le nom part au serveur, et l’app continue avec le profil à jour', async () => {
  const { root, onNamed } = await render();
  await typeName(root, ' Amina Ndjock ');
  await submit(root);

  expect(mockRequest).toHaveBeenCalledWith('setMyName', { body: { displayName: 'Amina Ndjock' } });
  expect(mockRefreshUser).toHaveBeenCalledTimes(1);
  expect(onNamed).toHaveBeenCalledWith(NAMED);
});

test('un nom refusé par le serveur : la règle est dite, l’écran reste', async () => {
  mockRequest.mockRejectedValue(new ApiError('VALIDATION_ERROR', 'nom', 400));
  const { root, onNamed } = await render();
  await typeName(root, '12');
  await submit(root);

  expect(byTestID(root, 'name-error').props.children).toBe('Indiquez votre nom : au moins 2 caractères, dont une lettre.');
  expect(onNamed).not.toHaveBeenCalled();
});

test('hors connexion : on le dit, l’écran reste, et un nouvel essai repart', async () => {
  mockRequest.mockRejectedValueOnce(new TypeError('Network request failed'));
  const { root, onNamed } = await render();
  await typeName(root, 'Amina');
  await submit(root);
  expect(byTestID(root, 'name-error').props.children).toBe('Le nom n’a pas pu être enregistré. Vérifiez la connexion et réessayez.');

  await submit(root);
  expect(onNamed).toHaveBeenCalledWith(NAMED);
});
