import React from 'react';
import { Switch, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApiError } from '@babana/api-client';

// « Ma moto » et « Signaler un problème » (MY-BIKE, BIKE-REPORT, 20 décembre).
const mockRequest = jest.fn();
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));
const mockGoOffline = jest.fn();
jest.mock('../../availability', () => ({ goOffline: () => mockGoOffline() }));

import { MyBikeScreen } from '../MyBikeScreen';
import { ReportBikeProblemScreen } from '../ReportBikeProblemScreen';

const BIKE = {
  licensePlate: 'LT 4821 AC',
  brand: 'Haojue',
  model: 'HJ125-8',
  year: 2024,
  vehicleClass: 'standard',
  state: 'assigned',
  insurer: 'Activa Assurances',
  insuranceExpiresOn: '2027-01-02',
  insuranceStatus: 'expiring',
};

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockRequest.mockReset();
  mockGoOffline.mockReset();
});

function fakeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => () => undefined) };
}

async function render(element: React.ReactElement) {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(element);
  });
  roots.push(root);
  return root;
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((n) => n.props.testID === id && typeof n.type !== 'string');
const texts = (root: ReactTestRenderer) => root.root.findAllByType(Text).map((n) => JSON.stringify(n.props.children)).join(' ');

describe('Ma moto', () => {
  it('plaque, modèle, gamme, état et assurance telle que le serveur la qualifie', async () => {
    mockRequest.mockResolvedValue({ motorcycle: BIKE, reports: [] });
    const root = await render(<MyBikeScreen navigation={fakeNavigation() as never} route={{ key: 'b', name: 'MyBike' } as never} />);
    expect(mockRequest).toHaveBeenCalledWith('myMotorcycle');
    expect(texts(root)).toContain('LT 4821 AC');
    expect(texts(root)).toContain('Haojue · HJ125-8 · 2024');
    expect(texts(root)).toContain('Standard');
    expect(texts(root)).toContain('En service');
    expect(texts(root)).toContain('Expire bientôt');
    expect(byId(root, 'my-bike-insurance-expires').props.children).toBe('02/01/2027');
  });

  it('sans moto affectée : le dire, et pas de signalement possible', async () => {
    mockRequest.mockResolvedValue({ motorcycle: null, reports: [] });
    const root = await render(<MyBikeScreen navigation={fakeNavigation() as never} route={{ key: 'b', name: 'MyBike' } as never} />);
    expect(texts(root)).toContain('Aucune moto ne vous est affectée');
    expect(root.root.findAll((n) => n.props.testID === 'my-bike-report')).toHaveLength(0);
  });

  it('les derniers signalements et leur suite ; « Signaler un problème » ouvre le formulaire', async () => {
    mockRequest.mockResolvedValue({
      motorcycle: { ...BIKE, state: 'maintenance', insuranceStatus: 'valid' },
      reports: [{ id: 7, kind: 'flat_tyre', cannotRide: false, status: 'in_progress', createdAt: '2026-12-19T08:00:00Z' }],
    });
    const navigation = fakeNavigation();
    const root = await render(<MyBikeScreen navigation={navigation as never} route={{ key: 'b', name: 'MyBike' } as never} />);
    expect(texts(root)).toContain('En maintenance');
    expect(root.root.findAll((n) => n.props.testID === 'my-bike-report-7').length).toBeGreaterThan(0);
    expect(texts(root)).toContain('Crevaison');
    expect(texts(root)).toContain('Pris en charge');
    await act(async () => byId(root, 'my-bike-report').props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('ReportBikeProblem');
  });

  it('hors connexion : un message et « réessayer »', async () => {
    mockRequest.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce({ motorcycle: BIKE, reports: [] });
    const root = await render(<MyBikeScreen navigation={fakeNavigation() as never} route={{ key: 'b', name: 'MyBike' } as never} />);
    expect(texts(root)).toContain('Informations indisponibles');
    await act(async () => byId(root, 'my-bike-error').props.onPress());
    expect(texts(root)).toContain('LT 4821 AC');
  });
});

describe('Signaler un problème', () => {
  async function renderReport() {
    const navigation = fakeNavigation();
    const root = await render(<ReportBikeProblemScreen navigation={navigation as never} route={{ key: 'r', name: 'ReportBikeProblem' } as never} />);
    return { root, navigation };
  }

  it('rien ne part sans type de problème', async () => {
    const { root } = await renderReport();
    expect(byId(root, 'report-bike-send').props.disabled).toBe(true);
  });

  it('le type, quelques mots : envoyé, sans passer hors ligne', async () => {
    mockRequest.mockResolvedValue({ report: { id: 1 } });
    const { root } = await renderReport();
    await act(async () => byId(root, 'report-bike-kind-flat_tyre').props.onPress());
    await act(async () => byId(root, 'report-bike-note').props.onChangeText('  Pneu arrière à plat  '));
    await act(async () => byId(root, 'report-bike-send').props.onPress());
    expect(mockRequest).toHaveBeenCalledWith('reportMotorcycleProblem', { body: { kind: 'flat_tyre', cannotRide: false, note: 'Pneu arrière à plat' } });
    expect(mockGoOffline).not.toHaveBeenCalled();
    expect(texts(root)).toContain('Signalement envoyé');
  });

  it('« Je ne peux plus rouler » : envoyé, puis hors ligne', async () => {
    mockRequest.mockResolvedValue({ report: { id: 2 } });
    mockGoOffline.mockResolvedValue(null);
    const { root } = await renderReport();
    await act(async () => byId(root, 'report-bike-kind-breakdown').props.onPress());
    await act(async () => root.root.find((n) => n.type === Switch).props.onValueChange(true));
    await act(async () => byId(root, 'report-bike-send').props.onPress());
    expect(mockRequest).toHaveBeenCalledWith('reportMotorcycleProblem', { body: { kind: 'breakdown', cannotRide: true } });
    expect(mockGoOffline).toHaveBeenCalledTimes(1);
    expect(texts(root)).toContain('Vous êtes hors ligne');
  });

  it('hors ligne refusé (course en cours) : le signalement est parti, le motif est dit', async () => {
    mockRequest.mockResolvedValue({ report: { id: 3 } });
    mockGoOffline.mockResolvedValue('Terminez la course en cours avant de passer hors ligne.');
    const { root } = await renderReport();
    await act(async () => byId(root, 'report-bike-kind-accident').props.onPress());
    await act(async () => byId(root, 'report-bike-cannot-ride-row').props.onPress());
    await act(async () => byId(root, 'report-bike-send').props.onPress());
    expect(byId(root, 'report-bike-offline-refused').props.children).toContain('Terminez la course');
  });

  it('sans moto affectée : le motif du serveur, rien n’est considéré envoyé', async () => {
    mockRequest.mockRejectedValue(new ApiError('NO_MOTORCYCLE_ASSIGNED', 'aucune moto', 409));
    const { root } = await renderReport();
    await act(async () => byId(root, 'report-bike-kind-other').props.onPress());
    await act(async () => byId(root, 'report-bike-send').props.onPress());
    expect(byId(root, 'report-bike-error').props.children).toContain('Aucune moto');
    expect(root.root.findAll((n) => n.props.testID === 'report-bike-sent')).toHaveLength(0);
  });
});
