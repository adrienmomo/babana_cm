import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

// « Signaler un problème » sur une course passée (RIDE-REPORT, 20 décembre).
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));

import { RideReportScreen } from '../RideReportScreen';

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
});

async function render() {
  const navigation = { goBack: jest.fn() };
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(
      <RideReportScreen navigation={navigation as never} route={{ key: 'r', name: 'RideReport', params: { rideId: 'ride-1', rideLabel: '19/12/2026 · 18:12 -- Akwa → Bonapriso' } } as never} />
    );
  });
  roots.push(root);
  return { root, navigation };
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const exists = (root: ReactTestRenderer, id: string) => root.root.findAll((n) => n.props.testID === id).length > 0;

test('le chauffeur choisit parmi ses problèmes ; rien ne part sans choix', async () => {
  const { root } = await render();
  expect(exists(root, 'ride-report-kind-found_item')).toBe(true);
  expect(exists(root, 'ride-report-kind-payment')).toBe(true);
  expect(exists(root, 'ride-report-kind-lost_item')).toBe(false);
  expect(byId(root, 'ride-report-send').props.disabled).toBe(true);
});

test('envoyé pour cette course, puis retour', async () => {
  mockRequest.mockResolvedValue({ report: { id: 1 } });
  const { root, navigation } = await render();
  await act(async () => byId(root, 'ride-report-kind-found_item').props.onPress());
  await act(async () => byId(root, 'ride-report-note').props.onChangeText(' Un téléphone sur le siège '));
  await act(async () => byId(root, 'ride-report-send').props.onPress());
  expect(mockRequest).toHaveBeenCalledWith('reportRideProblem', { pathParams: { id: 'ride-1' }, body: { kind: 'found_item', note: 'Un téléphone sur le siège' } });
  expect(exists(root, 'ride-report-sent')).toBe(true);
  await act(async () => byId(root, 'ride-report-back').props.onPress());
  expect(navigation.goBack).toHaveBeenCalled();
});
