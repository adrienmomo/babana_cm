import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApiError } from '@babana/api-client';

// « Mes adresses » (FAVORITE-PLACES, 20 décembre).
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));
const mockLoadLastPosition = jest.fn();
jest.mock('../../lastPosition', () => ({ loadLastPosition: () => mockLoadLastPosition() }));

import { PlacesScreen } from '../PlacesScreen';

const HOME = { id: 7, kind: 'home', name: 'Maison', label: 'Bonamoussadi', latitude: 4.0921, longitude: 9.7455, landmark: 'Portail bleu' };
const MARKET = { id: 9, kind: 'other', name: 'Marché', label: 'Marché Central', latitude: 4.05, longitude: 9.7, landmark: null };

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
});
beforeEach(() => {
  jest.clearAllMocks();
  mockLoadLastPosition.mockResolvedValue(null);
});

async function render() {
  const navigation = { navigate: jest.fn(), addListener: jest.fn(() => jest.fn()) };
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<PlacesScreen navigation={navigation as never} route={{ key: 'p', name: 'Places' } as never} />);
  });
  roots.push(root);
  return { root, navigation };
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const all = (root: ReactTestRenderer, id: string) => root.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');

test('Maison avec son repère, Travail à ajouter, puis les lieux nommés', async () => {
  mockRequest.mockResolvedValue({ places: [HOME, MARKET] });
  const { root } = await render();
  expect(mockRequest).toHaveBeenCalledWith('clientPlaces');
  expect(texts(root)).toContain('Bonamoussadi');
  expect(texts(root)).toContain('Portail bleu');
  expect(texts(root)).toContain('Marché Central');
  expect(all(root, 'place-add-work').length).toBeGreaterThan(0);
  expect(all(root, 'place-add-home')).toHaveLength(0);
});

test('toucher une adresse la modifie ; ajouter ouvre la carte sur la dernière position connue', async () => {
  mockRequest.mockResolvedValue({ places: [HOME] });
  mockLoadLastPosition.mockResolvedValue({ latitude: 4.06, longitude: 9.71 });
  const { root, navigation } = await render();
  await act(async () => byId(root, 'place-7-edit').props.onPress());
  expect(navigation.navigate).toHaveBeenCalledWith('EditPlace', { kind: 'home', center: { latitude: 4.0921, longitude: 9.7455 }, place: HOME });
  await act(async () => byId(root, 'places-add').props.onPress());
  expect(navigation.navigate).toHaveBeenLastCalledWith('EditPlace', { kind: 'other', center: { latitude: 4.06, longitude: 9.71 } });
});

test('sans position connue, la carte s’ouvre sur Douala', async () => {
  mockRequest.mockResolvedValue({ places: [] });
  const { root, navigation } = await render();
  await act(async () => byId(root, 'place-add-home').props.onPress());
  expect(navigation.navigate).toHaveBeenCalledWith('EditPlace', { kind: 'home', center: { latitude: 4.0511, longitude: 9.7679 } });
});

test('supprimer demande confirmation, puis la liste est celle du serveur', async () => {
  mockRequest.mockResolvedValueOnce({ places: [HOME, MARKET] }).mockResolvedValueOnce({ places: [HOME] });
  const { root } = await render();
  await act(async () => byId(root, 'place-9-delete').props.onPress());
  expect(mockRequest).toHaveBeenCalledTimes(1);
  await act(async () => byId(root, 'place-delete-dialog-confirm').props.onPress());
  expect(mockRequest).toHaveBeenLastCalledWith('deleteClientPlace', { pathParams: { id: '9' } });
  expect(texts(root)).not.toContain('Marché Central');
});

test('un échec de suppression est dit dans la confirmation', async () => {
  mockRequest.mockResolvedValueOnce({ places: [MARKET] }).mockRejectedValueOnce(new ApiError('PLACE_NOT_FOUND', 'x', 404));
  const { root } = await render();
  await act(async () => byId(root, 'place-9-delete').props.onPress());
  await act(async () => byId(root, 'place-delete-dialog-confirm').props.onPress());
  expect(texts(root)).toContain('Cette adresse n’existe plus.');
});

test('hors connexion : un message, et un appui relance', async () => {
  mockRequest.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce({ places: [HOME] });
  const { root } = await render();
  expect(texts(root)).toContain('Vos adresses n’ont pas pu être chargées');
  await act(async () => byId(root, 'places-error').props.onPress());
  expect(texts(root)).toContain('Bonamoussadi');
});
