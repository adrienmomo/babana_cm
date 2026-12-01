import React from 'react';
import { NativeModules, PermissionsAndroid, Platform, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockRequest = jest.fn();
jest.mock('../../auth', () => ({
  apiClient: { request: (...args: unknown[]) => mockRequest(...args) },
}));

const mockTakeSelfie = jest.fn();
jest.mock('../../selfie', () => ({ takeSelfie: () => mockTakeSelfie() }));

const mockResolveDeviceBlocker = jest.fn();
jest.mock('../../onlineReadiness', () => ({
  ...jest.requireActual('../../onlineReadiness'),
  resolveDeviceBlocker: (...args: unknown[]) => mockResolveDeviceBlocker(...args),
}));

/** Un téléphone Android dont la localisation et les permissions se règlent par test. */
let locationEnabled = true;
let granted: string[] = [];
const FINE = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
const BACKGROUND = PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION;

import { OnlineChecklistScreen } from '../OnlineChecklistScreen';
import { _resetOnlineReadinessForTests } from '../../onlineReadiness';

function fakeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn((_event: string, _listener: () => void) => () => undefined) };
}

function serverSays(blockers: Array<{ code: string; message: string }>) {
  mockRequest.mockResolvedValue({ online: false, blockers });
}

async function renderChecklist(navigation = fakeNavigation()) {
  let root!: ReactTestRenderer;
  await act(async () => {
    // @ts-expect-error -- fausse navigation minimale, suffisante pour cet écran
    root = create(<OnlineChecklistScreen navigation={navigation} route={{ key: 'OnlineChecklist', name: 'OnlineChecklist' }} />);
  });
  return { root, navigation };
}

const texts = (root: ReactTestRenderer) =>
  root.root
    .findAllByType(Text)
    .map((n) => JSON.stringify(n.props.children))
    .join(' ');

async function tap(root: ReactTestRenderer, testID: string) {
  await act(async () => {
    root.root.findByProps({ testID }).props.onPress();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  _resetOnlineReadinessForTests();
  locationEnabled = true;
  granted = [FINE, BACKGROUND];
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(34);
  (NativeModules as Record<string, unknown>).BabanaOnlineService = { isLocationEnabled: async () => locationEnabled };
  jest.spyOn(PermissionsAndroid, 'check').mockImplementation(async (permission) => granted.includes(permission));
  serverSays([]);
});

afterEach(() => {
  jest.restoreAllMocks();
  delete (NativeModules as Record<string, unknown>).BabanaOnlineService;
});

describe('OnlineChecklistScreen (1er décembre)', () => {
  it('une ligne par motif, téléphone puis serveur, avec le message du serveur', async () => {
    locationEnabled = false;
    serverSays([
      { code: 'INSUFFICIENT_BALANCE', message: 'Votre solde est épuisé.' },
      { code: 'SELFIE_REQUIRED', message: 'Prenez un selfie pour passer en ligne.' },
    ]);
    const { root } = await renderChecklist();

    expect(texts(root)).toContain('3 actions sont nécessaires');
    const lines = root.root.findAll((n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('online-blocker-'));
    expect(lines.map((n) => n.props.testID)).toEqual([
      'online-blocker-LOCATION_DISABLED',
      'online-blocker-INSUFFICIENT_BALANCE',
      'online-blocker-SELFIE_REQUIRED',
    ]);
    expect(texts(root)).toContain('Activer la localisation');
    expect(texts(root)).toContain('Votre solde est épuisé.');
  });

  it('un motif du téléphone se règle depuis sa ligne, puis la liste se relit', async () => {
    granted = [FINE];
    const { root } = await renderChecklist();
    mockResolveDeviceBlocker.mockImplementation(async () => {
      granted = [FINE, BACKGROUND];
    });

    await tap(root, 'online-blocker-BACKGROUND_LOCATION_PERMISSION');

    expect(mockResolveDeviceBlocker).toHaveBeenCalledWith('BACKGROUND_LOCATION_PERMISSION');
    expect(root.root.findAllByProps({ testID: 'online-checklist-done' }).length).toBeGreaterThan(0);
  });

  it('solde épuisé : ouvre « Solde »', async () => {
    serverSays([{ code: 'INSUFFICIENT_BALANCE', message: 'Votre solde est épuisé.' }]);
    const { root, navigation } = await renderChecklist();
    await tap(root, 'online-blocker-INSUFFICIENT_BALANCE');
    expect(navigation.navigate).toHaveBeenCalledWith('Wallet');
  });

  it('permis expiré : ouvre le profil, où sont les documents', async () => {
    serverSays([{ code: 'LICENSE_EXPIRED', message: 'Le permis a expiré.' }]);
    const { root, navigation } = await renderChecklist();
    await tap(root, 'online-blocker-LICENSE_EXPIRED');
    expect(navigation.navigate).toHaveBeenCalledWith('Account');
  });

  it('selfie demandé : pris depuis la ligne ; la ligne disparaît quand le serveur l’a reçu', async () => {
    serverSays([{ code: 'SELFIE_REQUIRED', message: 'Prenez un selfie pour passer en ligne.' }]);
    const { root } = await renderChecklist();
    mockTakeSelfie.mockImplementation(async () => {
      serverSays([]);
      return { kind: 'sent', status: { due: false } };
    });

    await tap(root, 'online-blocker-SELFIE_REQUIRED');

    expect(mockTakeSelfie).toHaveBeenCalledTimes(1);
    expect(root.root.findAllByProps({ testID: 'online-blocker-SELFIE_REQUIRED' })).toHaveLength(0);
  });

  it('un motif inconnu de cette version : affiché avec le message du serveur, ouvre le profil', async () => {
    serverSays([{ code: 'NEW_RULE', message: 'Nouvelle condition à remplir.' }]);
    const { root, navigation } = await renderChecklist();
    expect(texts(root)).toContain('Nouvelle condition à remplir.');
    await tap(root, 'online-blocker-NEW_RULE');
    expect(navigation.navigate).toHaveBeenCalledWith('Account');
  });

  it('plus rien à régler : « Tout est en ordre », retour à la carte', async () => {
    const { root, navigation } = await renderChecklist();
    expect(texts(root)).toContain('Tout est en ordre');
    await tap(root, 'online-checklist-back');
    expect(navigation.goBack).toHaveBeenCalled();
  });
});
