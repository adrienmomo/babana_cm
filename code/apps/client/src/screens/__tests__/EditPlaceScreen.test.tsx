import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { LatLng } from '@babana/maps';
import { ApiError } from '@babana/api-client';

// Enregistrer ou modifier une adresse (FAVORITE-PLACES, 20 décembre).
let capturedOnRegionChange: ((point: LatLng) => Promise<void> | void) | null = null;
const mockReverseGeocode = jest.fn<Promise<string | null>, [LatLng]>();

jest.mock('@babana/maps', () => {
  const { View } = jest.requireActual('react-native');
  return {
    MapView: (props: { onRegionChange?: (point: LatLng) => void }) => {
      capturedOnRegionChange = props.onRegionChange ?? null;
      return <View testID="mock-map" />;
    },
    reverseGeocode: (point: LatLng) => mockReverseGeocode(point),
    searchPlace: jest.fn(async () => []),
    MAP_MARKER_COLORS: { pickup: '#3E7BFA', dropoff: '#E5484D', stop: '#F59E0B', driver: '#1A9E5C', client: '#3E7BFA', reticle: '#6B7280' },
  };
});

const mockRequest = jest.fn();
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));

import { EditPlaceScreen } from '../EditPlaceScreen';

const CENTER = { latitude: 4.05, longitude: 9.7 };
const POINT = { latitude: 4.0921, longitude: 9.7455 };
const MARKET = { id: 9, kind: 'other' as const, name: 'Marché', label: 'Marché Central', latitude: 4.05, longitude: 9.7, landmark: 'Entrée nord' };

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
});
beforeEach(() => {
  jest.clearAllMocks();
  mockReverseGeocode.mockResolvedValue('Bonamoussadi, Douala');
  mockRequest.mockResolvedValue({ place: MARKET });
});

async function render(params: Record<string, unknown>) {
  const navigation = { goBack: jest.fn() };
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<EditPlaceScreen navigation={navigation as never} route={{ key: 'e', name: 'EditPlace', params } as never} />);
  });
  roots.push(root);
  return { root, navigation };
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');

test('une nouvelle adresse s’ouvre sur la position proposée, déjà désignée', async () => {
  const { root } = await render({ kind: 'home', center: CENTER });
  expect(mockReverseGeocode).toHaveBeenCalledWith(CENTER);
  expect(texts(root)).toContain('Bonamoussadi');
  expect(byId(root, 'edit-place-save').props.disabled).toBe(false);
});

test('Maison : désigner le point sur la carte, un repère, enregistrer -- sans nom à saisir', async () => {
  const { root, navigation } = await render({ kind: 'home', center: CENTER });
  expect(root.root.findAll((n) => n.props.testID === 'edit-place-name')).toHaveLength(0);
  await act(async () => {
    await capturedOnRegionChange?.(POINT);
  });
  await act(async () => byId(root, 'edit-place-landmark').props.onChangeText('  Portail bleu '));
  await act(async () => byId(root, 'edit-place-save').props.onPress());
  expect(mockRequest).toHaveBeenCalledWith('saveClientPlace', {
    body: { kind: 'home', label: 'Bonamoussadi', latitude: 4.0921, longitude: 9.7455, landmark: 'Portail bleu' },
  });
  expect(navigation.goBack).toHaveBeenCalled();
});

test('une autre adresse demande un nom', async () => {
  const { root } = await render({ kind: 'other', center: CENTER });
  await act(async () => {
    await capturedOnRegionChange?.(POINT);
  });
  expect(byId(root, 'edit-place-save').props.disabled).toBe(true);
  await act(async () => byId(root, 'edit-place-name').props.onChangeText('Chez maman'));
  expect(byId(root, 'edit-place-save').props.disabled).toBe(false);
  await act(async () => byId(root, 'edit-place-save').props.onPress());
  expect(mockRequest.mock.calls[0][1].body).toMatchObject({ kind: 'other', name: 'Chez maman' });
});

test('modifier une adresse : pré-remplie, et envoyée avec son identifiant', async () => {
  const { root } = await render({ kind: 'other', center: CENTER, place: MARKET });
  expect(texts(root)).toContain('Marché Central');
  expect(byId(root, 'edit-place-name').props.value).toBe('Marché');
  expect(byId(root, 'edit-place-landmark').props.value).toBe('Entrée nord');
  await act(async () => byId(root, 'edit-place-save').props.onPress());
  expect(mockRequest).toHaveBeenCalledWith('saveClientPlace', {
    body: { id: 9, kind: 'other', name: 'Marché', label: 'Marché Central', latitude: 4.05, longitude: 9.7, landmark: 'Entrée nord' },
  });
});

test('le plafond du serveur est dit, l’écran reste ouvert', async () => {
  mockRequest.mockRejectedValue(new ApiError('PLACES_LIMIT_REACHED', 'plafond', 409));
  const { root, navigation } = await render({ kind: 'other', center: CENTER, place: undefined });
  await act(async () => {
    await capturedOnRegionChange?.(POINT);
  });
  await act(async () => byId(root, 'edit-place-name').props.onChangeText('Église'));
  await act(async () => byId(root, 'edit-place-save').props.onPress());
  expect(byId(root, 'edit-place-error')).toBeTruthy();
  expect(navigation.goBack).not.toHaveBeenCalled();
});
