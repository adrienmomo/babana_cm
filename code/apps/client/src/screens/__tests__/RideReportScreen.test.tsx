import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApiError } from '@babana/api-client';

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

test('le passager choisit parmi ses problèmes, la course est rappelée', async () => {
  const { root } = await render();
  expect(exists(root, 'ride-report-kind-lost_item')).toBe(true);
  expect(exists(root, 'ride-report-kind-price')).toBe(true);
  expect(exists(root, 'ride-report-kind-payment')).toBe(false);
  expect(JSON.stringify(root.toJSON())).toContain('Akwa → Bonapriso');
});

test('un refus du serveur est dit, le formulaire reste', async () => {
  mockRequest.mockRejectedValue(new ApiError('RIDE_NOT_FOUND', 'course inconnue', 404));
  const { root } = await render();
  await act(async () => byId(root, 'ride-report-kind-lost_item').props.onPress());
  await act(async () => byId(root, 'ride-report-send').props.onPress());
  expect(exists(root, 'ride-report-error')).toBe(true);
  expect(exists(root, 'ride-report-sent')).toBe(false);
  expect(mockRequest).toHaveBeenCalledWith('reportRideProblem', { pathParams: { id: 'ride-1' }, body: { kind: 'lost_item' } });
});
