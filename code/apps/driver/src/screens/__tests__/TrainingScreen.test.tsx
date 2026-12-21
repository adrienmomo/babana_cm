import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { setLocale } from '@babana/i18n';
import '../../i18n/en';

// « Se former » (TRAINING, 21 décembre) : les fiches de l'agence, dépliées une à une, et « J'ai compris ».
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));

import { TrainingScreen, trainingSummary } from '../TrainingScreen';

const CARDS = [
  { id: 1, title: 'Le casque', body: 'Tendez-le au client.', read: true },
  { id: 2, title: 'Encaisser', body: 'Recevez le montant.', read: false },
];

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
  setLocale('fr');
});

async function render() {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<TrainingScreen navigation={{} as never} route={{ key: 't', name: 'Training' } as never} />);
  });
  roots.push(root);
  return root;
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const all = (root: ReactTestRenderer, id: string) => root.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');

test('les fiches dans l’ordre du serveur, la progression, et celles déjà lues marquées', async () => {
  mockRequest.mockResolvedValue({ cards: CARDS });
  const root = await render();
  expect(mockRequest).toHaveBeenCalledWith('training');
  expect(byId(root, 'training-progress').props.children).toBe('1 fiche lue sur 2');
  expect(all(root, 'training-1-read').length).toBeGreaterThan(0);
  expect(all(root, 'training-2-read')).toHaveLength(0);
  expect(all(root, 'training-1-body')).toHaveLength(0);
});

test('une fiche se déplie ; « J’ai compris » la marque lue et la referme', async () => {
  mockRequest.mockResolvedValueOnce({ cards: CARDS }).mockResolvedValueOnce({ card: { ...CARDS[1], read: true } });
  const root = await render();
  await act(async () => byId(root, 'training-2').props.onPress());
  expect(texts(root)).toContain('Recevez le montant.');
  await act(async () => byId(root, 'training-2-understood').props.onPress());
  expect(mockRequest).toHaveBeenLastCalledWith('markTrainingRead', { pathParams: { id: '2' } });
  expect(all(root, 'training-2-body')).toHaveLength(0);
  expect(all(root, 'training-2-read').length).toBeGreaterThan(0);
  expect(byId(root, 'training-progress').props.children).toBe('2 fiches lues sur 2');
});

test('une fiche déjà lue se relit sans bouton', async () => {
  mockRequest.mockResolvedValue({ cards: CARDS });
  const root = await render();
  await act(async () => byId(root, 'training-1').props.onPress());
  expect(texts(root)).toContain('Tendez-le au client.');
  expect(all(root, 'training-1-understood')).toHaveLength(0);
});

test('sans réseau, « J’ai compris » le dit et la fiche reste à lire', async () => {
  mockRequest.mockResolvedValueOnce({ cards: CARDS }).mockRejectedValueOnce(new TypeError('Network request failed'));
  const root = await render();
  await act(async () => byId(root, 'training-2').props.onPress());
  await act(async () => byId(root, 'training-2-understood').props.onPress());
  expect(all(root, 'training-2-failed').length).toBeGreaterThan(0);
  expect(all(root, 'training-2-read')).toHaveLength(0);
});

test('une fiche archivée entre-temps : la liste est relue', async () => {
  mockRequest
    .mockResolvedValueOnce({ cards: CARDS })
    .mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'TRAINING_CARD_NOT_FOUND' }))
    .mockResolvedValueOnce({ cards: [CARDS[0]] });
  const root = await render();
  await act(async () => byId(root, 'training-2').props.onPress());
  await act(async () => byId(root, 'training-2-understood').props.onPress());
  expect(all(root, 'training-2')).toHaveLength(0);
  expect(byId(root, 'training-progress').props.children).toBe('1 fiche lue sur 1');
});

test('hors connexion au chargement : un message, et un appui relance ; aucune fiche : le dire', async () => {
  mockRequest.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce({ cards: [] });
  const root = await render();
  expect(texts(root)).toContain('La formation n’a pas pu être chargée');
  await act(async () => byId(root, 'training-error').props.onPress());
  expect(all(root, 'training-empty').length).toBeGreaterThan(0);
});

test('en anglais : progression et résumé du profil traduits', async () => {
  setLocale('en');
  mockRequest.mockResolvedValue({ cards: [{ ...CARDS[1] }, { ...CARDS[0], id: 3, read: false }] });
  const root = await render();
  expect(byId(root, 'training-progress').props.children).toBe('0 cards read out of 2');
  expect(trainingSummary(CARDS)).toBe('1 to read');
});
